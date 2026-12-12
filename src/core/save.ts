import { findConflicts } from "./conflict";
import { claudeJsonServers, locationKey, refKey, type JsonPath, type LocationKey, type ServerRef } from "./location";
import type { ProjectPath, ServerLocation, ServerMap, ServerName } from "./model";
import { parseClaudeJson, parseMcpJson } from "./parse";
import { applyJsonEdits, type JsonEdit } from "./patch";
import { mcpJsonPath } from "./projects";
import { parseErrorMessage } from "./view";

/** 無い `.mcp.json` に書くときの元のテキスト。サーバーを足すと `{"mcpServers": {…}}` と末尾の改行になる（S-11）。 */
export const EMPTY_MCP_JSON = "{}\n";

/** 保存で書くファイル。user と local は `~/.claude.json`、project はそのプロジェクトの `.mcp.json`。 */
export type SaveFile = { kind: "claude-json" } | { kind: "mcp-json"; project: ProjectPath };

export function fileOf(location: ServerLocation): SaveFile {
  return location.scope === "project" ? { kind: "mcp-json", project: location.project } : { kind: "claude-json" };
}

export function sameFile(a: SaveFile, b: SaveFile): boolean {
  return a.kind === "claude-json" ? b.kind === "claude-json" : b.kind === "mcp-json" && a.project === b.project;
}

/** 場所 1 つに当てる編集（diffServers の結果）。 */
export type LocationEdits = { location: ServerLocation; edits: readonly JsonEdit[] };

/** ファイル 1 つに当てる編集。 */
export type FileEdits = { file: SaveFile; changes: readonly LocationEdits[] };

/**
 * 編集をファイルごとにまとめる。user と local の編集は 1 つの `~/.claude.json` にまとめ、
 * `.mcp.json` はプロジェクトごとに分ける。`~/.claude.json` を先に、`.mcp.json` はパスの順に並べる。
 */
export function groupByFile(changes: readonly LocationEdits[]): FileEdits[] {
  const groups: FileEdits[] = [];
  for (const change of changes) {
    const file = fileOf(change.location);
    const group = groups.find((other) => sameFile(other.file, file));
    if (group) group.changes = [...group.changes, change];
    else groups.push({ file, changes: [change] });
  }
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
 * overwrite でないかぎり書かずに競合を返す。`projects[パス]` がオブジェクトでないときなど、
 * 編集を当てられなければ例外を投げる。
 */
export function planSave(
  { file, changes }: FileEdits,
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
  const text = applyJsonEdits(latest, changes.flatMap(({ edits }) => edits));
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

function refAt(location: ServerLocation, path: JsonPath): ServerRef {
  return { location: locationKey(location), name: path.at(-1) as ServerName };
}

/**
 * 壊れたテキストに編集を当てて書き込まないよう、読み書きするテキストはすべて読めることを確かめる。
 * 読めれば、場所ごとのサーバーを取り出す関数を返す。
 */
function readServers(file: SaveFile, text: string, which: string): (location: ServerLocation) => ServerMap {
  if (file.kind === "mcp-json") {
    const parsed = parseMcpJson(text);
    if (!parsed.ok) throw unreadable(which, mcpJsonPath(file.project), parsed.error);
    return () => parsed.value.servers;
  }
  const parsed = parseClaudeJson(text);
  if (!parsed.ok) throw unreadable(which, "~/.claude.json", parsed.error);
  return (location) => (location.scope === "project" ? new Map() : claudeJsonServers(parsed.value, location));
}

function unreadable(which: string, fileName: string, error: Parameters<typeof parseErrorMessage>[0]): Error {
  return new Error(`${which} ${fileName} を読めません。${parseErrorMessage(error)}`);
}

function order(file: SaveFile): string {
  return file.kind === "claude-json" ? "" : file.project;
}
