use crate::ws::{WsClient, WsEvent};
use crate::Result;
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Deserialize)]
pub struct CdpTarget {
    pub id: String,
    #[serde(rename = "type", default)]
    pub target_type: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub url: String,
    #[serde(rename = "webSocketDebuggerUrl", default)]
    pub web_socket_debugger_url: String,
}

pub fn filter_antigravity_pages(targets: Vec<CdpTarget>) -> Vec<CdpTarget> {
    targets
        .into_iter()
        .filter(|t| {
            if t.target_type != "page" || t.web_socket_debugger_url.is_empty() {
                return false;
            }
            let url_low = t.url.to_lowercase();
            if url_low.starts_with("devtools://")
                || url_low.starts_with("chrome-extension://")
                || url_low.starts_with("data:")
                || url_low.starts_with("about:")
            {
                return false;
            }
            url_low.starts_with("https://127.0.0.1:")
                || url_low.contains("workbench")
                || url_low.contains("launchpad")
                || url_low.starts_with("vscode-file://")
                || url_low.starts_with("antigravity://")
                || t.title.to_lowercase().contains("antigravity")
        })
        .collect()
}

pub fn fetch_targets(port: u16, timeout: Duration) -> Result<Vec<CdpTarget>> {
    let addr = format!("127.0.0.1:{port}");
    let mut stream =
        TcpStream::connect(&addr).map_err(|e| format!("CDP HTTP connect failed ({addr}): {e}"))?;
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));
    let _ = stream.set_nodelay(true);

    let req = format!(
        "GET /json HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAccept: application/json\r\nConnection: close\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .map_err(|e| format!("CDP HTTP write failed: {e}"))?;

    let mut raw = Vec::with_capacity(4096);
    let mut tmp = [0u8; 4096];
    let header_end = loop {
        let n = stream
            .read(&mut tmp)
            .map_err(|e| format!("CDP HTTP header read failed: {e}"))?;
        if n == 0 {
            return Err("CDP /json closed before headers completed".into());
        }
        raw.extend_from_slice(&tmp[..n]);
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos;
        }
        if raw.len() > 64 * 1024 {
            return Err("CDP /json headers too large".into());
        }
    };

    let headers = String::from_utf8_lossy(&raw[..header_end]).into_owned();
    let status_line = headers.lines().next().unwrap_or("");
    if !status_line.contains(" 200") {
        return Err(format!("CDP /json non-200 status: {status_line}"));
    }

    let content_length: Option<usize> = headers.lines().find_map(|line| {
        let (k, v) = line.split_once(':')?;
        k.trim()
            .eq_ignore_ascii_case("content-length")
            .then(|| v.trim().parse::<usize>().ok())
            .flatten()
    });
    let is_chunked = headers.lines().any(|line| {
        let low = line.to_ascii_lowercase();
        low.starts_with("transfer-encoding:") && low.contains("chunked")
    });

    let body_start = header_end + 4;
    let body_bytes = if let Some(expected_len) = content_length {
        let mut body = Vec::with_capacity(expected_len);
        let already = &raw[body_start..];
        let take = already.len().min(expected_len);
        body.extend_from_slice(&already[..take]);
        if body.len() < expected_len {
            let cur = body.len();
            body.resize(expected_len, 0);
            stream
                .read_exact(&mut body[cur..])
                .map_err(|e| format!("CDP HTTP body read_exact failed: {e}"))?;
        }
        body
    } else if is_chunked {
        let mut chunk_buf = raw[body_start..].to_vec();
        while !chunk_buf.windows(5).any(|w| w == b"0\r\n\r\n") {
            let n = stream
                .read(&mut tmp)
                .map_err(|e| format!("CDP HTTP chunk read failed: {e}"))?;
            if n == 0 {
                break;
            }
            chunk_buf.extend_from_slice(&tmp[..n]);
        }
        decode_chunked(&chunk_buf)?
    } else {
        let mut body = raw[body_start..].to_vec();
        let _ = stream.read_to_end(&mut body);
        body
    };

    serde_json::from_slice::<Vec<CdpTarget>>(&body_bytes)
        .map_err(|e| format!("Failed parsing CDP /json targets: {e}"))
}

