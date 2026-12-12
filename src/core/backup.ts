/** UTC の YYYYMMDDTHHMMSSmmmZ。桁数が決まっているので、文字列の順が日時の順になる。 */
const STAMP = /^\d{8}T\d{9}Z$/;

/** macOS のファイル名は 255 バイトまで。そこから「.日時」の 20 バイトを引いた残り。 */
const MAX_KEY_LENGTH = 255 - 20;

/**
 * `backups/` に置くバックアップの名前（S-20）。元のパスを丸ごと符号化して頭に付けるので、
 * 別のプロジェクトの `.mcp.json` どうしでも名前が混ざらない。
 */
export function backupFileName(sourcePath: string, at: Date): string {
  const stamp = at.toISOString().replace(/[-:.]/g, "");
  return `${sourceKey(sourcePath)}.${stamp}`;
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
  const prefix = `${sourceKey(sourcePath)}.`;
  const mine = existingNames
    .filter((name) => name.startsWith(prefix) && STAMP.test(name.slice(prefix.length)))
    .sort();
  return mine.slice(0, Math.max(0, mine.length - keep));
}

/**
 * パスを encodeURIComponent したもの。日本語のディレクトリ名は 1 文字 9 バイトになり、
 * 長いパスはファイル名に収まらないので、パス全体のハッシュと末尾だけにする。
 */
function sourceKey(sourcePath: string): string {
  const encoded = encodeURIComponent(sourcePath);
  if (encoded.length <= MAX_KEY_LENGTH) return encoded;
  const hash = fnv1a(sourcePath).toString(16).padStart(8, "0");
  return `${hash}~${encoded.slice(encoded.length - (MAX_KEY_LENGTH - hash.length - 1))}`;
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash;
}
