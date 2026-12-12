use crate::builder::build_payload;
use crate::cdp::{connect_ws, fetch_targets, filter_antigravity_pages, CdpTarget};
use crate::config::{append_log, read_config, save_config_merge};
use crate::media::{scan_user_media, MediaServer, SidecarSyncState};
use crate::paths::{read_port_info, AppPaths};
use crate::sys::{register_shutdown_flag, trim_working_set};
use crate::ws::WsEvent;
use crate::Result;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::env;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

pub const DEFAULT_MEDIA_PORT: u16 = 47890;
static SHUTDOWN: AtomicBool = AtomicBool::new(false);

pub fn configured_media_port() -> u16 {
    env::var("SHITTIM_MEDIA_PORT")
        .ok()
        .and_then(|v| v.trim().parse::<u16>().ok())
        .unwrap_or(DEFAULT_MEDIA_PORT)
}

fn build_injected_source(paths: &AppPaths, media_port: u16) -> Option<String> {
    if !paths.payload_js.is_file() {
        return None;
    }
    let payload = fs::read_to_string(&paths.payload_js).ok()?;
    let cfg = read_config(&paths.config_json);
    let cfg_json = serde_json::to_string(&Value::Object(cfg)).unwrap_or_else(|_| "{}".into());
    let media_json = scan_user_media(paths).to_string();
    let media_base = format!("http://127.0.0.1:{media_port}");

    Some(format!(
        "window.__SHITTIM_MEDIA_BASE_URL__ = {};\n\
         window.__SHITTIM_INIT_CONFIG__ = {};\n\
         window.__SHITTIM_USER_MEDIA__ = {};\n\
         {}\n",
        serde_json::to_string(&media_base).unwrap(),
        cfg_json,
        media_json,
        payload
    ))
}

struct PageWorker {
    stop: Arc<AtomicBool>,
    reinject: Arc<AtomicBool>,
    handle: thread::JoinHandle<()>,
}

fn spawn_page_worker(
    target: CdpTarget,
    paths: AppPaths,
    media_port: u16,
    echo_stdout: bool,
) -> PageWorker {
    let stop = Arc::new(AtomicBool::new(false));
    let reinject = Arc::new(AtomicBool::new(true));
    let stop_c = Arc::clone(&stop);
    let reinject_c = Arc::clone(&reinject);

    let handle = thread::spawn(move || {
        let Ok(mut ws) = connect_ws(&target.web_socket_debugger_url, Duration::from_secs(3)) else {
            return;
        };
        ws.set_read_timeout(Some(Duration::from_millis(250)));

        let mut next_id: u64 = 1;
        let send_cmd = |ws: &mut crate::ws::WsClient, id: &mut u64, method: &str, params: Value| -> bool {
            let msg = json!({ "id": *id, "method": method, "params": params });
            *id += 1;
            ws.send_text(&msg.to_string()).is_ok()
        };

        let _ = send_cmd(&mut ws, &mut next_id, "Runtime.enable", json!({}));
        let _ = send_cmd(&mut ws, &mut next_id, "Page.enable", json!({}));
        let _ = send_cmd(
            &mut ws,
            &mut next_id,
            "Runtime.addBinding",
            json!({ "name": "shittimSaveConfig" }),
        );

        append_log(
            &paths.log_file,
            &format!("Attached to Antigravity page: {} ({})", target.title, target.id),
            echo_stdout,
        );

        let mut last_inject = Instant::now() - Duration::from_secs(10);

        while !stop_c.load(Ordering::Relaxed) && !SHUTDOWN.load(Ordering::Relaxed) {
            if reinject_c.swap(false, Ordering::SeqCst)
                && last_inject.elapsed() >= Duration::from_millis(350)
            {
                if let Some(src) = build_injected_source(&paths, media_port) {
                    if !send_cmd(
                        &mut ws,
                        &mut next_id,
                        "Runtime.evaluate",
                        json!({
                            "expression": src,
                            "returnByValue": false,
                            "awaitPromise": false
                        }),
                    ) {
                        break;
                    }
                    last_inject = Instant::now();
                }
            }

            match ws.read_event() {
                Ok(Some(WsEvent::Text(raw))) => {
                    if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                        let method = val.get("method").and_then(Value::as_str).unwrap_or("");
                        match method {
                            "Runtime.bindingCalled" => {
                                let name = val
                                    .pointer("/params/name")
                                    .and_then(Value::as_str)
                                    .unwrap_or("");
                                if name == "shittimSaveConfig" {
                                    if let Some(payload_str) =
                                        val.pointer("/params/payload").and_then(Value::as_str)
                                    {
                                        if let Ok(Value::Object(patch)) =
                                            serde_json::from_str::<Value>(payload_str)
                                        {
                                            let _ = save_config_merge(&paths.config_json, &patch);
                                        }
                                    }
                                }
                            }
                            "Page.loadEventFired" | "Page.domContentEventFired" => {
                                reinject_c.store(true, Ordering::SeqCst);
                            }
                            _ => {}
                        }
                    }
                }
                Ok(Some(WsEvent::Closed)) => break,
                Ok(None) => {}
                Err(_) => break,
            }
        }
    });

    PageWorker {
        stop,
        reinject,
        handle,
    }
}

