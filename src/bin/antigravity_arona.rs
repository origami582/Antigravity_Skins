#![cfg_attr(windows, windows_subsystem = "windows")]

//! Standalone GUI-subsystem launcher for Google Antigravity + Shittim Chest (Blue Archive).
//! Double-clicking Antigravity_Arona.exe:
//!   1. Locates the Antigravity_Skins project root (adjacent dir or compiled-in fallback)
//!   2. Ensures dist/theme_payload.js is compiled
//!   3. Starts shittim-daemon.exe silently in the background if not already running
//!   4. Launches Antigravity.exe with --remote-debugging-port=0

use shittim_skin::builder::build_payload;
use shittim_skin::installer::read_running_pid;
use shittim_skin::paths::AppPaths;
use shittim_skin::sys::spawn_detached;
use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::Duration;

const COMPILED_ROOT: &str = env!("CARGO_MANIFEST_DIR");

fn resolve_shittim_root() -> PathBuf {
    if let Ok(exe) = env::current_exe() {
        if let Some(dir) = exe.parent() {
            for ancestor in dir.ancestors().take(4) {
                if ancestor.join("themes").join("themes.json").is_file() {
                    return ancestor.to_path_buf();
                }
            }
        }
    }
    let fallback = PathBuf::from(COMPILED_ROOT);
    if fallback.join("themes").join("themes.json").is_file() {
        return fallback;
    }
    env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

fn find_daemon_exe(root: &Path) -> Option<PathBuf> {
    let candidates = [
        root.join("target").join("release").join("shittim-daemon.exe"),
        root.join("shittim-daemon.exe"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

fn find_antigravity_exe() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(local) = env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        candidates.push(local.join("Programs").join("antigravity").join("Antigravity.exe"));
        candidates.push(local.join("Programs").join("Antigravity").join("Antigravity.exe"));
        candidates.push(local.join("Antigravity").join("Antigravity.exe"));
    }
    if let Some(pf) = env::var_os("ProgramFiles").map(PathBuf::from) {
        candidates.push(pf.join("Antigravity").join("Antigravity.exe"));
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn main() {
    let root = resolve_shittim_root();
    let paths = AppPaths::discover(Some(&root));

    // 1. Ensure payload is built
    if !paths.payload_js.is_file() {
        let _ = build_payload(&paths);
    }

    // 2. Start Shittim Chest background daemon if not running
    if read_running_pid(&paths).is_none() {
        if let Some(daemon_exe) = find_daemon_exe(&root) {
            let args = vec![
                "--root".to_string(),
                paths.root.to_string_lossy().to_string(),
            ];
            let _ = spawn_detached(&daemon_exe, &args, &paths.root);
            for _ in 0..15 {
                thread::sleep(Duration::from_millis(80));
                if read_running_pid(&paths).is_some() {
                    break;
                }
            }
        }
    }

    // 3. Launch Google Antigravity with local CDP port enabled
    if let Some(agy_exe) = find_antigravity_exe() {
        let mut cmd = Command::new(&agy_exe);
        cmd.arg("--remote-debugging-port=0");
        // Forward any extra CLI arguments passed to Antigravity_Arona.exe (e.g. folder drag-and-drop)
        for arg in env::args().skip(1) {
            cmd.arg(arg);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0000_0008); // DETACHED_PROCESS
        }
        let _ = cmd.spawn();
    }
}
