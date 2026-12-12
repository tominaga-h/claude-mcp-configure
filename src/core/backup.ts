/** UTC の YYYYMMDDTHHMMSSmmmZ。桁数が決まっているので、文字列の順が日時の順になる。 */
const STAMP = /^\d{8}T\d{9}Z$/;

/**
 * `backups/` に置くバックアップの名前（S-20）。元のパスを丸ごと符号化して頭に付けるので、
 * 別のプロジェクトの `.mcp.json` どうしでも名前が混ざらない。
 */
export function backupFileName(sourcePath: string, at: Date): string {
  const stamp = at.toISOString().replace(/[-:.]/g, "");
  return `${encodeURIComponent(sourcePath)}.${stamp}`;
}

/**
 * `backups/` にある名前のうち、sourcePath のバックアップで新しいほうから keep 個を超えた分を、
 * 古い順に返す。ほかのファイルのバックアップや、日時の形をしていない名前は返さない。
 */
export function backupsToPrune(
  existingNames: readonly string[],
  sourcePath: string,
  keep = 20,
): string[] {
  const prefix = `${encodeURIComponent(sourcePath)}.`;
  const mine = existingNames
    .filter((name) => name.startsWith(prefix) && STAMP.test(name.slice(prefix.length)))
    .sort();
  return mine.slice(0, Math.max(0, mine.length - keep));
}
