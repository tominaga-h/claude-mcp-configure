import { findNodeAtLocation, getNodeValue, parseTree, type Node } from "jsonc-parser";
import { findConflicts } from "./conflict";
import {
  claudeJsonServers,
  disabledMcpjsonPath,
  isStashKey,
  locationKey,
  locationOf,
  refKey,
  type JsonPath,
  type LocationKey,
  type ServerRef,
} from "./location";
import type { ProjectPath, ServerLocation, ServerMap, ServerName } from "./model";
import { parseClaudeJson, parseMcpJson } from "./parse";
import { applyJsonEdits, type JsonEdit } from "./patch";
import { mcpJsonPath, sameDirectory } from "./projects";
import { parseErrorMessage } from "./view";

/** Claude Desktop の設定ファイルの名前。 */
export const DESKTOP_CONFIG_LABEL = "claude_desktop_config.json";

/** 無い `.mcp.json` に書くときの元のテキスト。サーバーを足すと `{"mcpServers": {…}}` と末尾の改行になる（S-11）。 */
export const EMPTY_MCP_JSON = "{}\n";

/**
 * 設定ファイル。user と local は `~/.claude.json`、project はそのプロジェクトの `.mcp.json`、
 * desktop は Claude Desktop の `claude_desktop_config.json`。
 */
export type ConfigFile = { kind: "claude-json" } | { kind: "mcp-json"; project: ProjectPath } | { kind: "desktop-json" };

/** 保存で書くファイル。設定ファイルと、無効にした user / local のサーバーの退避先（`disabled.json`、F-40）。 */
export type SaveFile = ConfigFile | { kind: "stash" };

export function fileOf(location: ServerLocation): ConfigFile {
  switch (location.scope) {
    case "project":
      return { kind: "mcp-json", project: location.project };
    case "desktop":
      return { kind: "desktop-json" };
    default:
      return { kind: "claude-json" };
  }
}

/** 場所のキーのサーバーを書くファイル。 */
export function fileOfKey(key: LocationKey): SaveFile {
  return isStashKey(key) ? { kind: "stash" } : fileOf(locationOf(key));
}

export function sameFile(a: SaveFile, b: SaveFile): boolean {
  // kind が同じなら同じファイル。`.mcp.json` だけはプロジェクトごとに分かれる
  return a.kind === "mcp-json" ? b.kind === "mcp-json" && a.project === b.project : a.kind === b.kind;
}

/** 場所 1 つに当てる編集（diffServers の結果）。 */
export type LocationEdits = { location: ServerLocation; edits: readonly JsonEdit[] };

/**
 * `.mcp.json` のサーバーを無効にする（disabled）か、有効に戻すか（F-41）。書くのは `.mcp.json` ではなく、
 * `~/.claude.json` の `projects[パス].disabledMcpjsonServers`。
 */
export type McpjsonToggle = { project: ProjectPath; name: ServerName; disabled: boolean };

/** ファイル 1 つに当てる編集。toggles は `~/.claude.json` にだけある。 */
export type FileEdits = { file: ConfigFile; changes: readonly LocationEdits[]; toggles?: readonly McpjsonToggle[] };

/**
 * 編集をファイルごとにまとめる。user と local の編集と toggles は 1 つの `~/.claude.json` にまとめ、
 * `.mcp.json` はプロジェクトごとに分ける。`~/.claude.json` を先に、`.mcp.json` はパスの順に並べる。
 */
export function groupByFile(changes: readonly LocationEdits[], toggles: readonly McpjsonToggle[] = []): FileEdits[] {
  const groups: FileEdits[] = [];
  const groupOf = (file: ConfigFile) => {
    let group = groups.find((other) => sameFile(other.file, file));
    if (!group) groups.push((group = { file, changes: [] }));
    return group;
  };
  for (const change of changes) {
    const group = groupOf(fileOf(change.location));
    group.changes = [...group.changes, change];
  }
  if (toggles.length > 0) groupOf({ kind: "claude-json" }).toggles = toggles;
  return groups.sort((a, b) => order(a.file).localeCompare(order(b.file)));
}

export type SavePlan =
  | { status: "write"; text: string }
  /** 外部でも変わっていた、自分が編集したサーバー（S-5）。 */
  | { status: "conflict"; servers: ServerRef[] };

/**
 * ファイル 1 つに書くテキストを作る（S-1, S-2, S-5, S-10, S-11）。baseText は最後に読み込んだテキスト、
 * latestText は保存の直前に読み直したテキストで、`.mcp.json` が無ければどちらも null になる。
 * 編集を latestText に当てるので、外部の変更は残る。自分が編集したサーバーが外部でも変わっていれば、
 * overwrite でないかぎり書かずに競合を返す。toggles は latestText のリストに当てるので競合しない
 * （mergeToggles）。`projects[パス]` がオブジェクトでないときなど、編集を当てられなければ例外を投げる。
 */
