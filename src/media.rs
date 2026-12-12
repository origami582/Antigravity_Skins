//! Local HTTP Media Server (Range 206 streaming), Upload API, Config API,
//! and Real-Time Sidecar <-> Overlay Synchronization API.

use crate::config::{now_unix_ms, read_config, save_config_merge};
use crate::paths::AppPaths;
use crate::Result;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde_json::{json, Value};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

const SIDECAR_HEARTBEAT_TTL_MS: u64 = 4500;
const MAX_UPLOAD_BYTES: usize = 120 * 1024 * 1024; // 120 MB for HD looping MP4 wallpapers

#[derive(Debug, Clone)]
pub struct SidecarSyncState {
    pub open: bool,
    pub last_heartbeat_ms: u64,
    pub mood: String,
    pub bond_points: u64,
    pub last_event: String,
}

impl Default for SidecarSyncState {
    fn default() -> Self {
        Self {
            open: false,
            last_heartbeat_ms: 0,
            mood: "happy".to_string(),
            bond_points: 100,
            last_event: String::new(),
        }
    }
}

impl SidecarSyncState {
    pub fn is_effectively_open(&self, now_ms: u64) -> bool {
        if !self.open {
            return false;
        }
        now_ms.saturating_sub(self.last_heartbeat_ms) <= SIDECAR_HEARTBEAT_TTL_MS
    }
}

pub struct MediaServer {
    pub port: u16,
    stop: Arc<AtomicBool>,
    handle: Option<thread::JoinHandle<()>>,
}

impl MediaServer {
    pub fn start(
        paths: AppPaths,
        preferred_port: u16,
        sidecar_state: Arc<Mutex<SidecarSyncState>>,
    ) -> Result<Self> {
        let listener = TcpListener::bind(("127.0.0.1", preferred_port))
            .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))
            .map_err(|e| format!("Failed binding local media HTTP server: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed reading media server local_addr: {e}"))?
            .port();
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("Failed setting media listener nonblocking: {e}"))?;

        let stop = Arc::new(AtomicBool::new(false));
        let stop_bg = Arc::clone(&stop);

        let handle = thread::spawn(move || {
            while !stop_bg.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let p = paths.clone();
                        let s = Arc::clone(&sidecar_state);
                        thread::spawn(move || handle_connection(stream, &p, &s));
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(25));
                    }
                    Err(_) => {
                        thread::sleep(Duration::from_millis(50));
                    }
                }
            }
        });

        Ok(Self {
            port,
            stop,
            handle: Some(handle),
        })
    }

    pub fn shutdown(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

impl Drop for MediaServer {
    fn drop(&mut self) {
        self.shutdown();
    }
}

pub fn scan_user_media(paths: &AppPaths) -> Value {
    let mut images = Vec::new();
    let mut videos = Vec::new();
    let mut audios = Vec::new();
    let mut arona = Vec::new();

    if let Ok(entries) = fs::read_dir(&paths.user_media_dir) {
        let mut names: Vec<String> = entries
            .filter_map(|e| e.ok())
            .filter(|e| e.path().is_file())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| !n.starts_with('.'))
            .collect();
        names.sort();

        for name in names {
            let ext = Path::new(&name)
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_lowercase();
            let rel = format!("user_media/{name}");
            let item = json!({ "name": name, "url": rel });
            if name.to_lowercase().starts_with("arona_")
                && matches!(ext.as_str(), "png" | "webp" | "gif" | "svg" | "jpg" | "jpeg")
            {
                arona.push(item);
            } else if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg") {
                images.push(item);
            } else if matches!(ext.as_str(), "mp4" | "webm" | "mov") {
                videos.push(item);
            } else if matches!(ext.as_str(), "mp3" | "wav" | "ogg" | "m4a" | "flac" | "aac") {
                audios.push(item);
            }
        }
    }

    json!({
        "images": images,
        "videos": videos,
        "audios": audios,
        "arona": arona
    })
}

