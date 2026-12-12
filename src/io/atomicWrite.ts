import { invoke } from "@tauri-apps/api/core";

/**
 * 同じディレクトリの一時ファイルに書いて rename で置き換える（S-4）。元のファイルの権限を引き継ぐ。
 * 書けるのは claudeJsonPath() のパスと、絶対パスの `.mcp.json` だけ。
 */
export function atomicWrite(path: string, contents: string): Promise<void> {
  return invoke("atomic_write", { path, contents });
}
