//! Minimal synchronous RFC 6455 WebSocket client over std::net::TcpStream (zero async runtime bloat).

use crate::Result;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use std::io::{self, Read, Write};
use std::net::TcpStream;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Debug)]
pub enum WsEvent {
    Text(String),
    Closed,
}

pub struct WsClient {
    stream: TcpStream,
    buf: Vec<u8>,
}

impl WsClient {
    pub fn connect(ws_url: &str, timeout: Duration) -> Result<Self> {
        let stripped = ws_url
            .strip_prefix("ws://")
            .ok_or_else(|| format!("Only ws:// URLs are supported: {ws_url}"))?;
        let (host_port, path) = match stripped.find('/') {
            Some(idx) => (&stripped[..idx], &stripped[idx..]),
            None => (stripped, "/"),
        };

        let mut stream = TcpStream::connect(host_port)
            .map_err(|e| format!("TCP connect failed ({host_port}): {e}"))?;
        let _ = stream.set_read_timeout(Some(timeout));
        let _ = stream.set_write_timeout(Some(timeout));
        let _ = stream.set_nodelay(true);

        let key = generate_ws_key();
        let req = format!(
            "GET {path} HTTP/1.1\r\n\
             Host: {host_port}\r\n\
             Upgrade: websocket\r\n\
             Connection: Upgrade\r\n\
             Sec-WebSocket-Key: {key}\r\n\
             Sec-WebSocket-Version: 13\r\n\r\n"
        );
        stream
            .write_all(req.as_bytes())
            .map_err(|e| format!("WS handshake write failed: {e}"))?;

        let mut resp_buf = Vec::with_capacity(1024);
        let mut tmp = [0u8; 512];
        let header_end = loop {
            let n = stream
                .read(&mut tmp)
                .map_err(|e| format!("WS handshake read failed: {e}"))?;
            if n == 0 {
                return Err("WS handshake closed by peer".into());
            }
            resp_buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = find_subslice(&resp_buf, b"\r\n\r\n") {
                break pos + 4;
            }
            if resp_buf.len() > 16384 {
                return Err("WS handshake response too large".into());
            }
        };

        let header_str = String::from_utf8_lossy(&resp_buf[..header_end]);
        let status_line = header_str.lines().next().unwrap_or("");
        if !status_line.contains(" 101 ") {
            return Err(format!("WS upgrade rejected: {status_line}"));
        }

        let leftover = resp_buf[header_end..].to_vec();
        Ok(Self {
            stream,
            buf: leftover,
        })
    }

    pub fn set_read_timeout(&self, timeout: Option<Duration>) {
        let _ = self.stream.set_read_timeout(timeout);
    }

    pub fn send_text(&mut self, payload: &str) -> Result<()> {
        self.send_frame(0x1, payload.as_bytes())
    }

    fn send_pong(&mut self, payload: &[u8]) -> Result<()> {
        self.send_frame(0xA, payload)
    }

    fn send_frame(&mut self, opcode: u8, payload: &[u8]) -> Result<()> {
        let mut frame = Vec::with_capacity(payload.len() + 14);
        frame.push(0x80 | (opcode & 0x0F));
        let len = payload.len();
        if len < 126 {
            frame.push(0x80 | (len as u8));
        } else if len <= 65535 {
            frame.push(0x80 | 126);
            frame.extend_from_slice(&(len as u16).to_be_bytes());
        } else {
            frame.push(0x80 | 127);
            frame.extend_from_slice(&(len as u64).to_be_bytes());
        }
        let mask = make_mask();
        frame.extend_from_slice(&mask);
        for (i, &b) in payload.iter().enumerate() {
            frame.push(b ^ mask[i & 3]);
        }
        self.stream
            .write_all(&frame)
            .map_err(|e| format!("WS send failed: {e}"))
    }