fn handle_connection(
    mut stream: TcpStream,
    paths: &AppPaths,
    sidecar_state: &Arc<Mutex<SidecarSyncState>>,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));

    let Some((method, target, headers, body)) = read_http_request(&mut stream) else {
        return;
    };

    if method == "OPTIONS" {
        write_simple(
            &mut stream,
            "204 No Content",
            "text/plain",
            b"",
            "Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-File-Name, X-Media-Kind, Range\r\n",
        );
        return;
    }

    let (raw_path, query) = match target.split_once('?') {
        Some((p, q)) => (p, q),
        None => (target.as_str(), ""),
    };
    let path = percent_decode(raw_path);

    match (method.as_str(), path.as_str()) {
        ("GET", "/api/health") => {
            let body = json!({ "ok": true, "app": "shittim-skin" }).to_string();
            write_simple(&mut stream, "200 OK", "application/json", body.as_bytes(), "");
        }
        ("GET", "/api/media") => {
            let body = scan_user_media(paths).to_string();
            write_simple(&mut stream, "200 OK", "application/json", body.as_bytes(), "");
        }
        ("GET", "/api/config") => {
            let cfg = read_config(&paths.config_json);
            let body = Value::Object(cfg).to_string();
            write_simple(&mut stream, "200 OK", "application/json", body.as_bytes(), "");
        }
        ("POST", "/api/config") => {
            let parsed = serde_json::from_slice::<Value>(&body);
            match parsed {
                Ok(Value::Object(patch)) => match save_config_merge(&paths.config_json, &patch) {
                    Ok(merged) => {
                        let out = Value::Object(merged).to_string();
                        write_simple(&mut stream, "200 OK", "application/json", out.as_bytes(), "");
                    }
                    Err(e) => {
                        let out = json!({ "error": e }).to_string();
                        write_simple(
                            &mut stream,
                            "500 Internal Server Error",
                            "application/json",
                            out.as_bytes(),
                            "",
                        );
                    }
                },
                _ => {
                    write_simple(
                        &mut stream,
                        "400 Bad Request",
                        "application/json",
                        br#"{"error":"Expected JSON object"}"#,
                        "",
                    );
                }
            }
        }
        ("GET", "/api/sidecar/state") => {
            let now = now_unix_ms();
            let guard = sidecar_state.lock().unwrap();
            let out = json!({
                "open": guard.is_effectively_open(now),
                "rawOpen": guard.open,
                "lastHeartbeatMs": guard.last_heartbeat_ms,
                "mood": guard.mood,
                "bondPoints": guard.bond_points,
                "lastEvent": guard.last_event
            })
            .to_string();
            write_simple(&mut stream, "200 OK", "application/json", out.as_bytes(), "");
        }
        ("POST", "/api/sidecar/state") => {
            let now = now_unix_ms();
            if let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(&body) {
                let mut guard = sidecar_state.lock().unwrap();
                if let Some(open) = map.get("open").and_then(Value::as_bool) {
                    guard.open = open;
                    if open {
                        guard.last_heartbeat_ms = now;
                    }
                }
                if let Some(mood) = map.get("mood").and_then(Value::as_str) {
                    if !mood.trim().is_empty() {
                        guard.mood = mood.trim().to_string();
                    }
                }
                if let Some(add_bond) = map.get("addBond").and_then(Value::as_u64) {
                    guard.bond_points = guard.bond_points.saturating_add(add_bond.min(50));
                }
                if let Some(set_bond) = map.get("bondPoints").and_then(Value::as_u64) {
                    guard.bond_points = set_bond;
                }
                if let Some(evt) = map.get("event").and_then(Value::as_str) {
                    guard.last_event = evt.to_string();
                }
                let out = json!({
                    "ok": true,
                    "open": guard.is_effectively_open(now),
                    "mood": guard.mood,
                    "bondPoints": guard.bond_points
                })
                .to_string();
                write_simple(&mut stream, "200 OK", "application/json", out.as_bytes(), "");
            } else {
                write_simple(
                    &mut stream,
                    "400 Bad Request",
                    "application/json",
                    br#"{"error":"Invalid sidecar state payload"}"#,
                    "",
                );
            }
        }
        ("POST", "/api/upload") => handle_upload(&mut stream, paths, &headers, &body),
        ("POST", "/api/import-youtube") => handle_import_youtube(&mut stream, paths, &body),
        ("DELETE", "/api/media") => handle_delete_media(&mut stream, paths, query),
        ("GET", p) if p.starts_with("/assets/") => {
            let rel = &p["/assets/".len()..];
            if let Some(file_path) = safe_join(&paths.themes_assets_dir, rel) {
                serve_file(&mut stream, &file_path, &headers);
            } else {
                write_simple(&mut stream, "403 Forbidden", "text/plain", b"Forbidden", "");
            }
        }
        ("GET", p) if p.starts_with("/user_media/") => {
            let rel = &p["/user_media/".len()..];
            if let Some(file_path) = safe_join(&paths.user_media_dir, rel) {
                serve_file(&mut stream, &file_path, &headers);
            } else {
                write_simple(&mut stream, "403 Forbidden", "text/plain", b"Forbidden", "");
            }
        }
        ("GET", p) if p.starts_with("/engine/") => {
            let rel = &p["/engine/".len()..];
            if let Some(file_path) = safe_join(&paths.dist_engine_dir, rel) {
                serve_file(&mut stream, &file_path, &headers);
            } else {
                write_simple(&mut stream, "404 Not Found", "text/plain", b"Not Found", "");
            }
        }
        _ => {
            write_simple(&mut stream, "404 Not Found", "text/plain", b"Not Found", "");
        }
    }
}

