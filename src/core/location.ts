import type {
  ClaudeJsonLocation,
  ClaudeJsonModel,
  ProjectPath,
  ServerLocation,
  ServerMap,
  ServerName,
  StashableLocation,
} from "./model";

/** ファイルのトップからのキーの並び。どのファイルかは ServerLocation の scope で決まる。 */
export type JsonPath = readonly string[];

export function serverPath(location: ServerLocation, name: ServerName): JsonPath {
  switch (location.scope) {
    case "user":
    case "project":
    case "desktop":
      return ["mcpServers", name];
    case "local":
      return ["projects", location.project, "mcpServers", name];
  }
}

export function disabledMcpjsonPath(project: ProjectPath): JsonPath {
  return ["projects", project, "disabledMcpjsonServers"];
}

/**
 * サーバーを置いておく場所を 1 つの文字列にしたもの。下書きや入力エラーを場所ごとに持つ Map のキーにする。
 * 設定ファイルの場所のほかに、無効にした user / local のサーバーの退避先（F-40）がある。
 */
export type LocationKey = string & { readonly __brand: "LocationKey" };

const STASH = "disabled:";

export function locationKey(location: ServerLocation): LocationKey {
  return (
    location.scope === "user" || location.scope === "desktop" ? location.scope : `${location.scope}:${location.project}`
  ) as LocationKey;
}

/** location のサーバーを無効にしたときの退避先のキー。 */
export function stashKey(location: StashableLocation): LocationKey {
  return `${STASH}${locationKey(location)}` as LocationKey;
}

/** 退避先（無効にしたサーバー）のキーか。 */
export function isStashKey(key: LocationKey): boolean {
  return key.startsWith(STASH);
}

/** サーバーが属する場所。退避先のキーなら、有効に戻したときに入る場所。 */
export function locationOf(key: LocationKey): ServerLocation {
  const live = isStashKey(key) ? key.slice(STASH.length) : key;
  if (live === "user") return { scope: "user" };
  if (live === "desktop") return { scope: "desktop" };
  const colon = live.indexOf(":");
  return { scope: live.slice(0, colon) as "local" | "project", project: live.slice(colon + 1) as ProjectPath };
}

/** 退避先のキーなら、有効に戻したときに入る場所のキー。そうでなければそのまま。 */
export function liveKey(key: LocationKey): LocationKey {
  return isStashKey(key) ? locationKey(locationOf(key)) : key;
}

export const USER: LocationKey = locationKey({ scope: "user" });
export const DESKTOP: LocationKey = locationKey({ scope: "desktop" });

/** どの場所の、どの名前のサーバーか。名前は場所の中でだけ一意。 */
export type ServerRef = { location: LocationKey; name: ServerName };

export function sameRef(a: ServerRef | null, b: ServerRef | null): boolean {
  return a !== null && b !== null && a.location === b.location && a.name === b.name;
}

/** ServerRef を Set や Map のキーにする文字列。 */
export function refKey({ location, name }: ServerRef): string {
  return JSON.stringify([location, name]);
}

/** `~/.claude.json` の user か local のサーバー。projects にそのパスが無ければ空。 */
export function claudeJsonServers(model: ClaudeJsonModel, location: ClaudeJsonLocation): ServerMap {
  return location.scope === "user" ? model.user : (model.projects.get(location.project)?.servers ?? EMPTY);
}

const EMPTY: ServerMap = new Map();
