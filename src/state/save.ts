import { readTextFile } from "@tauri-apps/plugin-fs";
import { groupByFile, planSave, sameFile, takeExternalChanges, type FileEdits, type SaveFile, type SavePlan } from "@/core/save";
import { atomicWrite } from "@/io/atomicWrite";
import { backupBeforeSave } from "@/io/backup";
import { readOptionalTextFile } from "@/io/fs";
import { draftStatus, fileLabel, filePath, useStore, type FileConflict, type State } from "./store";

type Planned = { edits: FileEdits; path: string; latestText: string | null; plan: SavePlan };

/**
 * 下書きを保存する。user と local は `~/.claude.json` に 1 回、`.mcp.json` はプロジェクトごとに 1 回書く。
 * まず編集のあるファイルをすべて読み直して書くテキストを作り、どれかで競合があれば何も書かずにダイアログに任せる。
 * 競合がなければファイルごとに、バックアップを取ってから書き、書いたテキストを新しい比べ元にする
 * （S-1〜S-5, S-10, S-11, S-20）。途中で失敗したら、書けたファイルはそのまま残し、失敗したファイルを
 * ツールバーに出す。すべて保存できたら true。
 */
export async function save({ overwrite = false }: { overwrite?: boolean } = {}): Promise<boolean> {
  const state = useStore.getState();
  const { load, saveState } = state;
  const { changes, blocked } = draftStatus(state);
  if (load.status !== "ready" || saveState.status === "saving" || blocked) return false;
  useStore.setState({ saveState: { status: "saving" } });

  const planned: Planned[] = [];
  for (const edits of groupByFile(changes)) {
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

  for (const { edits, path, plan } of planned) {
    if (plan.status !== "write") continue;
    try {
      await backupBeforeSave(path);
      await atomicWrite(path, plan.text);
    } catch (error) {
      return failed(`${fileLabel(load, edits.file)} に保存できませんでした: ${errorMessage(error)}`);
    }
    useStore.getState().rebaseFile(edits.file, plan.text);
  }
  useStore.setState({ saveState: { status: "idle" } });
  return true;
}

/**
 * 競合のダイアログの「外部の変更を取り込む」。競合したファイルは読み直したテキストを新しい比べ元にし、
 * 競合したサーバーの下書きを捨てて、残りの下書きをその上に当て直す。ファイルには書かない。
 */
export function takeExternal(): void {
  const state = useStore.getState();
  if (state.saveState.status !== "conflict") return;
  const files = groupByFile(draftStatus(state).changes);
  try {
    for (const { file, latestText, servers } of state.saveState.files) {
      const edits = files.find((other) => sameFile(other.file, file));
      const working = edits && takeExternalChanges(edits, latestText, servers);
      useStore.getState().rebaseFile(file, latestText, working);
    }
    useStore.setState({ saveState: { status: "idle" } });
  } catch (error) {
    failed(errorMessage(error));
  }
}

export function cancelConflict(): void {
  if (useStore.getState().saveState.status === "conflict") useStore.setState({ saveState: { status: "idle" } });
}

/** 保存の直前のテキスト。`.mcp.json` は無ければ null で、`~/.claude.json` は無ければ例外を投げる。 */
function readLatest(file: SaveFile, path: string): Promise<string | null> {
  return file.kind === "claude-json" ? readTextFile(path) : readOptionalTextFile(path);
}

/** 最後に読み込んだ（または保存した）テキスト。`.mcp.json` が無かったときは null。 */
function baseText({ load, mcpFiles }: State, file: SaveFile): string | null {
  if (file.kind === "claude-json") {
    if (load.status !== "ready") throw new Error("~/.claude.json を読み込めていません");
    return load.text;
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
