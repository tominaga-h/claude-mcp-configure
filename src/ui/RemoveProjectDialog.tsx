import { useState } from "react";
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
import type { ProjectPath } from "@/core/model";
import { removeMissingProject } from "@/state/projects";
import { FieldError } from "./FieldError";

/**
 * フォルダーが見つからないプロジェクトを、サイドバーから消す確認。~/.claude.json の MCP 設定も消すか選ぶ。
 * 消すならすぐ保存し（保存前にバックアップを取る）、消さないならサイドバーから隠すだけにする。
 */
export function RemoveProjectDialog({
  project,
  name,
  count,
  open,
  onOpenChange,
}: {
  project: ProjectPath;
  name: string;
  count: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async (fromClaudeJson: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await removeMissingProject(project, { fromClaudeJson });
      onOpenChange(false);
    } catch (cause) {
      setError(`削除できませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{name} を ~/.claude.json からも削除しますか？</AlertDialogTitle>
          <AlertDialogDescription>
            フォルダーが見つからないので、MCP の設定（{count} 件）は使われていません。削除すると、すぐに ~/.claude.json
            を保存します（元の内容はバックアップに残ります）。削除しない場合は、サイドバーから隠すだけです。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FieldError message={error ?? undefined} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>キャンセル</AlertDialogCancel>
          <Button variant="outline" disabled={busy} onClick={() => void remove(false)}>
            削除しない（隠すだけ）
          </Button>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(event) => {
              // 保存が終わるまで閉じない
              event.preventDefault();
              void remove(true);
            }}
          >
            削除する
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