export function planSave(
  { file, changes, toggles = [] }: FileEdits,
  baseText: string | null,
  latestText: string | null,
  { overwrite = false }: { overwrite?: boolean } = {},
): SavePlan {
  const base = baseText ?? EMPTY_MCP_JSON;
  const latest = latestText ?? EMPTY_MCP_JSON;
  readServers(file, base, "読み込んだ");
  readServers(file, latest, "保存の直前に読み直した");
  const conflicts = overwrite
    ? []
    : changes.flatMap(({ location, edits }) =>
        findConflicts(base, latest, edits.map(({ path }) => path)).map((path) => refAt(location, path)),
      );
  if (conflicts.length > 0) return { status: "conflict", servers: conflicts };
  const text = applyJsonEdits(latest, [...changes.flatMap(({ edits }) => edits), ...mergeToggles(latest, toggles)]);
  readServers(file, text, "書き込もうとした");
  return { status: "write", text };
}

/**
 * 競合のダイアログの「外部の変更を取り込む」。conflicts のサーバーへの編集を捨て、残りの編集を
 * latestText に当て直した下書きを、場所ごとに返す。編集が残らない場所は入れない。ファイルには書かない。
 */
export function takeExternalChanges(
  { file, changes }: FileEdits,
  latestText: string | null,
  conflicts: readonly ServerRef[],
): ReadonlyMap<LocationKey, ServerMap> {
  const dropped = new Set(conflicts.map(refKey));
  const kept = changes
    .map(({ location, edits }) => ({
      location,
      edits: edits.filter(({ path }) => !dropped.has(refKey(refAt(location, path)))),
    }))
    .filter(({ edits }) => edits.length > 0);
  const text = applyJsonEdits(latestText ?? EMPTY_MCP_JSON, kept.flatMap(({ edits }) => edits));
  const serversAt = readServers(file, text, "取り込もうとした");
  return new Map(kept.map(({ location }) => [locationKey(location), serversAt(location)]));
}

/**
 * toggles を text の disabledMcpjsonServers に当てる編集。無効にする名前はリストの末尾に足し、有効に戻す名前は、
 * 同じディレクトリ（NFD と NFC の違いを無視）のすべてのキーのリストから取り除く。外部でリストが変わっていても、
 * 切り替えた名前のほかはそのまま残す。リストやプロジェクトのエントリが無ければ作る。
 */
function mergeToggles(text: string, toggles: readonly McpjsonToggle[]): JsonEdit[] {
  if (toggles.length === 0) return [];
  const projects = findNodeAtLocation(parseTree(text)!, ["projects"]);
  const keys = (projects?.children ?? []).map((property) => property.children![0].value as ProjectPath);
  const lists = new Map<ProjectPath, unknown[]>();
  const listOf = (key: ProjectPath) => lists.get(key) ?? disabledList(projects, key);
  for (const { project, name, disabled } of toggles) {
    const same = keys.filter((key) => sameDirectory(key, project));
    if (!disabled) {
      for (const key of same) {
        if (listOf(key).includes(name)) lists.set(key, listOf(key).filter((item) => item !== name));
      }
    } else if (!same.some((key) => listOf(key).includes(name))) {
      const key = same.includes(project) ? project : (same[0] ?? project);
      lists.set(key, [...listOf(key), name]);
    }
  }
  return [...lists].map(([key, list]) => ({ path: disabledMcpjsonPath(key), value: list }));
}

function disabledList(projects: Node | undefined, key: ProjectPath): unknown[] {
  const node = projects && findNodeAtLocation(projects, [key, "disabledMcpjsonServers"]);
  const value: unknown = node && getNodeValue(node);
  return Array.isArray(value) ? value : [];
}

function refAt(location: ServerLocation, path: JsonPath): ServerRef {
  return { location: locationKey(location), name: path.at(-1) as ServerName };
}

/**
 * 壊れたテキストに編集を当てて書き込まないよう、読み書きするテキストはすべて読めることを確かめる。
 * 読めれば、場所ごとのサーバーを取り出す関数を返す。
 */
function readServers(file: ConfigFile, text: string, which: string): (location: ServerLocation) => ServerMap {
  if (file.kind !== "claude-json") {
    // claude_desktop_config.json も `.mcp.json` と同じく、トップレベルの mcpServers にサーバーを持つ
    const parsed = parseMcpJson(text);
    const name = file.kind === "mcp-json" ? mcpJsonPath(file.project) : DESKTOP_CONFIG_LABEL;
    if (!parsed.ok) throw unreadable(which, name, parsed.error);
    return () => parsed.value.servers;
  }
  const parsed = parseClaudeJson(text);
  if (!parsed.ok) throw unreadable(which, "~/.claude.json", parsed.error);
  return (location) =>
    location.scope === "user" || location.scope === "local" ? claudeJsonServers(parsed.value, location) : new Map();
}

function unreadable(which: string, fileName: string, error: Parameters<typeof parseErrorMessage>[0]): Error {
  return new Error(`${which} ${fileName} を読めません。${parseErrorMessage(error)}`);
}

function order(file: ConfigFile): string {
  // ~/.claude.json、claude_desktop_config.json、`.mcp.json`（"/" で始まるパス）の順
  return file.kind === "claude-json" ? "" : file.kind === "desktop-json" ? " " : file.project;
}