pub fn decode_chunked(raw: &[u8]) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < raw.len() {
        let Some(rel_end) = raw[i..].windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let size_str = std::str::from_utf8(&raw[i..i + rel_end])
            .unwrap_or("")
            .split(';')
            .next()
            .unwrap_or("")
            .trim();
        let size = usize::from_str_radix(size_str, 16)
            .map_err(|e| format!("Invalid chunked size '{size_str}': {e}"))?;
        i += rel_end + 2;
        if size == 0 {
            break;
        }
        if i + size > raw.len() {
            return Err("Truncated chunked HTTP body".into());
        }
        out.extend_from_slice(&raw[i..i + size]);
        i += size;
        if raw.get(i..i + 2) == Some(b"\r\n") {
            i += 2;
        }
    }
    Ok(out)
}

pub fn connect_ws(ws_url: &str, timeout: Duration) -> Result<WsClient> {
    WsClient::connect(ws_url, timeout)
}

pub fn evaluate_once(
    ws_url: &str,
    expression: &str,
    return_by_value: bool,
    await_promise: bool,
    timeout: Duration,
) -> Result<Value> {
    let mut ws = connect_ws(ws_url, timeout)?;
    let cmd = json!({
        "id": 1,
        "method": "Runtime.evaluate",
        "params": {
            "expression": expression,
            "returnByValue": return_by_value,
            "awaitPromise": await_promise
        }
    });
    ws.send_text(&cmd.to_string())?;

    let deadline = Instant::now() + timeout;
    ws.set_read_timeout(Some(Duration::from_millis(250)));
    while Instant::now() < deadline {
        match ws.read_event() {
            Ok(Some(WsEvent::Text(txt))) => {
                if let Ok(val) = serde_json::from_str::<Value>(&txt) {
                    if val.get("id").and_then(Value::as_u64) == Some(1) {
                        if let Some(err) = val.get("error") {
                            return Err(format!("CDP error: {err}"));
                        }
                        return Ok(val
                            .pointer("/result/result/value")
                            .cloned()
                            .unwrap_or(Value::Null));
                    }
                }
            }
            Ok(Some(WsEvent::Closed)) => return Err("CDP WS closed before reply".into()),
            Ok(None) => continue,
            Err(e) => return Err(format!("CDP WS read error: {e}")),
        }
    }
    Err("CDP evaluate_once timed out".into())
}

pub fn cleanup_open_pages(port: u16) -> usize {
    let Ok(targets) = fetch_targets(port, Duration::from_secs(2)) else {
        return 0;
    };
    let pages = filter_antigravity_pages(targets);
    let teardown = r#"(() => {
        try {
            if (typeof window.__SHITTIM_TEARDOWN__ === 'function') {
                window.__SHITTIM_TEARDOWN__();
            }
            const ids = [
                'shittim-core-style', 'shittim-live-bg', 'shittim-boot-host',
                'shittim-picker-host', 'shittim-studio-host', 'shittim-arona-overlay-host',
                'shittim-sidebar-btn', 'shittim-sensei-bar'
            ];
            ids.forEach(id => { const el = document.getElementById(id); if (el) el.remove(); });
            document.documentElement.removeAttribute('data-shittim-theme');
            document.documentElement.removeAttribute('data-shittim-light');
        } catch (e) {}
        return true;
    })()"#;
    let mut cleaned = 0;
    for p in pages {
        if evaluate_once(
            &p.web_socket_debugger_url,
            teardown,
            true,
            false,
            Duration::from_secs(2),
        )
        .is_ok()
        {
            cleaned += 1;
        }
    }
    cleaned
}
