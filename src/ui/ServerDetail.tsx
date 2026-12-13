import { useMemo, useRef, useState } from "react";
import { CircleAlert, Info } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { fromForm, toForm, type ServerForm } from "@/core/form";
import { isStashKey, locationOf, refKey, type ServerRef } from "@/core/location";
import type { ParsedServer, ServerLocation, ServerMap, ServerName } from "@/core/model";
import { abbreviateHome } from "@/core/projects";
import { fileOfKey } from "@/core/save";
import { literalSecrets } from "@/core/secrets";
import { validateServer } from "@/core/validate";
import { previewLines, scopeLabel } from "@/core/view";
import { cn } from "@/lib/utils";
import {
  fileLabel,
  isDisabled,
  locationLabel,
  otherNames,
  overridersOf,
  projectList,
  scopeServers,
  serversAt,
  STASH_FILE_LABEL,
  toggleBlocked,
  toggleDestination,
  useStore,
} from "@/state/store";
import { CubeIcon } from "./CubeIcon";
import { FieldError } from "./FieldError";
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
    <main className="flex min-w-0 flex-1 flex-col border-l border-foreground/10">
      <Toolbar />
      <div className="min-h-0 flex-1 overflow-y-auto bg-background px-5 py-6">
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
        <div className="flex size-[76px] shrink-0 items-center justify-center rounded-[18px] bg-muted ring-1 ring-foreground/5">
          <CubeIcon className="size-12 text-slate-600 dark:text-slate-300" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
          <ServerTitle serverRef={serverRef} form={form} error={errors.name} />
          <div className="flex gap-1">
            <Badge className="h-7 rounded-lg bg-primary/12 px-2.5 text-[15px] font-medium text-primary dark:bg-primary/25">
              {scopeLabel(locationOf(location))}
            </Badge>
            {disabled && (
              <Badge variant="outline" className="h-7 rounded-lg px-2.5 text-[15px]">
                無効
              </Badge>
            )}
          </div>
        </div>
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
      destination: locationLabel(state.load, to, projectList(state)),
      onConfirm: (name) => setEnabled(serverRef, enabled, name),
    });
  };

  return (
    <>
      <FieldLabel htmlFor="server-enabled">有効</FieldLabel>
      <div className="flex min-h-[34px] flex-col items-start justify-center gap-1">
        <Switch
          id="server-enabled"
          size="lg"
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
    location.scope === "user" || location.scope === "desktop"
      ? scopeLabel(location)
      : `${abbreviateHome(location.project, home)} の ${location.scope === "local" ? "local スコープ" : "project スコープ（.mcp.json）"}`;

  return (
    <div role="note" className="flex gap-2 text-[15px] text-muted-foreground">
      <Info className="mt-0.5 size-[18px] shrink-0 text-primary" aria-hidden />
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

/**
 * 見出しの名前。クリックすると入力欄になり、Enter か欄の外に出ると確定、Esc で取り消す。
 * 確定は名前の欄があったときと同じく editServer に渡し、入力チェック（空・重複）の結果は見出しの下に出す。
 */
function ServerTitle({
  serverRef,
  form,
  error,
}: {
  serverRef: ServerRef;
  form: ServerForm | undefined;
  error: string | undefined;
}) {
  const editServer = useStore((state) => state.editServer);
  const [draft, setDraft] = useState<string | null>(null);
  // Enter のあとの blur や、Esc のあとの blur で二度確定しないよう、編集中かどうかを同期的に持つ
  const editing = useRef(false);
  const title = "max-w-full text-[28px] leading-9 font-bold";

  if (form === undefined) return <h1 className={cn(title, "truncate")}>{serverRef.name}</h1>;

  const start = () => {
    editing.current = true;
    setDraft(form.name);
  };
  const finish = (commit: boolean) => {
    if (!editing.current) return;
    editing.current = false;
    setDraft(null);
    if (commit && draft !== null && draft !== form.name) editServer(serverRef, { ...form, name: draft });
  };

  return (
    <div className="flex w-full min-w-0 flex-col gap-1">
      {draft === null ? (
        <h1 className={title}>
          <button
            type="button"
            onClick={start}
            title="クリックして名前を変える"
            className="-mx-1 block max-w-full cursor-text truncate rounded-md px-1 text-left hover:bg-foreground/5"
          >
            {form.name || serverRef.name}
          </button>
        </h1>
      ) : (
        <input
          // 見出しをクリックした直後に入力できるようにする
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") finish(true);
            else if (event.key === "Escape") {
              event.preventDefault();
              finish(false);
            }
          }}
          onFocus={(event) => event.target.select()}
          aria-label="名前"
          aria-invalid={error !== undefined || undefined}
          spellCheck={false}
          className={cn(
            title,
            "-mx-1 w-full min-w-0 rounded-md bg-muted px-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          )}
        />
      )}
      <FieldError message={error} />
    </div>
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
