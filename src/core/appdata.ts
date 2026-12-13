import { locationOf, refKey, stashKey, type LocationKey } from "./location";
import type { StashableLocation, ParsedServer, ProjectPath, ServerMap, ServerName } from "./model";
import { parseServer } from "./parse";
import { serverToJson } from "./serialize";

/**
 * `appDataPath()/projects.json` のテキストから、手動登録したパスを読む（F-61）。
 * ファイルが無い（null）、JSON として読めない、形が違うときは、読めた分だけを返す。
 * 空の文字列と文字列でないものは捨て、重複は最初の 1 つだけ残す。
 */
export function parseRegisteredProjects(text: string | null): ProjectPath[] {
  if (text === null) return [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const list = isObject(value) ? value.projects : undefined;
  if (!Array.isArray(list)) return [];
  const paths = list.filter((path): path is ProjectPath => typeof path === "string" && path !== "");
  return [...new Set(paths)];
}

export function serializeRegisteredProjects(paths: readonly ProjectPath[]): string {
  return `${JSON.stringify({ projects: paths }, null, 2)}\n`;
}

/** 無効にした user / local / desktop のサーバー 1 件（F-40）。`disabled.json` の servers の 1 要素。 */
export type StashEntry = {
  location: StashableLocation;
  name: ServerName;
  server: ParsedServer;
  /** 無効にしたとき、元の場所ですぐ前にあったサーバーの名前（先頭なら null）。有効に戻すとこの後ろに入れる。 */
  after?: ServerName | null;
};

/**
 * `appDataPath()/disabled.json` のテキストから、退避したサーバーを読む。ファイルが無い（null）、JSON として
 * 読めない、形が違うときは、読めた分だけを返す。場所・名前・設定のどれかが読めない要素は捨て、
 * 同じ場所と名前の重複は最初の 1 つだけ残す。設定の形が正しくないものは invalid として残す。
 */
export function parseStash(text: string | null): StashEntry[] {
  if (text === null) return [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const list = isObject(value) ? value.servers : undefined;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  return list.flatMap((item): StashEntry[] => {
    const entry = stashEntry(item);
    if (entry === null) return [];
    const key = refKey({ location: stashKey(entry.location), name: entry.name });
    if (seen.has(key)) return [];
    seen.add(key);
    return [entry];
  });
}

function stashEntry(item: unknown): StashEntry | null {
  if (!isObject(item) || !Object.hasOwn(item, "config")) return null;
  const location = stashLocation(item.location);
  const { name, after } = item;
  if (location === null || typeof name !== "string" || name === "") return null;
  const entry: StashEntry = { location, name: name as ServerName, server: parseServer(item.config) };
  if (after === null || (typeof after === "string" && after !== "")) entry.after = after as ServerName | null;
  return entry;
}

function stashLocation(value: unknown): StashableLocation | null {
  if (!isObject(value)) return null;
  if (value.scope === "user") return { scope: "user" };
  if (value.scope === "desktop") return { scope: "desktop" };
  if (value.scope === "local" && typeof value.project === "string" && value.project !== "") {
    return { scope: "local", project: value.project as ProjectPath };
  }
  return null;
}

/** 2 スペースで整形し、末尾に改行を入れる。読み取れなかった設定は、読んだときの値のまま書く。 */
export function serializeStash(entries: readonly StashEntry[]): string {
  const servers = entries.map(({ location, name, server, after }) => ({
    location,
    name,
    ...(after !== undefined && { after }),
    config: server.status === "ok" ? serverToJson(server.config, server.unknownKeys) : server.raw,
  }));
  return `${JSON.stringify({ servers }, null, 2)}\n`;
}

/** 読み込んだ `disabled.json`。unreadable は読み取りに失敗したことで、上書きすると壊しうるので退避させない。 */
export type StashFile =
  | { status: "loaded"; path: string; text: string | null; stash: Stash }
  | { status: "unreadable"; message: string };

/** 読んだテキスト（無ければ null）を `disabled.json` の状態にする。 */
export function toStashFile(path: string, text: string | null): StashFile {
  return { status: "loaded", path, text, stash: groupStash(parseStash(text)) };
}

/** 退避したサーバーを、退避先のキー（stashKey）ごとの ServerMap と、有効に戻す位置（refKey ごと）に分ける。 */
export type Stash = {
  servers: ReadonlyMap<LocationKey, ServerMap>;
  after: ReadonlyMap<string, ServerName | null>;
};

export function groupStash(entries: readonly StashEntry[]): Stash {
  const servers = new Map<LocationKey, Map<ServerName, ParsedServer>>();
  const after = new Map<string, ServerName | null>();
  for (const entry of entries) {
    const key = stashKey(entry.location);
    servers.set(key, (servers.get(key) ?? new Map()).set(entry.name, entry.server));
    if (entry.after !== undefined) after.set(refKey({ location: key, name: entry.name }), entry.after);
  }
  return { servers, after };
}

/**
 * 退避先のキーごとのサーバーを、`disabled.json` に書く並びにする。グローバル、続いてプロジェクトのパスの順。
 * afterOf は有効に戻す位置で、undefined なら書かない（有効に戻すと末尾に入る）。
 */
export function stashEntries(
  servers: Iterable<readonly [LocationKey, ServerMap]>,
  afterOf: (key: LocationKey, name: ServerName) => ServerName | null | undefined,
): StashEntry[] {
  const order = (key: LocationKey) => {
    const location = locationOf(key);
    // グローバル、Claude Desktop、プロジェクトのパスの順（"/" で始まるパスより前に来る）
    return location.scope === "user" ? "" : location.scope === "desktop" ? " " : location.project;
  };
  return [...servers]
    .sort(([a], [b]) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0))
    .flatMap(([key, map]) =>
      [...map].map(([name, server]): StashEntry => {
        const entry: StashEntry = { location: locationOf(key) as StashableLocation, name, server };
        const after = afterOf(key, name);
        if (after !== undefined) entry.after = after;
        return entry;
      }),
    );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