fn handle_upload(
    stream: &mut TcpStream,
    paths: &AppPaths,
    headers: &[(String, String)],
    body: &[u8],
) {
    let ct = header_val(headers, "content-type").unwrap_or("");
    let (raw_name, kind, bytes): (String, String, Vec<u8>) = if ct.contains("application/json") {
        let Ok(val) = serde_json::from_slice::<Value>(body) else {
            write_simple(
                stream,
                "400 Bad Request",
                "application/json",
                br#"{"error":"Malformed JSON upload"}"#,
                "",
            );
            return;
        };
        let name = val
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("upload.bin")
            .to_string();
        let kind = val
            .get("kind")
            .and_then(Value::as_str)
            .unwrap_or("image")
            .to_string();
        let b64_raw = val
            .get("dataBase64")
            .and_then(Value::as_str)
            .unwrap_or("");
        let b64 = b64_raw
            .split_once(",")
            .map(|(_, r)| r)
            .unwrap_or(b64_raw);
        let Ok(decoded) = B64.decode(b64.trim()) else {
            write_simple(
                stream,
                "400 Bad Request",
                "application/json",
                br#"{"error":"Invalid base64 data"}"#,
                "",
            );
            return;
        };
        (name, kind, decoded)
    } else {
        let name = header_val(headers, "x-file-name")
            .map(percent_decode)
            .unwrap_or_else(|| "upload.bin".to_string());
        let kind = header_val(headers, "x-media-kind")
            .unwrap_or("image")
            .to_string();
        (name, kind, body.to_vec())
    };

    if bytes.is_empty() || bytes.len() > MAX_UPLOAD_BYTES {
        write_simple(
            stream,
            "413 Payload Too Large",
            "application/json",
            br#"{"error":"File empty or exceeds 120MB limit"}"#,
            "",
        );
        return;
    }

    let safe_name = sanitize_upload_name(&raw_name, &kind);
    let _ = fs::create_dir_all(&paths.user_media_dir);
    let dst = paths.user_media_dir.join(&safe_name);
    if let Err(e) = fs::write(&dst, &bytes) {
        let out = json!({ "error": format!("Write failed: {e}") }).to_string();
        write_simple(
            stream,
            "500 Internal Server Error",
            "application/json",
            out.as_bytes(),
            "",
        );
        return;
    }

    let out = json!({
        "ok": true,
        "name": safe_name,
        "url": format!("user_media/{safe_name}"),
        "size": bytes.len()
    })
    .to_string();
    write_simple(stream, "200 OK", "application/json", out.as_bytes(), "");
}

fn extract_youtube_id(url: &str) -> Option<String> {
    let s = url.trim();
    for marker in ["v=", "youtu.be/", "/embed/", "/shorts/"] {
        if let Some(pos) = s.find(marker) {
            let rest = &s[pos + marker.len()..];
            let candidate: String = rest
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .collect();
            if candidate.len() == 11 {
                return Some(candidate);
            }
        }
    }
    None
}

fn resolve_yt_dlp(paths: &AppPaths) -> Option<PathBuf> {
    let bundled = paths.root.join("tools").join(if cfg!(windows) {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    });
    if bundled.is_file() {
        return Some(bundled);
    }
    Some(PathBuf::from(if cfg!(windows) {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    }))
}

