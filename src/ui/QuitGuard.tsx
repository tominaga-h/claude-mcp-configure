import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { onQuitRequested, quitApp, setUnsaved } from "@/io/quit";
import { save } from "@/state/save";
import { draftStatus, useStore } from "@/state/store";

/** 未保存の変更があるまま終了しようとしたときの、保存・破棄・キャンセル（F-23）。 */
export function QuitGuard() {
  const { unsaved, blocked } = useStore(draftStatus);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setUnsaved(unsaved).catch((error: unknown) => console.error("set_unsaved に失敗しました", error));
  }, [unsaved]);

  useEffect(() => {
    const unlisten = onQuitRequested(() => setOpen(true));
    return () => void unlisten.then((stop) => stop());
  }, []);

  const quit = () => quitApp().catch((error: unknown) => console.error("終了できませんでした", error));
  const saveAndQuit = async () => {
    // 競合や失敗のときは、そのダイアログやメッセージを見せるために終了しない
    if (await save()) await quit();
  };

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>保存していない変更があります</AlertDialogTitle>
          <AlertDialogDescription>
            {blocked
              ? "入力エラーがあるため、このままでは保存できません。破棄して終了するか、キャンセルして直してください。"
              : "終了する前に保存しますか？"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>キャンセル</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => void quit()}>
            破棄して終了
          </AlertDialogAction>
          <AlertDialogAction disabled={blocked} onClick={() => void saveAndQuit()}>
            保存して終了
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
