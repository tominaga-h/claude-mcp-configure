import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { parseSidebarTransparency, type SidebarTransparency } from "@/core/preferences";

/** アプリのメニューの「設定…」（Cmd+,）が押された。 */
export function onSettingsRequested(handler: () => void): Promise<UnlistenFn> {
  return listen("settings-requested", handler);
}

/** 見た目の好みなので、~/.claude.json の差し替えとは関係なく、この Mac のアプリに 1 つだけ持つ。 */
const SIDEBAR_TRANSPARENCY_KEY = "mcp-configure.sidebarTransparency";

export function readSidebarTransparency(): SidebarTransparency {
  return parseSidebarTransparency(localStorage.getItem(SIDEBAR_TRANSPARENCY_KEY));
}

export function writeSidebarTransparency(value: SidebarTransparency): void {
  localStorage.setItem(SIDEBAR_TRANSPARENCY_KEY, String(value));
}
