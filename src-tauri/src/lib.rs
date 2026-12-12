mod backups;
mod files;
mod quit;

use std::path::PathBuf;
use tauri::{Manager, State};
use tauri_plugin_fs::FsExt;

/// 起動時に決めた `~/.claude.json` のパス。`MCP_CONFIGURE_CLAUDE_JSON` で差し替えられる。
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
        .manage(quit::Unsaved::default())
        .menu(|app| {
            let menu = quit::menu(app)?;
            backups::add_menu_item(app, &menu)?;
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            if event.id() == backups::MENU_ID {
                backups::open(app);
            } else {
                quit::on_menu_event(app, event);
            }
        })
        .on_window_event(quit::on_window_event)
        .setup(|app| {
            let env = std::env::var_os(files::CLAUDE_JSON_ENV);
            let claude_json = match files::claude_json_override(env) {
                Some(path) => {
                    // capabilities は $HOME/.claude.json しか許していないので、差し替え先も読めるようにする。
                    // 開発用のコピーなので、fs プラグインのすべてのコマンドに許すことになっても構わない
                    app.fs_scope().allow_file(&path)?;
                    path
                }
                None => app.path().home_dir()?.join(".claude.json"),
            };
            app.manage(ClaudeJson(claude_json));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            claude_json_path,
            atomic_write,
            quit::set_unsaved,
            quit::quit
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
