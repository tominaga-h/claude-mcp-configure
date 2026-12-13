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

/**
 * Claude Desktop の設定ファイル（claude_desktop_config.json）の絶対パス。macOS では
 * `~/Library/Application Support/Claude/` にある。MCP_CONFIGURE_CLAUDE_JSON で差し替えている間は、
 * 本物を書き換えないよう、差し替えたファイルと同じフォルダーのものになる（MCP_CONFIGURE_DESKTOP_CONFIG で指定もできる）。
 */
export function desktopConfigPath(): Promise<string> {
  return invoke<string>("desktop_config_path");
}
