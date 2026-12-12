import { serverPath } from "./location";
import type { ParsedServer, ServerLocation, ServerMap, ServerName } from "./model";
import type { JsonEdit } from "./patch";
import { serverToJson } from "./serialize";

/**
 * 読み込んだ状態（base）から下書き（working）への差分を、サーバー 1 件ごとの編集にする。
 * working に無いものは消し、新しいものと書く値が変わったものは書く。名前の変更は「消して書く」になる。
 * 新しいものは working ですぐ前にあるサーバーの後ろに足すので、名前を変えても、無効にしたサーバーを
 * 有効に戻しても、元の位置に入る。読み取れなかったエントリは編集できないので、working にあるかぎり書き換えない。
 */
export function diffServers(location: ServerLocation, base: ServerMap, working: ServerMap): JsonEdit[] {
  const removals: JsonEdit[] = [...base.keys()]
    .filter((name) => !working.has(name))
    .map((name) => ({ path: serverPath(location, name), value: undefined }));
  const settings: JsonEdit[] = [];
  // 先頭の新しいサーバーは、後ろに読み込んだときからあるサーバーが続くときだけ先頭に足し、そうでなければ末尾に足す
  const first = [...working.keys()].some((name) => base.has(name)) ? null : undefined;
  let previous: ServerName | null | undefined = first;
  for (const [name, server] of working) {
    const after = previous;
    previous = name;
    if (server.status === "invalid") continue;
    const value = serverToJson(server.config, server.unknownKeys);
    if (sameEntry(base.get(name), value)) continue;
    const path = serverPath(location, name);
    settings.push(base.has(name) ? { path, value } : { path, value, after });
  }
  return [...removals, ...settings];
}

/** 書き込む値が変わる（新しいものも含む）サーバーの名前。 */
export function changedServers(edits: readonly JsonEdit[]): Set<ServerName> {
  return new Set(
    edits.filter(({ value }) => value !== undefined).map(({ path }) => path.at(-1) as ServerName),
  );
}

/** キーの順まで含めて、ファイルに書かれる値が同じか。 */
function sameEntry(before: ParsedServer | undefined, value: Record<string, unknown>): boolean {
  if (before?.status !== "ok") return false;
  return JSON.stringify(serverToJson(before.config, before.unknownKeys)) === JSON.stringify(value);
}
