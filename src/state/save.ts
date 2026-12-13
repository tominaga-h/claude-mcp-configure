import { readTextFile } from "@tauri-apps/plugin-fs";
import { serializeStash, stashEntries } from "@/core/appdata";
import { isStashKey, type LocationKey } from "@/core/location";
import {
  groupByFile,
  planSave,
  sameFile,
  takeExternalChanges,
  type ConfigFile,
  type FileEdits,
  type SavePlan,
  type SaveFile,
} from "@/core/save";
import { atomicWrite } from "@/io/atomicWrite";
import { backupBeforeSave } from "@/io/backup";
import { readOptionalTextFile, writeStash } from "@/io/fs";
import { draftStatus, enablePosition, fileLabel, filePath, serversAt, useStore, type FileConflict, type State } from "./store";

type Planned = { edits: FileEdits; path: string; latestText: string | null; plan: SavePlan };

/** 書き込むファイル 1 つ。 */
type Write = { file: SaveFile; path: string; text: string };

/**
 * 下書きを保存する。user と local と `.mcp.json` の有効・無効は `~/.claude.json` に 1 回、Claude Desktop の
 * サーバーはその設定ファイルに 1 回、`.mcp.json` はプロジェクトごとに 1 回、無効にした user / local のサーバーは退避先（disabled.json）に 1 回書く。
 * まず書くテキストをすべて作り（設定ファイルは読み直してから）、どれかで競合があれば何も書かずにダイアログに任せる。
 * 競合がなければファイルごとに、バックアップを取ってから書き、書いたテキストを新しい比べ元にする
 * （S-1〜S-5, S-10, S-11, S-20）。退避先は最後に書く（理由は stashText）。途中で失敗したら、書けたファイルは
 * そのまま残し、書けたファイルと失敗したファイルをツールバーに出す。すべて保存できたら true。
 */
export async function save({ overwrite = false }: { overwrite?: boolean } = {}): Promise<boolean> {
  const state = useStore.getState();
  const { load, saveState, stash } = state;
  const { changes, toggles, stashChanged, blocked } = draftStatus(state);
  if (load.status !== "ready" || saveState.status === "saving" || blocked) return false;
  if (stashChanged && stash.status !== "loaded") {
    return failed("無効にしたサーバーの退避先（disabled.json）を読み込めていないため、保存できません");
  }
  useStore.setState({ saveState: { status: "saving" } });

  const planned: Planned[] = [];
  for (const edits of groupByFile(changes, toggles)) {
    try {
      const path = filePath(load, edits.file);
      const latestText = await readLatest(edits.file, path);
      const plan = planSave(edits, baseText(state, edits.file), latestText, { overwrite });
      planned.push({ edits, path, latestText, plan });
    } catch (error) {
      return failed(`${fileLabel(load, edits.file)} に保存できませんでした: ${errorMessage(error)}`);
    }
  }

  const conflicts: FileConflict[] = planned.flatMap(({ edits, latestText, plan }) =>
    plan.status === "conflict" ? [{ file: edits.file, latestText, servers: plan.servers }] : [],
  );
  if (conflicts.length > 0) {
    useStore.setState({ saveState: { status: "conflict", files: conflicts } });
    return false;
  }

  const writes: Write[] = planned.flatMap(({ edits, path, plan }) =>
    plan.status === "write" ? [{ file: edits.file, path, text: plan.text }] : [],
  );
  if (stashChanged && stash.status === "loaded") {
    writes.push({ file: { kind: "stash" }, path: stash.path, text: stashText(state) });
  }

  const written: SaveFile[] = [];
  for (const { file, path, text } of writes) {
    try {
      await backupBeforeSave(path);
      await (file.kind === "stash" ? writeStash(path, text) : atomicWrite(path, text));
    } catch (error) {
      const done = written.map((other) => fileLabel(load, other)).join("、");
      const prefix = done === "" ? "" : `${done} は保存しました。`;
      return failed(
        `${prefix}${fileLabel(load, file)} に保存できませんでした: ${errorMessage(error)}。もう一度保存すると、残りの変更を保存します。`,
      );
    }
    useStore.getState().rebaseFile(file, text);
    written.push(file);
  }
  useStore.setState({ saveState: { status: "idle" } });
  return true;
}

/**
 * 保存で書く disabled.json のテキスト。退避先の今のサーバー（下書きがあれば下書き）を、有効に戻すときの位置と一緒に書く。
 *
 * 退避先は設定ファイルのあとに書く。無効にするとき、先に `~/.claude.json` から消してから退避先に書けずに終わっても、
 * 消す前の `~/.claude.json` は backups/ にあり、下書きの退避先にも残っているので、もう一度保存すれば退避できる。
 * 外部のプログラムも書く `~/.claude.json` のほうが失敗しやすいので、それを先に書けば、多くの失敗は何も書く前に起きる。
 */
function stashText(state: State): string {
  const keys = new Set<LocationKey>([
    ...(state.stash.status === "loaded" ? state.stash.stash.servers.keys() : []),
    ...[...state.working.keys()].filter(isStashKey),
  ]);
  const servers = [...keys].map((key) => [key, serversAt(state, key)] as const).filter(([, map]) => map.size > 0);
  return serializeStash(stashEntries(servers, (location, name) => enablePosition(state, { location, name })));
}

/**
 * 競合のダイアログの「外部の変更を取り込む」。競合したファイルは読み直したテキストを新しい比べ元にし、
 * 競合したサーバーの下書きを捨てて、残りの下書きをその上に当て直す。`.mcp.json` の有効・無効の下書きは
 * 競合しないので残す。ファイルには書かない。
 */
export function takeExternal(): void {
  const state = useStore.getState();
  if (state.saveState.status !== "conflict") return;
  const { changes, toggles } = draftStatus(state);
  const files = groupByFile(changes, toggles);
  try {
    for (const { file, latestText, servers } of state.saveState.files) {
      const edits = files.find((other) => sameFile(other.file, file));
      const working = edits && takeExternalChanges(edits, latestText, servers);
      useStore.getState().rebaseFile(file, latestText, { working, mcpjson: state.mcpjsonDrafts });
    }
    useStore.setState({ saveState: { status: "idle" } });
  } catch (error) {
    failed(errorMessage(error));
  }
}

export function cancelConflict(): void {
  if (useStore.getState().saveState.status === "conflict") useStore.setState({ saveState: { status: "idle" } });
}

/**
 * 保存の直前のテキスト。`.mcp.json` と Claude Desktop の設定は無ければ null で、`~/.claude.json` は無ければ例外を投げる。
 */
export function readLatest(file: ConfigFile, path: string): Promise<string | null> {
  return file.kind === "claude-json" ? readTextFile(path) : readOptionalTextFile(path);
}

/** 最後に読み込んだ（または保存した）テキスト。`.mcp.json` が無かったときは null。 */
export function baseText({ load, mcpFiles, desktop }: State, file: ConfigFile): string | null {
  if (file.kind === "claude-json") {
    if (load.status !== "ready") throw new Error("~/.claude.json を読み込めていません");
    return load.text;
  }
  if (file.kind === "desktop-json") {
    if (desktop?.status === "loaded") return desktop.text;
    if (desktop?.status === "absent") return null;
    throw new Error("claude_desktop_config.json を読み込めていないので、書き込めません");
  }
  const mcp = mcpFiles.get(file.project);
  if (mcp?.status === "loaded") return mcp.text;
  if (mcp?.status === "absent") return null;
  throw new Error(".mcp.json を読み込めていないので、書き込めません");
}

function failed(message: string): false {
  useStore.setState({ saveState: { status: "error", message } });
  return false;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
