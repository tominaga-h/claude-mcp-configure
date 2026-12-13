import { join } from "@tauri-apps/api/path";
import { exists, mkdir, readDir, readFile, remove, writeFile } from "@tauri-apps/plugin-fs";
import { backupFileName, backupsToPrune } from "@/core/backup";
import { appDataPath } from "@/io/paths";

/**
 * 保存の前に、書き換える前のファイルを `appDataPath()/backups/` に写し、そのファイルの
 * バックアップを新しい 20 個だけ残す（S-20）。元のファイルが無ければ何もせず null を返す。
 */
export async function backupBeforeSave(sourcePath: string): Promise<string | null> {
  if (!(await exists(sourcePath))) return null;
  const dir = await join(await appDataPath(), "backups");
  await mkdir(dir, { recursive: true });
  const backupPath = await join(dir, backupFileName(sourcePath, new Date()));
  // copyFile は写し元と写し先に同じ許可を使うので、使うと .claude.json への上書きまで許してしまう。
  // 中身にトークンが入りうるので、元が 0644 でも他人に読ませない
  await writeFile(backupPath, await readFile(sourcePath), { mode: 0o600 });

  const names = (await readDir(dir)).map((entry) => entry.name);
  const stale = backupsToPrune(names, sourcePath);
  await Promise.all(stale.map(async (name) => remove(await join(dir, name))));
  return backupPath;
}
