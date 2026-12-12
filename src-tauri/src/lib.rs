mod files;

use std::path::PathBuf;
use tauri::{Manager, State};

/// 起動時に決めた `~/.claude.json` のパス。
struct ClaudeJson(PathBuf);

#[tauri::command]
fn claude_json_path(claude_json: State<ClaudeJson>) -> PathBuf {
    claude_json.0.clone()
}

#[tauri::command]
fn atomic_write(
    claude_json: State<ClaudeJson>,
    path: PathBuf,
    contents: String,
) -> Result<(), String> {
    files::check_writable(&path, &claude_json.0)?;
    files::atomic_write(&path, contents.as_bytes())
        .map_err(|e| format!("{} に書き込めませんでした: {e}", path.display()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let claude_json = app.path().home_dir()?.join(".claude.json");
            app.manage(ClaudeJson(claude_json));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![claude_json_path, atomic_write])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
