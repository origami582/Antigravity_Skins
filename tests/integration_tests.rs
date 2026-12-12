use serde_json::Value;
use shittim_skin::builder::build_payload;
use shittim_skin::media::{MediaServer, SidecarSyncState};
use shittim_skin::paths::AppPaths;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

fn http_req(port: u16, raw: &str) -> (String, Vec<u8>) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).expect("connect local media server");
    s.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
    s.write_all(raw.as_bytes()).unwrap();
    let mut buf = Vec::new();
    s.read_to_end(&mut buf).unwrap();
    let sep = buf
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .expect("HTTP header separator");
    let head = String::from_utf8_lossy(&buf[..sep]).into_owned();
    let body = buf[sep + 4..].to_vec();
    (head, body)
}

#[test]
fn build_payload_and_media_sidecar_sync_e2e() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let paths = AppPaths::discover(Some(root));

    // 1. Build payload & verify lazy modules
    let rep = build_payload(&paths).expect("build_payload should succeed");
    assert!(rep.size_bytes > 2000);
    assert_eq!(rep.modules_built, 4);
    assert!(paths.dist_engine_dir.join("boot.js").is_file());
    assert!(paths.dist_engine_dir.join("picker.js").is_file());
    assert!(paths.dist_engine_dir.join("arona-overlay.js").is_file());
    assert!(paths.dist_engine_dir.join("studio.js").is_file());

    // 2. Start MediaServer on ephemeral port
    let state = Arc::new(Mutex::new(SidecarSyncState::default()));
    let mut srv = MediaServer::start(paths.clone(), 0, state).expect("start MediaServer");
    let port = srv.port;

    // 3. Health check
    let (h, b) = http_req(
        port,
        "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
    );
    assert!(h.starts_with("HTTP/1.1 200 OK"));
    let v: Value = serde_json::from_slice(&b).unwrap();
    assert_eq!(v["ok"], Value::Bool(true));

    // 4. Range 206 streaming of Arona PNG
    let (h, b) = http_req(
        port,
        "GET /assets/arona/arona-full.png HTTP/1.1\r\nHost: 127.0.0.1\r\nRange: bytes=0-15\r\nConnection: close\r\n\r\n",
    );
    assert!(h.starts_with("HTTP/1.1 206 Partial Content"), "Got: {h}");
    assert_eq!(b.len(), 16);
    assert_eq!(&b[0..4], b"\x89PNG");

    // 5. Mutual-exclusion Sidecar Sync API: open=true + Bond update
    let post_open = r#"{"open":true,"addBond":15,"mood":"sparkle","event":"test_cake"}"#;
    let req_open = format!(
        "POST /api/sidecar/state HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        post_open.len(),
        post_open
    );
    let (h, b) = http_req(port, &req_open);
    assert!(h.starts_with("HTTP/1.1 200 OK"));
    let v: Value = serde_json::from_slice(&b).unwrap();
    assert_eq!(v["open"], Value::Bool(true));
    assert_eq!(v["bondPoints"], Value::from(115));

    // Verify GET reflects open=true
    let (_, b) = http_req(
        port,
        "GET /api/sidecar/state HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
    );
    let v: Value = serde_json::from_slice(&b).unwrap();
    assert_eq!(v["open"], Value::Bool(true));
    assert_eq!(v["mood"], Value::from("sparkle"));

    // Close sidecar -> Overlay should immediately see open=false
    let post_close = r#"{"open":false}"#;
    let req_close = format!(
        "POST /api/sidecar/state HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        post_close.len(),
        post_close
    );
    let (_, b) = http_req(port, &req_close);
    let v: Value = serde_json::from_slice(&b).unwrap();
    assert_eq!(v["open"], Value::Bool(false));

    // 6. Upload + fetch + delete user media
    let up_body = "shittim-test-payload";
    let req_up = format!(
        "POST /api/upload HTTP/1.1\r\nHost: 127.0.0.1\r\nX-File-Name: test_wp.txt\r\nX-Media-Kind: image\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        up_body.len(),
        up_body
    );
    let (h, b) = http_req(port, &req_up);
    assert!(h.starts_with("HTTP/1.1 200 OK"));
    let v: Value = serde_json::from_slice(&b).unwrap();
    assert_eq!(v["ok"], Value::Bool(true));

    let (h, b) = http_req(
        port,
        "GET /user_media/test_wp.txt HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
    );
    assert!(h.starts_with("HTTP/1.1 200 OK"));
    assert_eq!(b, up_body.as_bytes());

    let (h, _) = http_req(
        port,
        "DELETE /api/media?file=test_wp.txt HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
    );
    assert!(h.starts_with("HTTP/1.1 200 OK"));

    srv.shutdown();
}
