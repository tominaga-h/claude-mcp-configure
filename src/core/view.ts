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
    case "desktop":
      return "デスクトップ";
  }
}

export function serverSummary(server: ParsedServer): string {
  if (server.status === "invalid") return "設定を読み取れません";
  const { config } = server;
  if (isRemote(config)) return config.url;
  return [config.command, ...(config.args ?? [])].join(" ");
}

/**
 * 1 行にまとめる配列・オブジェクトの、字下げとキーを含めた行の幅の上限（prettier の printWidth にならう）。
 * 既定のウィンドウ幅でプレビューの横に収まる長さにしている。
 */
const PREVIEW_WIDTH = 50;

/**
 * ファイルの中での見え方に近づけるため、エントリを `{ "mcpServers": { "名前": {…} } }` に包んで整形し、行に分ける。
 * エントリの中の配列とオブジェクトは、1 行の形が PREVIEW_WIDTH に収まれば 1 行にする。
 */
export function previewLines(
  name: ServerName,
  server: ParsedServer,
  { mask }: { mask: boolean },
): string[] {
  const entry = server.status === "ok" ? serverToJson(server.config, server.unknownKeys) : server.raw;
  const value = mask ? maskSecrets(entry) : entry;
  return formatJson({ mcpServers: { [name]: value } }, "", 0, 0).split("\n");
}

/** ルート・mcpServers・エントリ本体の 3 段は、1 行に収まっても開いて書く。 */
const ALWAYS_EXPANDED_DEPTH = 3;

/** prefix はこの値の前に同じ行へ書かれる文字数。 */
function formatJson(value: unknown, indent: string, depth: number, prefix: number): string {
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  const entries: [string | null, unknown][] = Array.isArray(value)
    ? value.map((item) => [null, item])
    : Object.entries(value);
  if (entries.length === 0) return Array.isArray(value) ? "[]" : "{}";
  if (depth >= ALWAYS_EXPANDED_DEPTH) {
    const inline = inlineJson(value);
    // 後ろに付くかもしれないカンマの 1 文字も数える
    if (prefix + inline.length + 1 <= PREVIEW_WIDTH) return inline;
  }
  const inner = `${indent}  `;
  const body = entries.map(([key, item]) => {
    const lead = `${inner}${key === null ? "" : `${JSON.stringify(key)}: `}`;
    return `${lead}${formatJson(item, inner, depth + 1, lead.length)}`;
  });
  const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
  return `${open}\n${body.join(",\n")}\n${indent}${close}`;
}

function inlineJson(value: unknown): string {
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(inlineJson).join(", ")}]`;
  const entries = Object.entries(value);
  if (entries.length === 0) return "{}";
  return `{ ${entries.map(([key, item]) => `${JSON.stringify(key)}: ${inlineJson(item)}`).join(", ")} }`;
}

/** プレビューの色分けの単位。つなぐと元の行に戻る。 */
export type JsonToken = { kind: "key" | "string" | "literal" | "punctuation"; text: string };

/** 文字列（直後に `:` があればキー）か、数値・true・false・null。それ以外は記号と空白。 */
const JSON_TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/g;

/** previewLines の 1 行を色分けのために分ける。文字列は JSON.stringify で書くので、行をまたぐことはない。 */
export function jsonTokens(line: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  let end = 0;
  const push = (kind: JsonToken["kind"], text: string) => {
    if (text !== "") tokens.push({ kind, text });
  };
  for (const match of line.matchAll(JSON_TOKEN)) {
    push("punctuation", line.slice(end, match.index));
    const [text, string, colon] = match;
    if (string === undefined) push("literal", text);
    else {
      push(colon === undefined ? "string" : "key", string);
      push("punctuation", colon ?? "");
    }
    end = match.index + text.length;
  }
  push("punctuation", line.slice(end));
  return tokens;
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
