import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { parsePaneWidths, type PaneWidths } from "@/core/layout";
import type { ProjectPath } from "@/core/model";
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

/**
 * サイドバーから隠したプロジェクト。読み書きする ~/.claude.json ごとに分けて持つので、
 * MCP_CONFIGURE_CLAUDE_JSON でコピーを読んでいるあいだに隠したものは、本物の一覧に響かない。
 */
const hiddenProjectsKey = (claudeJsonPath: string) => `mcp-configure.hiddenProjects:${claudeJsonPath}`;

export function readHiddenProjects(claudeJsonPath: string): ProjectPath[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(hiddenProjectsKey(claudeJsonPath)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((path): path is ProjectPath => typeof path === "string") : [];
  } catch {
    return [];
  }
}

export function writeHiddenProjects(claudeJsonPath: string, paths: readonly ProjectPath[]): void {
  localStorage.setItem(hiddenProjectsKey(claudeJsonPath), JSON.stringify(paths));
}
