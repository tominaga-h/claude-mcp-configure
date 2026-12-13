import { open } from "@tauri-apps/plugin-dialog";

/** macOS のフォルダー選択を開く。選ばずに閉じたら null。 */
export async function pickDirectory(defaultPath: string): Promise<string | null> {
  const picked = await open({ directory: true, multiple: false, defaultPath, title: "登録するフォルダーを選ぶ" });
  return typeof picked === "string" ? picked : null;
}
