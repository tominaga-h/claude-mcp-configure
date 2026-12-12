import { useMemo } from "react";
import { Box, CircleAlert, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { fromForm, toForm, type ServerForm } from "@/core/form";
import type { ParsedServer, ServerName } from "@/core/model";
import { validateServer } from "@/core/validate";
import { previewLines } from "@/core/view";
import { otherNames, selectedServers, useStore } from "@/state/store";
import { JsonPreview } from "./JsonPreview";
import { FieldLabel, ServerFields } from "./ServerFields";
import { Toolbar } from "./Toolbar";

export function ServerDetail() {
  const servers = useStore(selectedServers);
  const name = useStore((state) => state.selectedServer);
  const invalidForm = useStore((state) => (name === null ? undefined : state.invalidForms.get(name)));
  const path = useStore((state) => (state.load.status === "ready" ? state.load.path : ""));
  const revealed = useStore((state) => name !== null && state.revealed.has(name));
  const toggleReveal = useStore((state) => state.toggleReveal);
  const editServer = useStore((state) => state.editServer);
  // プロジェクトのサーバーは、編集と保存ができるようになるまで読むだけにする
  const editable = useStore((state) => state.selection.kind === "global");
  const server = name === null ? undefined : servers.get(name);

  // 入力チェックに通っていない入力があればそれを、なければ下書きをフォームに出す
  const form = useMemo(
    () => invalidForm ?? (name !== null && server?.status === "ok" ? toForm(name, server) : undefined),
    [invalidForm, name, server],
  );
  const errors = useMemo(
    () => (form ? validateServer(form.name, form.config, otherNames(servers, name)) : {}),
    [form, servers, name],
  );

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        {name === null || server === undefined ? (
          <p className="py-6 text-center text-muted-foreground">
            {servers.size === 0 ? "サーバーがありません" : "サーバーを選んでください"}
          </p>
        ) : (
          <div className="mx-auto flex max-w-2xl flex-col gap-6">
            <header className="flex items-center gap-4">
              <div className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-muted">
                <Box className="size-8" aria-hidden />
              </div>
              <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <h1 className="max-w-full truncate text-2xl font-semibold">{form?.name || name}</h1>
                <Badge variant="secondary">{editable ? "グローバル" : "local"}</Badge>
              </div>
              {editable && <DeleteServerButton name={name} />}
            </header>
            {form ? (
              <fieldset disabled={!editable} className="contents">
              <ServerFields
                form={form}
                errors={errors}
                revealed={revealed}
                onToggleReveal={() => toggleReveal(name)}
                onChange={(next) => editServer(name, next)}
                leading={
                  <>
                    <FieldLabel htmlFor="server-enabled">有効</FieldLabel>
                    <div className="flex h-8 items-center">
                      <Switch id="server-enabled" checked disabled />
                    </div>
                  </>
                }
              />
              </fieldset>
            ) : (
              server.status === "invalid" && <Problems problems={server.problems} />
            )}
            <JsonPreview fileName={fileName(path)} lines={preview(name, server, form, revealed)} />
          </div>
        )}
      </div>
    </main>
  );
}

/** 確認のあと下書きから消す。ファイルに反映されるのは保存したとき（F-22）。 */
function DeleteServerButton({ name }: { name: ServerName }) {
  const deleteServer = useStore((state) => state.deleteServer);
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`${name} を削除`}>
          <Trash2 aria-hidden />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{name} を削除しますか？</AlertDialogTitle>
          <AlertDialogDescription>
            一覧から消します。~/.claude.json から消えるのは、保存したときです。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>キャンセル</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => deleteServer(name)}>
            削除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** プレビューは入力中のフォームに追従する。入力チェックに通っていなくても、書かれる形で見せる。 */
function preview(name: ServerName, server: ParsedServer, form: ServerForm | undefined, revealed: boolean): string[] {
  const [previewName, previewServer] = form ? fromForm(form) : [name, server];
  return previewLines(previewName, previewServer, { mask: !revealed });
}

function Problems({ problems }: { problems: readonly string[] }) {
  return (
    <div
      role="alert"
      className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-destructive"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-col gap-1">
        <p>この設定は形が正しくないため、フォームに表示できません。</p>
        <ul className="list-disc pl-5 font-mono text-xs">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function fileName(path: string): string {
  return path.split(/[\\/]/).at(-1) ?? path;
}