fn handle_import_youtube(stream: &mut TcpStream, paths: &AppPaths, body: &[u8]) {
    let Ok(val) = serde_json::from_slice::<Value>(body) else {
        write_simple(
            stream,
            "400 Bad Request",
            "application/json",
            br#"{"error":"Invalid JSON body"}"#,
            "",
        );
        return;
    };
    let raw_url = val.get("url").and_then(Value::as_str).unwrap_or("").trim();
    let Some(yt_id) = extract_youtube_id(raw_url) else {
        write_simple(
            stream,
            "400 Bad Request",
            "application/json",
            br#"{"error":"Not a valid YouTube URL"}"#,
            "",
        );
        return;
    };

    let _ = fs::create_dir_all(&paths.user_media_dir);
    let file_name = format!("yt_{yt_id}.mp4");
    let dst = paths.user_media_dir.join(&file_name);
    let rel_url = format!("user_media/{file_name}");
    let thumb = format!("https://i.ytimg.com/vi/{yt_id}/maxresdefault.jpg");

    // Return immediately if already cached locally!
    if dst.is_file() && fs::metadata(&dst).map(|m| m.len() > 16 * 1024).unwrap_or(false) {
        let out = json!({
            "ok": true,
            "cached": true,
            "ytId": yt_id,
            "name": file_name,
            "url": rel_url,
            "thumb": thumb
        })
        .to_string();
        write_simple(stream, "200 OK", "application/json", out.as_bytes(), "");
        return;
    }

    let Some(ytdlp) = resolve_yt_dlp(paths) else {
        write_simple(
            stream,
            "500 Internal Server Error",
            "application/json",
            br#"{"error":"yt-dlp binary not found"}"#,
            "",
        );
        return;
    };

    let clean_url = format!("https://www.youtube.com/watch?v={yt_id}");
    let tmp_dst = paths.user_media_dir.join(format!(".yt_{yt_id}.part.mp4"));
    let _ = fs::remove_file(&tmp_dst);

    let mut cmd = std::process::Command::new(&ytdlp);
    cmd.args([
        "-f",
        "bestvideo[height<=1080][vcodec^=avc1][ext=mp4]/bestvideo[height<=1080][ext=mp4]/best[height<=1080][ext=mp4]/best",
        "--no-playlist",
        "--no-part",
        "--max-filesize",
        "90M",
        "-o",
    ])
    .arg(&tmp_dst)
    .arg(&clean_url);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }

    let result = cmd.output();
    match result {
        Ok(output) if output.status.success() && tmp_dst.is_file() => {
            let _ = fs::remove_file(&dst);
            if let Err(e) = fs::rename(&tmp_dst, &dst) {
                let _ = fs::copy(&tmp_dst, &dst);
                let _ = fs::remove_file(&tmp_dst);
                if !dst.is_file() {
                    let out = json!({ "error": format!("Failed moving downloaded video: {e}") }).to_string();
                    write_simple(stream, "500 Internal Server Error", "application/json", out.as_bytes(), "");
                    return;
                }
            }
            let size = fs::metadata(&dst).map(|m| m.len()).unwrap_or(0);
            let out = json!({
                "ok": true,
                "cached": false,
                "ytId": yt_id,
                "name": file_name,
                "url": rel_url,
                "thumb": thumb,
                "size": size
            })
            .to_string();
            write_simple(stream, "200 OK", "application/json", out.as_bytes(), "");
        }
        Ok(output) => {
            let _ = fs::remove_file(&tmp_dst);
            let stderr = String::from_utf8_lossy(&output.stderr);
            let msg = stderr.lines().last().unwrap_or("yt-dlp failed").trim();
            let out = json!({ "error": format!("YouTube import failed: {msg}") }).to_string();
            write_simple(stream, "502 Bad Gateway", "application/json", out.as_bytes(), "");
        }
        Err(e) => {
            let _ = fs::remove_file(&tmp_dst);
            let out = json!({ "error": format!("Could not run yt-dlp: {e}") }).to_string();
            write_simple(stream, "500 Internal Server Error", "application/json", out.as_bytes(), "");
        }
    }
}

fn handle_delete_media(stream: &mut TcpStream, paths: &AppPaths, query: &str) {
    let file_param = query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == "file").then(|| percent_decode(v))
    });
    let Some(name) = file_param else {
        write_simple(
            stream,
            "400 Bad Request",
            "application/json",
            br#"{"error":"Missing ?file="}"#,
            "",
        );
        return;
    };
    let clean = name.trim_start_matches("user_media/");
    if let Some(target) = safe_join(&paths.user_media_dir, clean) {
        if target.is_file() {
            let _ = fs::remove_file(&target);
            write_simple(stream, "200 OK", "application/json", br#"{"ok":true}"#, "");
            return;
        }
    }
    write_simple(
        stream,
        "404 Not Found",
        "application/json",
        br#"{"error":"File not found"}"#,
        "",
    );
}

fn sanitize_upload_name(raw: &str, kind: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("media");
    let mut cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() || cleaned.starts_with('.') {
        cleaned = format!("upload_{}", now_unix_ms());
    }
    if kind == "arona" && !cleaned.to_lowercase().starts_with("arona_") {
        cleaned = format!("arona_{cleaned}");
    }
    cleaned
}

fn safe_join(root: &Path, rel: &str) -> Option<PathBuf> {
    let mut out = root.to_path_buf();
    for comp in Path::new(rel).components() {
        match comp {
            Component::Normal(seg) => out.push(seg),
            Component::CurDir => {}
            _ => return None,
        }
    }
    Some(out)
}

