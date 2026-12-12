import { toFormConfig } from "./form";
import type { OkServer, ServerName } from "./model";
import { parseServer } from "./parse";
import { validateConfig, validateServer } from "./validate";

/** 貼り付けたサーバー 1 件。読み取れないものや入力チェックに通らないものは problems を持ち、追加しない。 */
export type PastedServer =
  | { name: string; status: "ok"; server: OkServer }
  | { name: string; status: "invalid"; problems: string[] };

export type PasteResult =
  | { ok: false; message: string }
  /** needsName なら設定本体だけが貼られていて、servers は名前が空の 1 件。 */
  | { ok: true; servers: PastedServer[]; needsName: boolean };

/**
 * 貼り付けた JSON からサーバーを取り出す（F-11）。受け付けるのは次の 3 つ。
 * `{"名前": {…}}`、`{"mcpServers": {"名前": {…}, …}}`、設定本体だけの `{…}`。
 * 設定本体かどうかは、トップに文字列の command / url / type があるかで決める。
 */
export function parsePastedServers(text: string): PasteResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, message: `JSON として読めません: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (!isObject(value)) return { ok: false, message: "JSON のオブジェクト（{ … }）を貼り付けてください" };
  if (CONFIG_KEYS.some((key) => typeof value[key] === "string")) {
    return { ok: true, servers: [pasted("", value)], needsName: true };
  }
  const named = isObject(value.mcpServers) ? value.mcpServers : value;
  const servers = Object.entries(named).map(([name, raw]) => pasted(name, raw));
  if (servers.length === 0) return { ok: false, message: "サーバーが見つかりません" };
  return { ok: true, servers, needsName: false };
}

const CONFIG_KEYS = ["command", "url", "type"];

function pasted(name: string, raw: unknown): PastedServer {
  const server = parseServer(raw);
  if (server.status === "invalid") return { name, status: "invalid", problems: server.problems };
  const errors = validateConfig(toFormConfig(server.config));
  const keysField = server.config.type === "http" || server.config.type === "sse" ? "headers" : "env";
  const problems = [
    ...(errors.command ? [`command: ${errors.command}`] : []),
    ...(errors.url ? [`url: ${errors.url}`] : []),
    ...Object.values(errors.keys ?? {}).map((message) => `${keysField}: ${message}`),
  ];
  return problems.length > 0 ? { name, status: "invalid", problems } : { name, status: "ok", server };
}

/** 貼り付けたサーバーの扱い。add は name で新しく足し、overwrite は同じ名前のサーバーを置き換える。 */
export type PasteDecision = { action: "add" | "overwrite" | "skip"; name: string };

/** 最初の扱い。追加できないものと、名前がすでにあるもの（選ぶまで）はスキップにする。 */
export function defaultDecision(server: PastedServer, existing: ReadonlySet<string>): PasteDecision {
  const skip = server.status === "invalid" || existing.has(server.name);
  return { action: skip ? "skip" : "add", name: server.name };
}

/** base と重ならない名前。base-2、base-3 … の順に探す。 */
export function uniqueName(base: string, taken: ReadonlySet<string>): string {
  for (let n = 2; ; n++) {
    const name = `${base}-${n}`;
    if (!taken.has(name)) return name;
  }
}

/**
 * 決めた扱いどおりに、追加するサーバーを返す。add の名前は、既存のサーバーとも、
 * 先に並ぶ追加・上書きとも重なってはいけない。名前のエラーは行の位置ごとに返し、あれば何も追加しない。
 */
export function resolvePaste(
  servers: readonly PastedServer[],
  decisions: readonly PasteDecision[],
  existing: ReadonlySet<string>,
): { add: [ServerName, OkServer][]; errors: Record<number, string> } {
  const claimed = new Set<string>();
  const add: [ServerName, OkServer][] = [];
  const errors: Record<number, string> = {};
  servers.forEach((server, index) => {
    const { action, name } = decisions[index];
    if (server.status === "invalid" || action === "skip") return;
    if (action === "overwrite") {
      add.push([server.name as ServerName, server.server]);
      claimed.add(server.name);
      return;
    }
    const error = validateServer(name, toFormConfig(server.server.config), new Set([...existing, ...claimed])).name;
    if (error) errors[index] = error;
    add.push([name as ServerName, server.server]);
    claimed.add(name);
  });
  return Object.keys(errors).length > 0 ? { add: [], errors } : { add, errors };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
