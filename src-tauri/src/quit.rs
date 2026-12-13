//! 未保存の変更があるまま終了しようとしたら止めて、フロントに確認を頼む（F-23）。

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuEvent, MenuItem};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, Window, WindowEvent};

/// フロントが受け取り、保存・破棄・キャンセルのダイアログを出すイベント。
pub const QUIT_REQUESTED: &str = "quit-requested";

const QUIT_MENU_ID: &str = "quit";

/// tauri.conf.json の最初のウィンドウ。未保存の変更を持つのはこのウィンドウだけ。
const MAIN_WINDOW: &str = "main";

/// 未保存の変更があるか。フロントが変わるたびに `set_unsaved` で知らせる。
#[derive(Default)]
pub struct Unsaved(AtomicBool);

#[tauri::command]
pub fn set_unsaved(unsaved: State<Unsaved>, value: bool) {
    unsaved.0.store(value, Ordering::Relaxed);
}

/// ダイアログで保存か破棄を選んだあとに、フロントが呼ぶ。
#[tauri::command]
pub fn quit<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}

/// 標準のメニューの「終了」（Cmd+Q）は NSApplication の terminate: を直接呼び、止められる
/// イベントを経ずに終わる。同じ場所に同じショートカットの自前の項目を置き、`on_menu_event` で受ける。
pub fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    #[cfg(target_os = "macos")]
    if let Some(app_menu) = menu.items()?.first().and_then(|item| item.as_submenu()) {
        let items = app_menu.items()?;
        if items
            .last()
            .is_some_and(|item| item.as_predefined_menuitem().is_some())
        {
            app_menu.remove_at(items.len() - 1)?;
        }
        let label = format!("Quit {}", app.package_info().name);
        app_menu.append(&MenuItem::with_id(
            app,
            QUIT_MENU_ID,
            label,
            true,
            Some("CmdOrCtrl+Q"),
        )?)?;
    }
    Ok(menu)
}

pub fn on_menu_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if event.id() == QUIT_MENU_ID && !ask_if_unsaved(app) {
        app.exit(0);
    }
}

/// メインのウィンドウの閉じるボタンと Cmd+W。設定のウィンドウは変更を持たないので、そのまま閉じる。
pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event
        && window.label() == MAIN_WINDOW
        && ask_if_unsaved(window.app_handle())
    {
        api.prevent_close();
    }
}

/// 未保存の変更があればフロントに確認を頼んで true を返す。
fn ask_if_unsaved<R: Runtime>(app: &AppHandle<R>) -> bool {
    if !app.state::<Unsaved>().0.load(Ordering::Relaxed) {
        return false;
    }
    if let Err(error) = app.emit(QUIT_REQUESTED, ()) {
        // フロントに届かなければダイアログを出せないので、変更を守るために終了は止めたままにする
        eprintln!("{QUIT_REQUESTED} を送れませんでした: {error}");
    }
    true
}
