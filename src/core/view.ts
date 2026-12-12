import type {
  ParsedServer,
  ParseError,
  RemoteConfig,
  ServerConfig,
  ServerLocation,
  ServerMap,
  ServerName,
} from "./model";
import { serverToJson } from "./serialize";

/** env / headers の値の代わりに出す文字列。値の長さを漏らさないよう、長さは固定にする（F-70）。 */
export const MASK = "••••••••";

const SECRET_KEYS: ReadonlySet<string> = new Set(["env", "headers"]);

export type ServerKind = "stdio" | "http" | "sse";

export function serverKind(config: ServerConfig): ServerKind {
  return config.type ?? "stdio";
}

export function isRemote(config: ServerConfig): config is RemoteConfig {
  return config.type === "http" || config.type === "sse";
}

/** 名前・command・URL の部分一致（大文字と小文字は区別しない）。読み取れないエントリは名前だけで比べる。 */
export function filterServers(servers: ServerMap, query: string): [ServerName, ParsedServer][] {
  return [...servers].filter(([name, server]) => matchesQuery(name, server, query));
}

export function matchesQuery(name: ServerName, server: ParsedServer, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return needle === "" || searchableTexts(name, server).some((text) => text.toLowerCase().includes(needle));
}

function searchableTexts(name: ServerName, server: ParsedServer): string[] {
  if (server.status === "invalid") return [name];
  const { config } = server;
  return [name, isRemote(config) ? config.url : config.command];
}

/** スコープのバッジ（§4.2, §4.3）。 */
export function scopeLabel(location: ServerLocation): string {
  switch (location.scope) {
    case "user":
      return "グローバル";
    case "local":
      return "local";
    case "project":
      return ".mcp.json";
  }
}

export function serverSummary(server: ParsedServer): string {
  if (server.status === "invalid") return "設定を読み取れません";
  const { config } = server;
  if (isRemote(config)) return config.url;
  return [config.command, ...(config.args ?? [])].join(" ");
}

/** ファイルに書かれる形の `"名前": {…}` を 2 スペースで整形し、行に分ける。 */
export function previewLines(
  name: ServerName,
  server: ParsedServer,
  { mask }: { mask: boolean },
): string[] {
  const entry = server.status === "ok" ? serverToJson(server.config, server.unknownKeys) : server.raw;
  const value = mask ? maskSecrets(entry) : entry;
  return `${JSON.stringify(name)}: ${JSON.stringify(value, null, 2)}`.split("\n");
}

function maskSecrets(entry: unknown): unknown {
  if (!isObject(entry)) return entry;
  return Object.fromEntries(
    Object.entries(entry).map(([key, value]) => [
      key,
      SECRET_KEYS.has(key) && isObject(value) ? maskValues(value) : value,
    ]),
  );
}

function maskValues(record: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.keys(record).map((key) => [key, MASK]));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseErrorMessage(error: ParseError): string {
  switch (error.kind) {
    case "invalid-json":
      return `JSON として読めません（invalid-json）: ${error.message}`;
    case "not-an-object":
      return "トップレベルがオブジェクトではありません（not-an-object）";
    case "invalid-field":
      return `${error.path} の形が正しくありません（invalid-field）: ${error.message}`;
  }
}
