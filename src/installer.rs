use crate::builder::build_payload;
use crate::cdp::{cleanup_open_pages, fetch_targets, filter_antigravity_pages};
use crate::daemon::configured_media_port;
use crate::paths::{read_port_info, resolve_daemon_exe, resolve_port_file, AppPaths};
use crate::sys::{is_pid_alive, process_rss_kb, spawn_detached, terminate_pid};
use crate::Result;
use std::fs;
use std::thread;
use std::time::Duration;

#[cfg(windows)]
const WIN_TASK_NAME: &str = "ShittimChestAntigravity";

pub fn read_running_pid(paths: &AppPaths) -> Option<u32> {
    let raw = fs::read_to_string(&paths.pid_file).ok()?;
    let pid: u32 = raw.trim().parse().ok()?;
    if pid > 0 && is_pid_alive(pid) {
        Some(pid)
    } else {
        None
    }
}

pub fn stop_daemon(paths: &AppPaths) -> Result<Option<u32>> {
    if !paths.pid_file.is_file() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&paths.pid_file).unwrap_or_default();
    let pid: u32 = raw.trim().parse().unwrap_or(0);
    let stopped = if pid > 0 && is_pid_alive(pid) {
        terminate_pid(pid);
        for _ in 0..12 {
            thread::sleep(Duration::from_millis(80));
            if !is_pid_alive(pid) {
                break;
            }
        }
        Some(pid)
    } else {
        None
    };
    let _ = fs::remove_file(&paths.pid_file);
    Ok(stopped)
}

pub fn start_daemon(paths: &AppPaths, watch_sources: bool) -> Result<u32> {
    if !paths.payload_js.is_file() {
        let rep = build_payload(paths)?;
        println!(
            "[shittim] Built dist/theme_payload.js ({} bytes, {} modules).",
            rep.size_bytes, rep.modules_built
        );
    }
    if let Some(pid) = read_running_pid(paths) {
        return Ok(pid);
    }
    let daemon_exe = resolve_daemon_exe();
    let mut args = vec![
        "--root".to_string(),
        paths.root.to_string_lossy().to_string(),
    ];
    if watch_sources {
        args.push("--watch".to_string());
    }
    let pid = spawn_detached(&daemon_exe, &args, &paths.root)?;
    for _ in 0..20 {
        thread::sleep(Duration::from_millis(100));
        if let Some(recorded) = read_running_pid(paths) {
            return Ok(recorded);
        }
    }
    Ok(pid)
}

#[cfg(windows)]
fn register_startup_task(paths: &AppPaths) -> Result<()> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let daemon_exe = resolve_daemon_exe();
    let tr = format!(
        "\"{}\" --root \"{}\"",
        daemon_exe.display(),
        paths.root.display()
    );
    let out = Command::new("schtasks.exe")
        .args([
            "/create",
            "/tn",
            WIN_TASK_NAME,
            "/tr",
            &tr,
            "/sc",
            "ONLOGON",
            "/f",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed invoking schtasks.exe: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        println!("[shittim] Note: Could not create Windows auto-start task ({err}). Daemon will still run now.");
    } else {
        println!("[shittim] Registered Windows startup task '{WIN_TASK_NAME}'.");
    }
    Ok(())
}

#[cfg(not(windows))]
fn register_startup_task(_paths: &AppPaths) -> Result<()> {
    Ok(())
}

#[cfg(windows)]
fn remove_startup_task() {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let _ = Command::new("schtasks.exe")
        .args(["/delete", "/tn", WIN_TASK_NAME, "/f"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

#[cfg(not(windows))]
fn remove_startup_task() {}

pub fn install(paths: &AppPaths, no_startup: bool) -> Result<()> {
    let rep = build_payload(paths)?;
    println!(
        "[shittim] Compiled Shittim Chest payload: {} bytes ({} themes, {} modules) in {}ms",
        rep.size_bytes,
        rep.theme_names.len(),
        rep.modules_built,
        rep.elapsed_ms
    );
    let _ = stop_daemon(paths);
    if !no_startup {
        let _ = register_startup_task(paths);
    }
    let pid = start_daemon(paths, false)?;
    println!("[shittim] Shittim Chest Daemon is running (PID {pid}).");
    Ok(())
}

pub fn uninstall(paths: &AppPaths) -> Result<()> {
    if let Some(pid) = stop_daemon(paths)? {
        println!("[shittim] Stopped daemon (PID {pid}).");
    }
    remove_startup_task();
    if let Some(info) = read_port_info() {
        let cleaned = cleanup_open_pages(info.port);
        if cleaned > 0 {
            println!("[shittim] Cleaned Shittim Chest UI from {cleaned} open Antigravity window(s).");
        }
    }
    println!("[shittim] Uninstalled cleanly. Antigravity original files were never modified.");
    Ok(())
}

pub fn print_status(paths: &AppPaths) {
    println!("Root directory : {}", paths.root.display());
    println!(
        "Payload built  : {}",
        if paths.payload_js.is_file() { "yes" } else { "no" }
    );
    println!("Media/Sync URL : http://127.0.0.1:{}", configured_media_port());
    match read_running_pid(paths) {
        Some(pid) => {
            let mem = process_rss_kb(pid)
                .map(|kb| format!("{:.2} MB", kb as f64 / 1024.0))
                .unwrap_or_else(|| "n/a".into());
            println!("Daemon status  : RUNNING (PID {pid}, RAM {mem})");
        }
        None => println!("Daemon status  : STOPPED"),
    }
    let port_file = resolve_port_file();
    match read_port_info() {
        Some(info) => match fetch_targets(info.port, Duration::from_secs(2)) {
            Ok(targets) => {
                let pages = filter_antigravity_pages(targets);
                println!(
                    "Antigravity CDP: port {} ({} page(s)) via {}",
                    info.port,
                    pages.len(),
                    info.port_file.display()
                );
            }
            Err(err) => {
                println!(
                    "Antigravity CDP: port {} (error: {}) via {}",
                    info.port,
                    err,
                    info.port_file.display()
                );
            }
        },
        None => println!(
            "Antigravity CDP: not detected yet (expected {})",
            port_file.display()
        ),
    }
}
