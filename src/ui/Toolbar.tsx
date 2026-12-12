import { Button } from "@/components/ui/button";
import { save } from "@/state/save";
import { draftStatus, useStore } from "@/state/store";

export function Toolbar() {
  const { unsaved, blocked } = useStore(draftStatus);
  const saveState = useStore((state) => state.saveState);
  const revert = useStore((state) => state.revert);
  const saving = saveState.status === "saving";

  return (
    // タイトルバーの高さにそろえ、空いたところをつかんでウィンドウを動かせるようにする
    <div data-tauri-drag-region="deep" className="flex min-h-13 shrink-0 items-center justify-end gap-2 border-b px-4 py-2">
      {saveState.status === "error" ? (
        <p role="alert" className="min-w-0 flex-1 text-xs break-all text-destructive">
          保存できませんでした: {saveState.message}
        </p>
      ) : (
        blocked && <p className="min-w-0 flex-1 text-xs text-muted-foreground">入力エラーを直すと保存できます</p>
      )}
      <Button variant="outline" disabled={!unsaved || saving} onClick={revert}>
        元に戻す
      </Button>
      <Button disabled={!unsaved || blocked || saving} onClick={() => void save()}>
        {saving ? "保存中…" : "保存"}
      </Button>
    </div>
  );
}
