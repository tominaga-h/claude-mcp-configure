import { parseClaudeJson, parseMcpJson } from "./parse";
import type { ConfigFile } from "./save";
import { parseErrorMessage } from "./view";

/**
 * 外部で変わったと知らせが来たファイルをどうするか（F-5）。
 * - ignore: 中身が比べ元と同じ。自分の保存もここに入る（保存は書いたテキストを先に比べ元にするので）
 * - reload: 下書きが無いので、黙って読み直す
 * - notify: 下書きがある、または読み取れない形なので、読み直さずに知らせる。下書きは消さない
 */
export type ExternalAction = { kind: "ignore" } | { kind: "reload" } | { kind: "notify"; problem?: string };

/**
 * base は最後に読み込んだか保存したテキスト（`.mcp.json` が無かったときは null、読み込めていなければ undefined）、
 * latest は読み直したテキスト（`.mcp.json` が消えていれば null）。読み取れない形のテキストは、下書きが無くても
 * 読み込まない。読み込むと今の状態が使えなくなり、外部で直されるのを待つほうがよいため。
 */
export function externalAction(
  file: ConfigFile,
  base: string | null | undefined,
  latest: string | null,
  hasDrafts: boolean,
): ExternalAction {
  if (latest === base) return { kind: "ignore" };
  const problem = parseProblem(file, latest);
  if (problem !== undefined) return { kind: "notify", problem };
  return hasDrafts ? { kind: "notify" } : { kind: "reload" };
}

/**
 * text が読み取れない形なら、その理由。`~/.claude.json` が無いのも読み取れないとする（`.mcp.json` と
 * claude_desktop_config.json は無くてもよい）。
 */
export function parseProblem(file: ConfigFile, text: string | null): string | undefined {
  if (text === null) return file.kind === "claude-json" ? "ファイルがありません" : undefined;
  const parsed = file.kind === "claude-json" ? parseClaudeJson(text) : parseMcpJson(text);
  return parsed.ok ? undefined : parseErrorMessage(parsed.error);
}
