//! メニューの「バックアップフォルダを Finder で開く」（S-21）。復元は手作業でよいので、開くだけにする。

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_opener::OpenerExt;

pub const MENU_ID: &str = "open-backups";

/// 標準のメニューの File の先頭に足す。
pub fn add_menu_item<R: Runtime>(app: &AppHandle<R>, menu: &Menu<R>) -> tauri::Result<()> {
    let file_menu = menu.items()?.into_iter().find_map(|item| {
        let submenu = item.as_submenu()?.clone();
        (submenu.text().ok()? == "File").then_some(submenu)
    });
    if let Some(file_menu) = file_menu {
        let item = MenuItem::with_id(
            app,
            MENU_ID,
            "バックアップフォルダを Finder で開く",
            true,
            None::<&str>,
        )?;
        file_menu.prepend_items(&[&item, &PredefinedMenuItem::separator(app)?])?;
    }
    Ok(())
}

/// フロントが保存のたびにバックアップを書く `appDataDir()/backups` を開く。まだ一度も保存していなければ作る。
pub fn open<R: Runtime>(app: &AppHandle<R>) {
    let opened = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())
        .and_then(|dir| {
            let backups = dir.join("backups");
            std::fs::create_dir_all(&backups)
                .map_err(|e| format!("{} を作れません: {e}", backups.display()))?;
            app.opener()
                .open_path(backups.to_string_lossy(), None::<&str>)
                .map_err(|e| e.to_string())
        });
    if let Err(error) = opened {
        eprintln!("バックアップフォルダを開けませんでした: {error}");
    }
}
