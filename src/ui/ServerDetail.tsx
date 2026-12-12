import { useMemo } from "react";
import { Box, CircleAlert, Info, Trash2 } from "lucide-react";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { fromForm, toForm, type ServerForm } from "@/core/form";
import { isStashKey, locationOf, refKey, type ServerRef } from "@/core/location";
import type { ParsedServer, ServerLocation, ServerMap, ServerName } from "@/core/model";
import { abbreviateHome } from "@/core/projects";
import { fileOfKey } from "@/core/save";
import { literalSecrets } from "@/core/secrets";
import { validateServer } from "@/core/validate";
import { previewLines, scopeLabel } from "@/core/view";
import {
  fileLabel,
  isDisabled,
  locationLabel,
  otherNames,
  overridersOf,
  scopeServers,
  serversAt,
  STASH_FILE_LABEL,
  toggleBlocked,
  toggleDestination,
  useStore,
} from "@/state/store";
import { JsonPreview } from "./JsonPreview";
import { useNameRequest } from "./NameConflictDialog";
import { SecretWarning } from "./SecretWarning";
import { FieldLabel, ServerFields } from "./ServerFields";
import { Toolbar } from "./Toolbar";

const EMPTY: ServerMap = new Map();

export function ServerDetail() {
  const ref = useStore((state) => state.selectedServer);
  const servers = useStore((state) => (ref === null ? EMPTY : serversAt(state, ref.location)));
  const scopeIsEmpty = useStore((state) => scopeServers(state).length === 0);
  const server = ref === null ? undefined : servers.get(ref.name);

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        {ref === null || server === undefined ? (
          <p className="py-6 text-center text-muted-foreground">
            {scopeIsEmpty ? "サーバーがありません" : "サーバーを選んでください"}
          </p>
        ) : (
          <Detail serverRef={ref} server={server} servers={servers} />
        )}
      </div>
    </main>
  );
}

function Detail({ serverRef, server, servers }: { serverRef: ServerRef; server: ParsedServer; servers: ServerMap }) {
  const { location, name } = serverRef;
  const invalidForm = useStore((state) => state.invalidForms.get(location)?.get(name));
  const revealed = useStore((state) => state.revealed.has(refKey(serverRef)));
  const disabled = useStore((state) => isDisabled(state, serverRef));
  const previewFile = useStore((state) =>
    state.load.status === "ready" ? fileLabel(state.load, fileOfKey(location)) : "",
  );
  const toggleReveal = useStore((state) => state.toggleReveal);
  const editServer = useStore((state) => state.editServer);

  // 入力チェックに通っていない入力があればそれを、なければ下書きをフォームに出す
  const form = useMemo(
    () => invalidForm ?? (server.status === "ok" ? toForm(name, server) : undefined),
    [invalidForm, name, server],
  );
  const errors = useMemo(
    () => (form ? validateServer(form.name, form.config, otherNames(servers, name)) : {}),
    [form, servers, name],
  );
  const shared = locationOf(location).scope === "project";
  const secrets = useMemo(() => (shared && form ? literalSecrets(fromForm(form)[1].config) : []), [shared, form]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <header className="flex items-center gap-4">
        <div className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-muted">
          <Box className="size-8" aria-hidden />
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h1 className="max-w-full truncate text-2xl font-semibold">{form?.name || name}</h1>
          <div className="flex gap-1">
            <Badge variant="secondary">{scopeLabel(locationOf(location))}</Badge>
            {disabled && <Badge variant="outline">無効</Badge>}
          </div>
        </div>
        <DeleteServerButton serverRef={serverRef} fileName={previewFile} />
      </header>
      {form ? (
        <ServerFields
          form={form}
          errors={errors}
          revealed={revealed}
          onToggleReveal={() => toggleReveal(serverRef)}
          onChange={(next) => editServer(serverRef, next)}
          leading={<EnabledSwitch serverRef={serverRef} server={server} disabled={disabled} />}
        />
      ) : (
        server.status === "invalid" && <Problems problems={server.problems} />
      )}
      <SecretWarning secrets={secrets} />
      <OverrideNotice serverRef={serverRef} />
      <JsonPreview fileName={previewFile.split("/").at(-1) ?? previewFile} lines={preview(name, server, form, revealed)} />
    </div>
  );
}