    fn read_exact_buffered(&mut self, out: &mut [u8]) -> io::Result<()> {
        let mut offset = 0;
        if !self.buf.is_empty() {
            let take = out.len().min(self.buf.len());
            out[..take].copy_from_slice(&self.buf[..take]);
            self.buf.drain(..take);
            offset = take;
        }
        while offset < out.len() {
            let n = self.stream.read(&mut out[offset..])?;
            if n == 0 {
                return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "WS EOF"));
            }
            offset += n;
        }
        Ok(())
    }

    pub fn read_event(&mut self) -> io::Result<Option<WsEvent>> {
        let mut message = Vec::new();
        let mut in_text = false;

        loop {
            let mut hdr = [0u8; 2];
            match self.read_exact_buffered(&mut hdr) {
                Ok(()) => {}
                Err(e)
                    if e.kind() == io::ErrorKind::WouldBlock
                        || e.kind() == io::ErrorKind::TimedOut =>
                {
                    if !in_text {
                        return Ok(None);
                    }
                    continue;
                }
                Err(e) => return Err(e),
            }

            let fin = (hdr[0] & 0x80) != 0;
            let opcode = hdr[0] & 0x0F;
            let masked = (hdr[1] & 0x80) != 0;
            let mut len = (hdr[1] & 0x7F) as u64;

            if len == 126 {
                let mut ext = [0u8; 2];
                self.read_exact_buffered(&mut ext)?;
                len = u16::from_be_bytes(ext) as u64;
            } else if len == 127 {
                let mut ext = [0u8; 8];
                self.read_exact_buffered(&mut ext)?;
                len = u64::from_be_bytes(ext);
            }

            if len > 16 * 1024 * 1024 {
                return Err(io::Error::new(io::ErrorKind::InvalidData, "WS frame > 16MB"));
            }

            let mut mask = [0u8; 4];
            if masked {
                self.read_exact_buffered(&mut mask)?;
            }

            let mut payload = vec![0u8; len as usize];
            if len > 0 {
                self.read_exact_buffered(&mut payload)?;
                if masked {
                    for (i, b) in payload.iter_mut().enumerate() {
                        *b ^= mask[i & 3];
                    }
                }
            }

            match opcode {
                0x8 => return Ok(Some(WsEvent::Closed)),
                0x9 => {
                    let _ = self.send_pong(&payload);
                }
                0xA => {}
                0x1 => {
                    in_text = true;
                    message.extend_from_slice(&payload);
                    if fin {
                        let s = String::from_utf8_lossy(&message).into_owned();
                        return Ok(Some(WsEvent::Text(s)));
                    }
                }
                0x0 if in_text => {
                    message.extend_from_slice(&payload);
                    if fin {
                        let s = String::from_utf8_lossy(&message).into_owned();
                        return Ok(Some(WsEvent::Text(s)));
                    }
                }
                _ => {}
            }
        }
    }
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn generate_ws_key() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let bytes = nanos.to_le_bytes();
    B64.encode(bytes)
}

fn make_mask() -> [u8; 4] {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0x5A3C_9E17);
    (nanos ^ 0xA55A_1337).to_le_bytes()
}

pub fn compute_accept_key(sec_key: &str) -> String {
    let mut input = sec_key.trim().as_bytes().to_vec();
    input.extend_from_slice(b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11");
    B64.encode(sha1(&input))
}

fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h0: u32 = 0x6745_2301;
    let mut h1: u32 = 0xEFCD_AB89;
    let mut h2: u32 = 0x98BA_DCFE;
    let mut h3: u32 = 0x1032_5476;
    let mut h4: u32 = 0xC3D2_E1F0;

    let bit_len = (data.len() as u64) * 8;
    let mut msg = data.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A82_7999),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDC),
                _ => (b ^ c ^ d, 0xCA62_C1D6),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut out = [0u8; 20];
    out[0..4].copy_from_slice(&h0.to_be_bytes());
    out[4..8].copy_from_slice(&h1.to_be_bytes());
    out[8..12].copy_from_slice(&h2.to_be_bytes());
    out[12..16].copy_from_slice(&h3.to_be_bytes());
    out[16..20].copy_from_slice(&h4.to_be_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc6455_accept_key_vector() {
        assert_eq!(
            compute_accept_key("dGhlIHNhbXBsZSBub25jZQ=="),
            "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
        );
    }
}
