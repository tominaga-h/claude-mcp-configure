//! アプリのメニューの「設定…」（Cmd+,）。メインと別の小さなウィンドウで開く。
//! メインをぼかさないので、透明度を動かしながらサイドバーの変化を見られる。

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::{AppHandle, Manager, Runtime, TitleBarStyle, WebviewUrl, WebviewWindowBuilder};

pub const MENU_ID: &str = "settings";

/// 設定ウィンドウのラベル。capabilities/settings.json もこの名前で許可を絞る。
pub const WINDOW_LABEL: &str = "settings";

/// macOS の慣習どおり、アプリのメニューの「About」のすぐ下に置く。
pub fn add_menu_item<R: Runtime>(app: &AppHandle<R>, menu: &Menu<R>) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    if let Some(app_menu) = menu.items()?.first().and_then(|item| item.as_submenu()) {
        let item = MenuItem::with_id(app, MENU_ID, "設定…", true, Some("CmdOrCtrl+,"))?;
        app_menu.insert_items(&[&PredefinedMenuItem::separator(app)?, &item], 1)?;
    }
    Ok(())
}

/// 開いていれば前に出し、無ければ作る。画面は同じ index.html を `?view=settings` で読む。
pub fn open<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(
        app,
        WINDOW_LABEL,
        WebviewUrl::App("index.html?view=settings".into()),
    )
    .title("設定")
    .inner_size(720.0, 420.0)
    .resizable(false)
    .minimizable(false)
    .maximizable(false)
    .title_bar_style(TitleBarStyle::Overlay)
    .hidden_title(true)
    .center()
    .build();
    if let Err(error) = built {
        eprintln!("設定のウィンドウを開けませんでした: {error}");
    }
}
