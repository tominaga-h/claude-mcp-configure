//! アプリのメニューの「設定…」（Cmd+,）。画面はフロントが出すので、押されたことを知らせるだけにする。

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::{AppHandle, Emitter, Runtime};

pub const MENU_ID: &str = "settings";

/// フロントが受け取り、設定のダイアログを開くイベント。
const SETTINGS_REQUESTED: &str = "settings-requested";

/// macOS の慣習どおり、アプリのメニューの「About」のすぐ下に置く。
pub fn add_menu_item<R: Runtime>(app: &AppHandle<R>, menu: &Menu<R>) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    if let Some(app_menu) = menu.items()?.first().and_then(|item| item.as_submenu()) {
        let item = MenuItem::with_id(app, MENU_ID, "設定…", true, Some("CmdOrCtrl+,"))?;
        app_menu.insert_items(&[&PredefinedMenuItem::separator(app)?, &item], 1)?;
    }
    Ok(())
}

pub fn open<R: Runtime>(app: &AppHandle<R>) {
    if let Err(error) = app.emit(SETTINGS_REQUESTED, ()) {
        eprintln!("{SETTINGS_REQUESTED} を送れませんでした: {error}");
    }
}
