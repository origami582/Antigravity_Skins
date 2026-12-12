#![cfg_attr(windows, windows_subsystem = "windows")]

use shittim_skin::daemon::run_daemon;
use shittim_skin::paths::AppPaths;
use std::env;
use std::path::PathBuf;

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let mut root: Option<PathBuf> = None;
    let mut watch = false;

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--root" if i + 1 < args.len() => {
                root = Some(PathBuf::from(&args[i + 1]));
                i += 2;
                continue;
            }
            "--watch" => watch = true,
            _ => {}
        }
        i += 1;
    }

    let paths = AppPaths::discover(root.as_deref());
    let _ = run_daemon(&paths, watch, false);
}