/**
 * 有効・無効の切り替え（F-40, F-41）。user / local は退避先とのあいだで移し、移す先に同じ名前があれば
 * 上書き・名前を変える・キャンセルを選ばせる（F-42）。
 */
function EnabledSwitch({ serverRef, server, disabled }: { serverRef: ServerRef; server: ParsedServer; disabled: boolean }) {
  const setEnabled = useStore((state) => state.setEnabled);
  const blocked = useStore((state) => toggleBlocked(state, serverRef, server));
  const [dialog, ask] = useNameRequest();

  const toggle = (enabled: boolean) => {
    const state = useStore.getState();
    const to = toggleDestination(serverRef, enabled);
    if (to === null || state.load.status !== "ready") return setEnabled(serverRef, enabled);
    ask({
      name: serverRef.name,
      taken: new Set(serversAt(state, to).keys()),
      action: enabled ? "有効に戻す" : "無効にする",
      destination: locationLabel(state.load, to),
      onConfirm: (name) => setEnabled(serverRef, enabled, name),
    });
  };

  return (
    <>
      <FieldLabel htmlFor="server-enabled">有効</FieldLabel>
      <div className="flex min-h-8 flex-col items-start justify-center gap-1">
        <Switch
          id="server-enabled"
          checked={!disabled}
          disabled={blocked !== null}
          onCheckedChange={toggle}
          title={blocked ?? undefined}
        />
        {blocked !== null ? (
          <p className="text-xs text-muted-foreground">{blocked}</p>
        ) : (
          disabled && (
            <p className="text-xs text-muted-foreground">
              {isStashKey(serverRef.location)
                ? `~/.claude.json から外し、${STASH_FILE_LABEL} に退避しています。有効にすると元の場所に戻します。`
                : "~/.claude.json の disabledMcpjsonServers に名前を入れています。.mcp.json は変えません。"}
            </p>
          )
        )}
      </div>
      {dialog}
    </>
  );
}

/** 同じ名前のサーバーが、より優先されるスコープにあるときの知らせ（F-30）。 */
function OverrideNotice({ serverRef }: { serverRef: ServerRef }) {
  const overriders = useStore(useShallow((state) => overridersOf(state, serverRef)));
  const home = useStore((state) => (state.load.status === "ready" ? state.load.home : ""));
  if (overriders.length === 0) return null;
  // 上書きするのは local か project だけ（user はいちばん弱い）
  const where = (location: ServerLocation) =>
    location.scope === "user"
      ? "グローバル"
      : `${abbreviateHome(location.project, home)} の ${location.scope === "local" ? "local スコープ" : "project スコープ（.mcp.json）"}`;

  return (
    <div role="note" className="flex gap-2 text-sm text-muted-foreground">
      <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      {overriders.length === 1 ? (
        <p>{where(overriders[0])}で上書きされています</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-1">
          <p>次の {overriders.length} か所で上書きされています</p>
          <ul className="list-disc pl-5">
            {overriders.map((location) => (
              <li key={where(location)} className="break-all">
                {where(location)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** 確認のあと下書きから消す。ファイルに反映されるのは保存したとき（F-22）。 */
function DeleteServerButton({ serverRef, fileName }: { serverRef: ServerRef; fileName: string }) {
  const deleteServer = useStore((state) => state.deleteServer);
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`${serverRef.name} を削除`}>
          <Trash2 aria-hidden />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{serverRef.name} を削除しますか？</AlertDialogTitle>
          <AlertDialogDescription>
            一覧から消します。{fileName} から消えるのは、保存したときです。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>キャンセル</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => deleteServer(serverRef)}>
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