fn dir_latest_mtime(paths: &[&Path]) -> Option<SystemTime> {
    let mut latest: Option<SystemTime> = None;
    for p in paths {
        if p.is_file() {
            if let Ok(m) = p.metadata().and_then(|m| m.modified()) {
                latest = Some(match latest {
                    Some(cur) if cur >= m => cur,
                    _ => m,
                });
            }
        } else if p.is_dir() {
            if let Ok(entries) = fs::read_dir(p) {
                for entry in entries.flatten() {
                    if let Ok(m) = entry.metadata().and_then(|m| m.modified()) {
                        latest = Some(match latest {
                            Some(cur) if cur >= m => cur,
                            _ => m,
                        });
                    }
                }
            }
        }
    }
    latest
}

pub fn run_daemon(paths: &AppPaths, watch_sources: bool, echo_stdout: bool) -> Result<()> {
    SHUTDOWN.store(false, Ordering::SeqCst);
    register_shutdown_flag(&SHUTDOWN);

    if !paths.payload_js.is_file() {
        let rep = build_payload(paths)?;
        append_log(
            &paths.log_file,
            &format!(
                "Built initial payload ({} bytes, {} lazy modules)",
                rep.size_bytes, rep.modules_built
            ),
            echo_stdout,
        );
    }

    let sidecar_state = Arc::new(Mutex::new(SidecarSyncState::default()));
    let preferred_port = configured_media_port();
    let mut media_server = MediaServer::start(paths.clone(), preferred_port, Arc::clone(&sidecar_state))?;
    let media_port = media_server.port;

    let _ = fs::write(&paths.pid_file, format!("{}\n", std::process::id()));
    append_log(
        &paths.log_file,
        &format!(
            "Shittim Chest Daemon started (PID {}, Media/Sync HTTP http://127.0.0.1:{})",
            std::process::id(),
            media_port
        ),
        echo_stdout,
    );

    let mut workers: HashMap<String, PageWorker> = HashMap::new();
    let mut last_watch_mtime =
        dir_latest_mtime(&[&paths.themes_json, &paths.engine_dir]);
    let mut last_trim = Instant::now();

    while !SHUTDOWN.load(Ordering::Relaxed) {
        if watch_sources {
            let cur_mtime = dir_latest_mtime(&[&paths.themes_json, &paths.engine_dir]);
            if cur_mtime != last_watch_mtime {
                last_watch_mtime = cur_mtime;
                match build_payload(paths) {
                    Ok(rep) => {
                        append_log(
                            &paths.log_file,
                            &format!("Hot-rebuilt payload ({} bytes)", rep.size_bytes),
                            echo_stdout,
                        );
                        for w in workers.values() {
                            w.reinject.store(true, Ordering::SeqCst);
                        }
                    }
                    Err(e) => append_log(&paths.log_file, &format!("Rebuild error: {e}"), echo_stdout),
                }
            }
        }

        // Prune finished page workers
        let dead_ids: Vec<String> = workers
            .iter()
            .filter(|(_, w)| w.handle.is_finished())
            .map(|(k, _)| k.clone())
            .collect();
        for id in dead_ids {
            if let Some(w) = workers.remove(&id) {
                let _ = w.handle.join();
            }
        }

        // Poll Antigravity CDP targets
        if let Some(info) = read_port_info() {
            if let Ok(targets) = fetch_targets(info.port, Duration::from_secs(2)) {
                let pages = filter_antigravity_pages(targets);
                let live_ids: HashSet<String> = pages.iter().map(|p| p.id.clone()).collect();
                let stale_ids: Vec<String> = workers
                    .keys()
                    .filter(|id| !live_ids.contains(*id))
                    .cloned()
                    .collect();
                for id in stale_ids {
                    if let Some(w) = workers.remove(&id) {
                        w.stop.store(true, Ordering::SeqCst);
                        let _ = w.handle.join();
                    }
                }
                for page in pages {
                    if !workers.contains_key(&page.id) {
                        let w = spawn_page_worker(page.clone(), paths.clone(), media_port, echo_stdout);
                        workers.insert(page.id, w);
                    }
                }
            }
        }

        if last_trim.elapsed() >= Duration::from_secs(30) {
            trim_working_set();
            last_trim = Instant::now();
        }

        for _ in 0..15 {
            if SHUTDOWN.load(Ordering::Relaxed) {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
    }

    for (_, w) in workers {
        w.stop.store(true, Ordering::SeqCst);
        let _ = w.handle.join();
    }
    media_server.shutdown();
    let _ = fs::remove_file(&paths.pid_file);
    append_log(&paths.log_file, "Shittim Chest Daemon stopped cleanly.", echo_stdout);
    Ok(())
}
