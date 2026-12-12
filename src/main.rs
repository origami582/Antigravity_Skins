use shittim_skin::builder::build_payload;
use shittim_skin::daemon::run_daemon;
use shittim_skin::installer::{install, print_status, start_daemon, stop_daemon, uninstall};
use shittim_skin::paths::AppPaths;
use std::env;
use std::path::PathBuf;
use std::process;

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let mut root: Option<PathBuf> = None;
    let mut no_startup = false;
    let mut watch = false;
    let mut positional: Vec<String> = Vec::new();

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--root" => {
                if i + 1 < args.len() {
                    root = Some(PathBuf::from(&args[i + 1]));
                    i += 2;
                    continue;
                }
            }
            "--no-startup" => no_startup = true,
            "--watch" => watch = true,
            other => positional.push(other.to_string()),
        }
        i += 1;
    }

    let cmd = positional.first().map(String::as_str).unwrap_or("status");
    let paths = AppPaths::discover(root.as_deref());

    let res = match cmd {
        "build" => build_payload(&paths).map(|rep| {
            println!(
                "[shittim] Built {} ({} bytes, {} themes, {} lazy modules) in {}ms",
                rep.out_path.display(),
                rep.size_bytes,
                rep.theme_names.len(),
                rep.modules_built,
                rep.elapsed_ms
            );
        }),
        "install" => install(&paths, no_startup),
        "uninstall" => uninstall(&paths),
        "start" => start_daemon(&paths, watch).map(|pid| {
            println!("[shittim] Started daemon (PID {pid}).");
        }),
        "stop" => stop_daemon(&paths).map(|pid| match pid {
            Some(p) => println!("[shittim] Stopped daemon (PID {p})."),
            None => println!("[shittim] Daemon is not running."),
        }),
        "restart" => {
            let _ = stop_daemon(&paths);
            start_daemon(&paths, watch).map(|pid| {
                println!("[shittim] Restarted daemon (PID {pid}).");
            })
        }
        "daemon" => run_daemon(&paths, watch, true),
        "status" => {
            print_status(&paths);
            Ok(())
        }
        _ => {
            println!("Usage: shittim-skin [--root <dir>] <build|install|start|stop|restart|status|uninstall|daemon> [--watch] [--no-startup]");
            Ok(())
        }
    };

    if let Err(err) = res {
        eprintln!("[shittim] Error: {err}");
        process::exit(1);
    }
}
