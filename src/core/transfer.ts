import type { ParsedServer, ServerMap, ServerName } from "./model";
import { uniqueName } from "./paste";

/** name のすぐ前にあるサーバーの名前。先頭なら null、servers に無ければ undefined。 */
export function predecessor(servers: ServerMap, name: ServerName): ServerName | null | undefined {
  let previous: ServerName | null = null;
  for (const key of servers.keys()) {
    if (key === name) return previous;
    previous = key;
  }
  return undefined;
}

/**
 * servers に name で server を入れた新しい Map。同じ名前があれば、その位置で置き換える。無ければ after の
 * すぐ後ろ（null なら先頭）に入れ、after が undefined か servers に無ければ末尾に入れる。
 * Map の順はファイルに書く順になる（diffServers）。
 */
export function putServer(
  servers: ServerMap,
  name: ServerName,
  server: ParsedServer,
  after?: ServerName | null,
): ServerMap {
  if (servers.has(name) || after === undefined || (after !== null && !servers.has(after))) {
    return new Map(servers).set(name, server);
  }
  const entries = [...servers];
  const index = after === null ? 0 : entries.findIndex(([key]) => key === after) + 1;
  entries.splice(index, 0, [name, server]);
  return new Map(entries);
}

/** servers から name を除いた新しい Map。 */
export function withoutServer(servers: ServerMap, name: ServerName): ServerMap {
  const next = new Map(servers);
  next.delete(name);
  return next;
}

/** 複製したサーバーの名前。`<name>-copy`、それがあれば `<name>-copy-2`、`<name>-copy-3` …。 */
export function copyName(name: ServerName, taken: ReadonlySet<string>): ServerName {
  const base = `${name}-copy`;
  return (taken.has(base) ? uniqueName(base, taken) : base) as ServerName;
}
