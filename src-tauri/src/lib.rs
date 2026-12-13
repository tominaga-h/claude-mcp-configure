mod backups;
mod files;
mod quit;
mod settings;

use std::path::PathBuf;
use tauri::{Manager, State};
use tauri_plugin_fs::FsExt;

/// 起動時に決めた `~/.claude.json` のパス。`MCP_CONFIGURE_CLAUDE_JSON` で差し替えられる。
struct ClaudeJson(PathBuf);

/// 起動時に決めた Claude Desktop の設定ファイルのパス。`~/.claude.json` を差し替えている間は本物を使わない。
struct DesktopConfig(PathBuf);

/// 退避先・登録したプロジェクト・バックアップを置くフォルダー。差し替え中は本物と分ける。
pub(crate) struct AppData(pub(crate) PathBuf);

#[tauri::command]
fn app_data_path(app_data: State<AppData>) -> PathBuf {
    app_data.0.clone()
}

#[tauri::command]
fn claude_json_path(claude_json: State<ClaudeJson>) -> PathBuf {
    claude_json.0.clone()
}

#[tauri::command]
fn desktop_config_path(desktop: State<DesktopConfig>) -> PathBuf {
    desktop.0.clone()
}

#[tauri::command]
fn atomic_write(
    claude_json: State<ClaudeJson>,
    desktop: State<DesktopConfig>,
    path: PathBuf,
    contents: String,
) -> Result<(), String> {
    files::check_writable(&path, &[&claude_json.0, &desktop.0])?;
    files::atomic_write(&path, contents.as_bytes())
        .map_err(|e| format!("{} に書き込めませんでした: {e}", path.display()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(quit::Unsaved::default())
        .menu(|app| {
            let menu = quit::menu(app)?;
            backups::add_menu_item(app, &menu)?;
            settings::add_menu_item(app, &menu)?;
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            if event.id() == backups::MENU_ID {
                backups::open(app);
            } else if event.id() == settings::MENU_ID {
                settings::open(app);
            } else {
                quit::on_menu_event(app, event);
            }
        })
        .on_window_event(quit::on_window_event)
        .setup(|app| {
            let env = std::env::var_os(files::CLAUDE_JSON_ENV);
            let app_data_dir = app.path().app_data_dir()?;
            let (claude_json, desktop, app_data) = match files::claude_json_override(env) {
                Some(path) => {
                    // capabilities は $HOME/.claude.json と $APPDATA の決まった場所しか許していないので、
                    // 差し替え先とその間のデータフォルダーも使えるようにする。開発用なので、
                    // fs プラグインのすべてのコマンドに許すことになっても構わない
                    let app_data = files::override_app_data_dir(&app_data_dir);
                    let desktop = files::desktop_config_override(
                        std::env::var_os(files::DESKTOP_CONFIG_ENV),
                        &path,
                    );
                    app.fs_scope().allow_file(&path)?;
                    app.fs_scope().allow_file(&desktop)?;
                    app.fs_scope().allow_directory(&app_data, true)?;
                    (path, desktop, app_data)
                }
                None => (
                    app.path().home_dir()?.join(".claude.json"),
                    files::desktop_config_path(&app.path().config_dir()?),
                    app_data_dir,
                ),
            };
            app.manage(ClaudeJson(claude_json));
            app.manage(DesktopConfig(desktop));
            app.manage(AppData(app_data));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            claude_json_path,
            desktop_config_path,
            app_data_path,
            atomic_write,
            quit::set_unsaved,
            quit::quit
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
