import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { parsePaneWidths, type PaneWidths } from "@/core/layout";
import { parseSidebarTransparency, type SidebarTransparency } from "@/core/preferences";

/** 設定のウィンドウで透明度を変えたことを、メインのウィンドウに知らせるイベント。 */
const SIDEBAR_TRANSPARENCY_CHANGED = "sidebar-transparency-changed";

export function emitSidebarTransparencyChanged(value: SidebarTransparency): Promise<void> {
  return emit(SIDEBAR_TRANSPARENCY_CHANGED, value);
}

export function onSidebarTransparencyChanged(handler: (value: SidebarTransparency) => void): Promise<UnlistenFn> {
  return listen<number>(SIDEBAR_TRANSPARENCY_CHANGED, (event) => handler(parseSidebarTransparency(String(event.payload))));
}

/** 見た目の好みなので、~/.claude.json の差し替えとは関係なく、この Mac のアプリに 1 つだけ持つ。 */
const SIDEBAR_TRANSPARENCY_KEY = "mcp-configure.sidebarTransparency";

export function readSidebarTransparency(): SidebarTransparency {
  return parseSidebarTransparency(localStorage.getItem(SIDEBAR_TRANSPARENCY_KEY));
}

export function writeSidebarTransparency(value: SidebarTransparency): void {
  localStorage.setItem(SIDEBAR_TRANSPARENCY_KEY, String(value));
}

const PANE_WIDTHS_KEY = "mcp-configure.paneWidths";

export function readPaneWidths(): PaneWidths {
  return parsePaneWidths(localStorage.getItem(PANE_WIDTHS_KEY));
}

export function writePaneWidths(widths: PaneWidths): void {
  localStorage.setItem(PANE_WIDTHS_KEY, JSON.stringify(widths));
}
