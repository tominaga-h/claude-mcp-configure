import { readTextFile } from "@tauri-apps/plugin-fs";
import { planSave, takeExternalChanges } from "@/core/save";
import { atomicWrite } from "@/io/atomicWrite";
import { backupBeforeSave } from "@/io/backup";
import { useStore } from "./store";

/**
 * グローバルの下書きを保存する。最新のファイルを読み直し、競合があればダイアログに任せて止める。
 * なければバックアップを取ってから差分を当てたテキストを書き、それを新しい比べ元にする（S-1〜S-5, S-20）。
 * 保存できたら true。失敗はダイアログかツールバーに出す。
 */
export async function save({ overwrite = false }: { overwrite?: boolean } = {}): Promise<boolean> {
  const { load, working, saveState } = useStore.getState();
  if (load.status !== "ready" || saveState.status === "saving") return false;
  useStore.setState({ saveState: { status: "saving" } });
  try {
    const latestText = await readTextFile(load.path);
    const plan = planSave(load.text, latestText, working, { overwrite });
    if (plan.status === "conflict") {
      useStore.setState({ saveState: { status: "conflict", names: plan.names, latestText } });
      return false;
    }
    await backupBeforeSave(load.path);
    await atomicWrite(load.path, plan.text);
    useStore.getState().setLoaded(load.path, plan.text);
    useStore.setState({ saveState: { status: "idle" } });
    return true;
  } catch (error) {
    useStore.setState({ saveState: { status: "error", message: errorMessage(error) } });
    return false;
  }
}

/** 競合のダイアログの「外部の変更を取り込む」。競合したサーバーの下書きを捨て、ファイルには書かない。 */
export function takeExternal(): void {
  const { load, working, saveState } = useStore.getState();
  if (load.status !== "ready" || saveState.status !== "conflict") return;
  try {
    const taken = takeExternalChanges(load.text, saveState.latestText, working, saveState.names);
    useStore.getState().setLoaded(load.path, saveState.latestText, taken);
    useStore.setState({ saveState: { status: "idle" } });
  } catch (error) {
    useStore.setState({ saveState: { status: "error", message: errorMessage(error) } });
  }
}

export function cancelConflict(): void {
  if (useStore.getState().saveState.status === "conflict") useStore.setState({ saveState: { status: "idle" } });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
