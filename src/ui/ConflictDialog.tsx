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
import { cancelConflict, save, takeExternal } from "@/state/save";
import { useStore } from "@/state/store";

/** 自分が編集したサーバーが、読み込んだあとに外部でも変わっていたときの確認（S-5）。 */
export function ConflictDialog() {
  const saveState = useStore((state) => state.saveState);
  const names = saveState.status === "conflict" ? saveState.names : [];

  return (
    <AlertDialog open={saveState.status === "conflict"} onOpenChange={(open) => !open && cancelConflict()}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>~/.claude.json が外部で変更されています</AlertDialogTitle>
          <AlertDialogDescription>
            読み込んだあとに、編集した次のサーバーがほかのプログラム（Claude Code など）によって変更されました。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="list-disc pl-5 font-mono text-sm">
          {names.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          取り込むと、これらのサーバーへの自分の変更を捨てて外部の内容にします（ファイルにはまだ書きません）。
          上書きすると、外部の変更を消して自分の変更を保存します。
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel>キャンセル</AlertDialogCancel>
          <AlertDialogAction variant="outline" onClick={takeExternal}>
            外部の変更を取り込む
          </AlertDialogAction>
          <AlertDialogAction variant="destructive" onClick={() => void save({ overwrite: true })}>
            自分の変更で上書きする
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
