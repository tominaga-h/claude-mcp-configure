import type { ClaudeJsonModel, ProjectPath, ServerLocation, ServerMap, ServerName } from "./model";

/** ファイルのトップからのキーの並び。どのファイルかは ServerLocation の scope で決まる。 */
export type JsonPath = readonly string[];

export function serverPath(location: ServerLocation, name: ServerName): JsonPath {
  switch (location.scope) {
    case "user":
    case "project":
      return ["mcpServers", name];
    case "local":
      return ["projects", location.project, "mcpServers", name];
  }
}

export function disabledMcpjsonPath(project: ProjectPath): JsonPath {
  return ["projects", project, "disabledMcpjsonServers"];
}

/** ServerLocation を 1 つの文字列にしたもの。下書きや入力エラーを場所ごとに持つ Map のキーにする。 */
export type LocationKey = string & { readonly __brand: "LocationKey" };

export function locationKey(location: ServerLocation): LocationKey {
  return (location.scope === "user" ? "user" : `${location.scope}:${location.project}`) as LocationKey;
}

export function locationOf(key: LocationKey): ServerLocation {
  if (key === "user") return { scope: "user" };
  const colon = key.indexOf(":");
  return { scope: key.slice(0, colon) as "local" | "project", project: key.slice(colon + 1) as ProjectPath };
}

export const USER: LocationKey = locationKey({ scope: "user" });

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
export function claudeJsonServers(
  model: ClaudeJsonModel,
  location: Exclude<ServerLocation, { scope: "project" }>,
): ServerMap {
  return location.scope === "user" ? model.user : (model.projects.get(location.project)?.servers ?? EMPTY);
}

const EMPTY: ServerMap = new Map();
