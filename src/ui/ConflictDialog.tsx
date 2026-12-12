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
import { locationOf, refKey, type ServerRef } from "@/core/location";
import { abbreviateHome } from "@/core/projects";
import { scopeLabel } from "@/core/view";
import { cancelConflict, save, takeExternal } from "@/state/save";
import { fileLabel, useStore } from "@/state/store";

/** 自分が編集したサーバーが、読み込んだあとに外部でも変わっていたときの確認（S-5）。 */
export function ConflictDialog() {
  const saveState = useStore((state) => state.saveState);
  const load = useStore((state) => state.load);
  const files = saveState.status === "conflict" ? saveState.files : [];

  return (
    <AlertDialog open={saveState.status === "conflict"} onOpenChange={(open) => !open && cancelConflict()}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>ファイルが外部で変更されています</AlertDialogTitle>
          <AlertDialogDescription>
            読み込んだあとに、編集した次のサーバーがほかのプログラム（Claude Code など）によって変更されました。
          </AlertDialogDescription>
        </AlertDialogHeader>
        {load.status === "ready" &&
          files.map(({ file, servers }) => (
            <section key={fileLabel(load, file)} className="flex flex-col gap-1">
              <h3 className="font-mono text-sm font-medium">{fileLabel(load, file)}</h3>
              <ul className="list-disc pl-5 font-mono text-sm">
                {servers.map((server) => (
                  <li key={refKey(server)}>{describe(server, load.home)}</li>
                ))}
              </ul>
            </section>
          ))}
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

/** `~/.claude.json` には user と local が入るので、local はプロジェクトのパスを添える。 */
function describe({ location, name }: ServerRef, home: string): string {
  const where = locationOf(location);
  return where.scope === "local" ? `${name}（${abbreviateHome(where.project, home)} の local）` : `${name}（${scopeLabel(where)}）`;
}
