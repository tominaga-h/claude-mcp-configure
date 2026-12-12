import type { ProjectPath, ServerLocation, ServerName } from "./model";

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
