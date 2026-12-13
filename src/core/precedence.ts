import type { ProjectPath, ServerLocation, ServerMap, ServerName } from "./model";
import { sameDirectory } from "./projects";

/** 場所と、そこで効いているサーバーの名前。 */
export type ActiveServers = { location: ServerLocation; names: ReadonlySet<ServerName> };

/**
 * 上書きの判定に使う、場所ごとの効いているサーバー。user、続いてプロジェクトのパスの順に local と `.mcp.json`。
 * `.mcp.json` の無効にしたサーバー（F-41）は効いていないので入れない。サーバーの無い場所も入れない。
 * serversAt は場所の今のサーバー（下書きがあれば下書き）を、disabledAt はプロジェクトの `.mcp.json` の
 * 無効にしたサーバーの名前を返す。無効にした user / local のサーバーは退避先にあり、serversAt に出てこない。
 */
export function activeServers(
  disabledAt: (project: ProjectPath) => ReadonlySet<ServerName>,
  projects: Iterable<ProjectPath>,
  serversAt: (location: ServerLocation) => ServerMap,
): ActiveServers[] {
  const names = (location: ServerLocation, disabled: ReadonlySet<ServerName> = new Set()) => ({
    location,
    names: new Set([...serversAt(location).keys()].filter((name) => !disabled.has(name))),
  });
  return [
    names({ scope: "user" }),
    ...[...new Set(projects)].sort().flatMap((project) => [
      names({ scope: "local", project }),
      names({ scope: "project", project }, disabledAt(project)),
    ]),
  ].filter((entry) => entry.names.size > 0);
}

/**
 * location の name のサーバーを上書きしている場所（F-30）。優先順位は local ＞ project ＞ user で、
 * プロジェクトのパスは NFD と NFC の違いを無視して比べる。user のサーバーは、同じ名前を持つすべての
 * プロジェクトの local と `.mcp.json` に上書きされる。local を上書きするものは無い。
 */
export function overriddenBy(
  location: ServerLocation,
  name: ServerName,
  active: readonly ActiveServers[],
): ServerLocation[] {
  return active
    .filter((entry) => entry.names.has(name) && overrides(entry.location, location))
    .map((entry) => entry.location);
}

function overrides(by: ServerLocation, target: ServerLocation): boolean {
  switch (target.scope) {
    case "user":
      return by.scope === "local" || by.scope === "project";
    case "project":
      return by.scope === "local" && sameDirectory(by.project, target.project);
    case "local":
      return false;
    // Claude Desktop は Claude Code とは別のアプリなので、上書きの関係が無い
    case "desktop":
      return false;
  }
}
