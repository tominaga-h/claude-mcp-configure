import { invoke } from "@tauri-apps/api/core";

/**
 * `~/.claude.json` の絶対パス。環境変数 MCP_CONFIGURE_CLAUDE_JSON があればそのファイルになる。
 * Rust 側が起動時に決め、atomic_write もこのパスにだけ書き込みを許す。
 */
export function claudeJsonPath(): Promise<string> {
  return invoke<string>("claude_json_path");
}

/**
 * 退避先（disabled.json）・登録したプロジェクト・バックアップを置くフォルダー。
 * MCP_CONFIGURE_CLAUDE_JSON で差し替えている間は、本物と混ざらないよう別のフォルダーになる。
 */
export function appDataPath(): Promise<string> {
  return invoke<string>("app_data_path");
}
