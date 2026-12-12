import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { ServerRef } from "@/core/location";
import { fileOfKey } from "@/core/save";
import { fileLabel, useStore } from "@/state/store";

/** サーバーを削除する確認（F-22）。詳細の削除ボタンと、一覧の右クリックの「削除」から出す。 */
export function DeleteServerContent({ serverRef }: { serverRef: ServerRef }) {
  const deleteServer = useStore((state) => state.deleteServer);
  const fileName = useStore((state) =>
    state.load.status === "ready" ? fileLabel(state.load, fileOfKey(serverRef.location)) : "",
  );
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{serverRef.name} を削除しますか？</AlertDialogTitle>
        <AlertDialogDescription>一覧から消します。{fileName} から消えるのは、保存したときです。</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>キャンセル</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={() => deleteServer(serverRef)}>
          削除
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
