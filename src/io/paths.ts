import { homeDir, join } from "@tauri-apps/api/path";

/**
 * `~/.claude.json` の絶対パス。
 * 開発用の差し替え（MCP_CONFIGURE_CLAUDE_JSON）は Task 4 で追加する。
 */
export async function claudeJsonPath(): Promise<string> {
  return join(await homeDir(), ".claude.json");
}
