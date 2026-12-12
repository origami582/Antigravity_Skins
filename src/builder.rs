//! Compiles themes/themes.json + engine/core.js -> dist/theme_payload.js
//! and emits compacted lazy modules into dist/engine/*.js.

use crate::config::{atomic_write, now_unix_ms};
use crate::paths::AppPaths;
use crate::Result;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

const THEMES_PLACEHOLDER: &str = "/*__THEMES_PLACEHOLDER__*/{}";
const BUILD_VER_PLACEHOLDER: &str = r#"/*__BUILD_VER_PLACEHOLDER__*/"dev""#;
const LAZY_MODULES: &[&str] = &["boot.js", "picker.js", "arona-overlay.js", "studio.js"];

#[derive(Debug, Clone)]
pub struct BuildReport {
    pub out_path: PathBuf,
    pub size_bytes: usize,
    pub theme_names: Vec<String>,
    pub modules_built: usize,
    pub elapsed_ms: u128,
}

pub fn compact_js(src: &str) -> String {
    let mut out = String::with_capacity(src.len());
    for line in src.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed == "//"
            || trimmed.starts_with("// ")
            || trimmed.starts_with("//=")
            || trimmed.starts_with("//-")
        {
            continue;
        }
        out.push_str(trimmed);
        out.push('\n');
    }
    out
}

pub fn build_payload(paths: &AppPaths) -> Result<BuildReport> {
    let started = Instant::now();
    let themes_raw = fs::read_to_string(&paths.themes_json)
        .map_err(|e| format!("Failed reading {}: {e}", paths.themes_json.display()))?;
    let themes_val: Value = serde_json::from_str(&themes_raw)
        .map_err(|e| format!("Invalid JSON in {}: {e}", paths.themes_json.display()))?;
    let themes_obj = themes_val
        .as_object()
        .ok_or_else(|| "themes.json root must be a JSON object".to_string())?;

    let theme_names: Vec<String> = themes_obj.keys().cloned().collect();
    validate_theme_assets(themes_obj, &paths.themes_dir)?;

    let core_src = fs::read_to_string(&paths.engine_js)
        .map_err(|e| format!("Failed reading {}: {e}", paths.engine_js.display()))?;
    if !core_src.contains(THEMES_PLACEHOLDER) {
        return Err(format!(
            "engine/core.js missing required placeholder {THEMES_PLACEHOLDER}"
        ));
    }

    let build_ver = format!("shittim-{}", now_unix_ms());
    let themes_compact = serde_json::to_string(&themes_val)
        .map_err(|e| format!("Failed serializing themes.json: {e}"))?;

    let merged = core_src
        .replace(THEMES_PLACEHOLDER, &themes_compact)
        .replace(BUILD_VER_PLACEHOLDER, &serde_json::to_string(&build_ver).unwrap());
    let compacted = compact_js(&merged);

    fs::create_dir_all(&paths.dist_engine_dir)
        .map_err(|e| format!("Failed creating {}: {e}", paths.dist_engine_dir.display()))?;
    atomic_write(&paths.payload_js, compacted.as_bytes())?;

    let mut modules_built = 0;
    for module_name in LAZY_MODULES {
        let src_path = paths.engine_dir.join(module_name);
        if src_path.is_file() {
            let src = fs::read_to_string(&src_path)
                .map_err(|e| format!("Failed reading {}: {e}", src_path.display()))?;
            let dst = paths.dist_engine_dir.join(module_name);
            atomic_write(&dst, compact_js(&src).as_bytes())?;
            modules_built += 1;
        }
    }

    Ok(BuildReport {
        out_path: paths.payload_js.clone(),
        size_bytes: compacted.len(),
        theme_names,
        modules_built,
        elapsed_ms: started.elapsed().as_millis(),
    })
}

fn validate_theme_assets(
    themes_obj: &serde_json::Map<String, Value>,
    themes_dir: &Path,
) -> Result<()> {
    const KEYS: &[&str] = &["wallpaper", "wallpaperVideo", "agentAvatar", "userAvatar"];
    for (name, theme_val) in themes_obj {
        let Some(map) = theme_val.as_object() else {
            continue;
        };
        for key in KEYS {
            if let Some(s) = map.get(*key).and_then(Value::as_str) {
                let trimmed = s.trim();
                if trimmed.is_empty()
                    || trimmed.starts_with("data:")
                    || trimmed.starts_with("http://")
                    || trimmed.starts_with("https://")
                {
                    continue;
                }
                let p = themes_dir.join(trimmed);
                if !p.is_file() {
                    return Err(format!(
                        "Theme '{name}' references missing asset '{trimmed}' ({})",
                        p.display()
                    ));
                }
            }
        }
    }
    Ok(())
}
