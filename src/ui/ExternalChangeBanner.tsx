import { useEffect, useState } from "react";
import { FileWarning } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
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
import { Button } from "@/components/ui/button";
import { watchFiles } from "@/io/watch";
import { dismissExternalChange, hasDrafts, onFileChanged, reloadFile } from "@/state/external";
import { fileLabel, useStore, watchedPaths, type ExternalChange } from "@/state/store";

/**
 * `~/.claude.json` と読み込んだ `.mcp.json` を見張り、外部で変わったのに読み込まなかったファイルを知らせる（F-5）。
 * 下書きの無いファイルは黙って読み直すので、ここには出ない。
 */
export function ExternalChangeBanner() {
  useWatchConfigFiles();
  const changes = useStore((state) => state.externalChanges);
  const load = useStore((state) => state.load);
  if (changes.length === 0 || load.status !== "ready") return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-40 flex flex-col items-center gap-2 px-4">
      {changes.map((change) => {
        const label = fileLabel(load, change.file);
        return <Notice key={label} change={change} label={label} />;
      })}
    </div>
  );
}

function useWatchConfigFiles(): void {
  const paths = useStore(useShallow(watchedPaths));
  useEffect(() => {
    let stop: (() => void) | undefined;
    let stopped = false;
    void watchFiles(paths, (path) => void onFileChanged(path)).then((unwatch) => {
      if (stopped) unwatch();
      else stop = unwatch;
    });
    return () => {
      stopped = true;
      stop?.();
    };
  }, [paths]);
}

function Notice({ change, label }: { change: ExternalChange; label: string }) {
  const { file, problem } = change;
  const drafts = useStore((state) => hasDrafts(state, file));
  const [confirming, setConfirming] = useState(false);

  return (
    <div
      role="status"
      className="pointer-events-auto flex w-full max-w-xl items-start gap-3 rounded-lg border bg-popover p-3 text-popover-foreground shadow-md"
    >
      <FileWarning className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-medium">ファイルが外部で変更されました</p>
        <p className="text-xs break-all text-muted-foreground">
          {problem !== undefined
            ? `${label} は読み取れない形のため、読み込んでいません（${problem}）。`
            : `${label} に未保存の変更があるため、読み込んでいません。保存すると外部の変更の上に下書きを当て、同じサーバーを変えていれば確認します。`}
        </p>
      </div>
      <div className="flex shrink-0 gap-1">
        {problem === undefined && (
          <Button size="sm" variant="outline" onClick={() => (drafts ? setConfirming(true) : void reloadFile(file))}>
            再読み込み
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => dismissExternalChange(file)}>
          閉じる
        </Button>
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{label} を読み直しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              {label} の未保存の変更を捨てて、外部で変更された内容を読み込みます。ほかのファイルの変更は残ります。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void reloadFile(file)}>
              変更を捨てて読み直す
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
