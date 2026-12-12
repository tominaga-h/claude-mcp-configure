import { externalAction, parseProblem } from "@/core/external";
import { sameFile, type ConfigFile } from "@/core/save";
import { WATCH_DELAY_MS } from "@/io/watch";
import { loadNewProjects } from "./projects";
import { baseText, readLatest } from "./save";
import { fileAtPath, filePath, unsavedFiles, useStore, type State } from "./store";

/**
 * 見張っているファイルが変わったときに呼ぶ（F-5）。読み直して比べ元と同じなら何もせず、そのファイルに下書きが
 * 無ければ黙って読み直し、あれば読み直さずにバナーで知らせる。保存の途中なら、保存が終わってから確かめる
 * （保存は書いたテキストを比べ元にするので、自分の保存は「同じ」になって知らせない）。
 */
export async function onFileChanged(path: string): Promise<void> {
  if (useStore.getState().saveState.status === "saving") return later(path);
  const file = fileAtPath(useStore.getState(), path);
  if (file === null) return;
  let latest: string | null;
  try {
    latest = await readLatest(file, path);
  } catch (error) {
    // 書き換えの途中などで読めなかったときは、次の知らせを待つ
    console.error(`${path} を読み直せませんでした`, error);
    return;
  }

  const state = useStore.getState();
  if (state.saveState.status === "saving") return later(path);
  const action = externalAction(file, knownBase(state, file), latest, hasDrafts(state, file));
  if (action.kind === "ignore") dismissExternalChange(file);
  else if (action.kind === "reload") await reload(file, latest);
  else notify(file, action.problem);
}

/**
 * バナーの「再読み込み」。ファイルを読み直して比べ元にし、そのファイルの下書きを捨てる。ほかのファイルの下書きは残す。
 * 読み取れない形なら読み込まずに知らせる。
 */
export async function reloadFile(file: ConfigFile): Promise<void> {
  const { load } = useStore.getState();
  if (load.status !== "ready") return;
  try {
    const latest = await readLatest(file, filePath(load, file));
    const problem = parseProblem(file, latest);
    if (problem === undefined) await reload(file, latest);
    else notify(file, problem);
  } catch (error) {
    notify(file, error instanceof Error ? error.message : String(error));
  }
}

/** バナーの「閉じる」。読み込まないまま、知らせだけを消す。 */
export function dismissExternalChange(file: ConfigFile): void {
  useStore.setState((state) => ({
    externalChanges: state.externalChanges.filter((other) => !sameFile(other.file, file)),
  }));
}

/** そのファイルに未保存の下書きがあるか。`.mcp.json` の有効・無効の下書きは `~/.claude.json` のもの。 */
export function hasDrafts(state: State, file: ConfigFile): boolean {
  return unsavedFiles(state).some((other) => sameFile(other, file));
}

async function reload(file: ConfigFile, latest: string | null): Promise<void> {
  useStore.getState().rebaseFile(file, latest);
  // ~/.claude.json に増えたプロジェクトの `.mcp.json` を読む
  if (file.kind === "claude-json") await loadNewProjects();
}

function notify(file: ConfigFile, problem: string | undefined): void {
  useStore.setState((state) => ({
    externalChanges: [...state.externalChanges.filter((other) => !sameFile(other.file, file)), { file, problem }],
  }));
}

function knownBase(state: State, file: ConfigFile): string | null | undefined {
  try {
    return baseText(state, file);
  } catch {
    return undefined;
  }
}

function later(path: string): void {
  setTimeout(() => void onFileChanged(path), WATCH_DELAY_MS);
}
