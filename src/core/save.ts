import { findConflicts } from "./conflict";
import { diffServers } from "./diff";
import type { JsonPath } from "./location";
import type { ClaudeJsonModel, ServerLocation, ServerMap, ServerName } from "./model";
import { parseClaudeJson } from "./parse";
import { applyJsonEdits } from "./patch";
import { parseErrorMessage } from "./view";

const USER: ServerLocation = { scope: "user" };

export type SavePlan =
  | { status: "write"; text: string }
  /** 外部でも変わっていた、自分が編集したサーバー（S-5）。 */
  | { status: "conflict"; names: ServerName[] };

/**
 * グローバルの下書きを保存するときに書くテキストを作る（S-1, S-2, S-5）。
 * baseText は最後に読み込んだテキスト、latestText は保存の直前に読み直したテキスト。
 * 下書きとの差分を latestText に当てるので、外部の変更は残る。自分が編集したサーバーが
 * 外部でも変わっていれば、overwrite でないかぎり書かずに競合を返す。
 */
export function planSave(
  baseText: string,
  latestText: string,
  working: ServerMap,
  { overwrite = false }: { overwrite?: boolean } = {},
): SavePlan {
  const edits = diffServers(USER, readModel(baseText, "読み込んだ").user, working);
  readModel(latestText, "保存の直前に読み直した");
  const conflicts = overwrite ? [] : findConflicts(baseText, latestText, edits.map(({ path }) => path));
  if (conflicts.length > 0) return { status: "conflict", names: conflicts.map(nameOf) };
  const text = applyJsonEdits(latestText, edits);
  readModel(text, "書き込もうとした");
  return { status: "write", text };
}

/**
 * 競合のダイアログの「外部の変更を取り込む」。names のサーバーの下書きを捨て、残りの下書きを
 * latestText に当て直した下書きを返す。latestText を新しい比べ元にする。ファイルには書かない。
 */
export function takeExternalChanges(
  baseText: string,
  latestText: string,
  working: ServerMap,
  names: readonly ServerName[],
): ServerMap {
  const dropped = new Set(names);
  const edits = diffServers(USER, readModel(baseText, "読み込んだ").user, working).filter(
    ({ path }) => !dropped.has(nameOf(path)),
  );
  return readModel(applyJsonEdits(latestText, edits), "取り込もうとした").user;
}

function nameOf(path: JsonPath): ServerName {
  return path.at(-1) as ServerName;
}

/** 壊れたテキストに差分を当てて書き込まないよう、読み書きするテキストはすべて読めることを確かめる。 */
function readModel(text: string, which: string): ClaudeJsonModel {
  const parsed = parseClaudeJson(text);
  if (!parsed.ok) throw new Error(`${which} ~/.claude.json を読めません。${parseErrorMessage(parsed.error)}`);
  return parsed.value;
}