fn serve_file(stream: &mut TcpStream, path: &Path, headers: &[(String, String)]) {
    let Ok(mut file) = File::open(path) else {
        write_simple(stream, "404 Not Found", "text/plain", b"Not Found", "");
        return;
    };
    let Ok(meta) = file.metadata() else {
        write_simple(stream, "404 Not Found", "text/plain", b"Not Found", "");
        return;
    };
    let total = meta.len();
    let mime = content_type_for(path);

    if let Some(range_hdr) = header_val(headers, "range") {
        if let Some((start, end)) = parse_byte_range(range_hdr, total) {
            let chunk_len = end - start + 1;
            let mut buf = vec![0u8; chunk_len as usize];
            if file.seek(SeekFrom::Start(start)).is_ok() && file.read_exact(&mut buf).is_ok() {
                let extra = format!(
                    "Accept-Ranges: bytes\r\nContent-Range: bytes {start}-{end}/{total}\r\nCache-Control: public, max-age=3600\r\n"
                );
                write_simple(stream, "206 Partial Content", mime, &buf, &extra);
                return;
            }
        }
    }

    let mut buf = Vec::with_capacity(total as usize);
    if file.read_to_end(&mut buf).is_err() {
        write_simple(
            stream,
            "500 Internal Server Error",
            "text/plain",
            b"Read error",
            "",
        );
        return;
    }
    let cache = if mime.contains("javascript") {
        "Cache-Control: no-cache\r\n"
    } else {
        "Accept-Ranges: bytes\r\nCache-Control: public, max-age=3600\r\n"
    };
    write_simple(stream, "200 OK", mime, &buf, cache);
}

fn parse_byte_range(range_hdr: &str, total: u64) -> Option<(u64, u64)> {
    if total == 0 {
        return None;
    }
    let spec = range_hdr.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (a, b) = first.split_once('-')?;
    let start = if a.is_empty() {
        let suffix: u64 = b.parse().ok()?;
        total.saturating_sub(suffix)
    } else {
        a.parse::<u64>().ok()?
    };
    let end = if b.is_empty() || a.is_empty() {
        total - 1
    } else {
        b.parse::<u64>().ok()?.min(total - 1)
    };
    if start > end || start >= total {
        return None;
    }
    // Cap single range chunk to 4MB to keep streaming snappy & memory tiny
    let capped_end = end.min(start.saturating_add(4 * 1024 * 1024 - 1));
    Some((start, capped_end))
}

fn content_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "html" => "text/html; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn read_http_request(
    stream: &mut TcpStream,
) -> Option<(String, String, Vec<(String, String)>, Vec<u8>)> {
    let mut raw = Vec::with_capacity(4096);
    let mut tmp = [0u8; 4096];
    let header_end = loop {
        let n = stream.read(&mut tmp).ok()?;
        if n == 0 {
            return None;
        }
        raw.extend_from_slice(&tmp[..n]);
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos + 4;
        }
        if raw.len() > 64 * 1024 {
            return None;
        }
    };

    let head_str = String::from_utf8_lossy(&raw[..header_end - 4]);
    let mut lines = head_str.lines();
    let first = lines.next()?;
    let mut parts = first.split_whitespace();
    let method = parts.next()?.to_uppercase();
    let target = parts.next()?.to_string();

    let mut headers = Vec::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.push((k.trim().to_lowercase(), v.trim().to_string()));
        }
    }

    let content_len: usize = header_val(&headers, "content-length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    if content_len > MAX_UPLOAD_BYTES + 4096 {
        return None;
    }

    let mut body = raw[header_end..].to_vec();
    while body.len() < content_len {
        let n = stream.read(&mut tmp).ok()?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(content_len);

    Some((method, target, headers, body))
}

fn header_val<'a>(headers: &'a [(String, String)], key: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(key))
        .map(|(_, v)| v.as_str())
}

fn write_simple(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    extra_headers: &str,
) {
    let head = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         {extra_headers}\
         Connection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sidecar_ttl_sync_works() {
        let now = 10_000;
        let st = SidecarSyncState {
            open: true,
            last_heartbeat_ms: 8_000,
            ..Default::default()
        };
        assert!(st.is_effectively_open(now));
        assert!(!st.is_effectively_open(now + 10_000));
    }

    #[test]
    fn range_parsing_works() {
        assert_eq!(parse_byte_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_byte_range("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_byte_range("bytes=2000-2100", 1000), None);
    }
}
