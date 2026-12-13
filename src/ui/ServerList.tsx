import { useMemo, useState } from "react";
import { CircleAlert, Layers, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { locationOf, refKey, sameRef, type ServerRef } from "@/core/location";
import type { ParsedServer } from "@/core/model";
import { matchesQuery, scopeLabel, serverKind, serverSummary } from "@/core/view";
import { cn } from "@/lib/utils";
import { desktopBlocked, draftStatus, isDisabled, overridersOf, scopeServers, useStore } from "@/state/store";
import { AddServerSheet } from "./AddServerSheet";
import { CubeIcon } from "./CubeIcon";
import { ServerContextMenu, useServerActions, type ServerActions } from "./ServerContextMenu";

export function ServerList({ width }: { width: number }) {
  const servers = useStore(scopeServers);
  const query = useStore((state) => state.query);
  const setQuery = useStore((state) => state.setQuery);
  const visible = useMemo(
    () => servers.filter(({ ref, server }) => matchesQuery(ref.name, server, query)),
    [servers, query],
  );
  const project = useStore((state) => (state.selection.kind === "project" ? state.selection.project : null));
  const desktop = useStore((state) => state.selection.kind === "desktop");
  // Claude Desktop の設定を読めていなければ、書くと壊しうるので足させない
  const addBlocked = useStore((state) => (state.selection.kind === "desktop" ? desktopBlocked(state) : null));
  const [adding, setAdding] = useState(false);
  const [dialogs, actions] = useServerActions();

  return (
    <section className="flex shrink-0 flex-col border-l border-foreground/10" style={{ width }}>
      <div
        data-tauri-drag-region="deep"
        className="flex h-14 shrink-0 items-center gap-2 border-b border-foreground/10 bg-background/40 px-3"
      >
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-[18px] -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="サーバーを検索"
            aria-label="サーバーを検索"
            className="h-9 border-transparent bg-foreground/[0.06] pl-9 md:text-[15px] dark:bg-foreground/10"
          />
        </div>
        <Button
          variant="outline"
          className="h-9 px-3 text-[15px]"
          disabled={addBlocked !== null}
          title={addBlocked === null ? undefined : `claude_desktop_config.json に追加できません: ${addBlocked}`}
          onClick={() => setAdding(true)}
        >
          <Plus aria-hidden />
          追加
        </Button>
        <AddServerSheet open={adding} onOpenChange={setAdding} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto bg-background/85 px-2.5 pt-2.5 pb-3">
        {project !== null && <McpJsonNotice />}
        {desktop && <DesktopNotice />}
        {visible.length === 0 ? (
          <p className="px-3 py-6 text-center text-muted-foreground">
            {servers.length === 0 ? "サーバーがありません" : "一致するサーバーがありません"}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {visible.map(({ ref, server }) => (
              <ServerRow
                key={refKey(ref)}
                serverRef={ref}
                server={server}
                showScope={project !== null}
                actions={actions}
              />
            ))}
          </ul>
        )}
      </div>
      {dialogs}
    </section>
  );
}

/** 選んだプロジェクトの `.mcp.json` を読めなかったときと、読んでいる途中の知らせ。 */
function McpJsonNotice() {
  const file = useStore((state) =>
    state.selection.kind === "project" ? state.mcpFiles.get(state.selection.project) : undefined,
  );
  if (file === undefined) return <p className="px-3 pb-2 text-xs text-muted-foreground">.mcp.json を読み込み中…</p>;
  if (file.status !== "unreadable") return null;
  return (
    <div role="alert" className="mb-2 flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p className="min-w-0 break-all">.mcp.json を読み込めませんでした: {file.message}</p>
    </div>
  );
}

/** Claude Desktop の設定を読み込んでいる途中・読めなかった・まだ無いときの知らせ。 */
function DesktopNotice() {
  const file = useStore((state) => state.desktop);
  if (file === undefined) return <p className="px-3 pb-2 text-xs text-muted-foreground">claude_desktop_config.json を読み込み中…</p>;
  if (file.status === "absent") {
    return (
      <p className="px-3 pb-2 text-xs text-muted-foreground">
        claude_desktop_config.json がありません。Claude Desktop を入れて一度起動すると作られます。
      </p>
    );
  }
  if (file.status !== "unreadable") return null;
  return (
    <div role="alert" className="mb-2 flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p className="min-w-0 break-all">claude_desktop_config.json を読み込めませんでした: {file.message}</p>
    </div>
  );
}

function ServerRow({
  serverRef,
  server,
  showScope,
  actions,
}: {
  serverRef: ServerRef;
  server: ParsedServer;
  showScope: boolean;
  actions: ServerActions;
}) {
  const selected = useStore((state) => sameRef(state.selectedServer, serverRef));
  const selectServer = useStore((state) => state.selectServer);
  const invalid = useStore((state) => state.invalidForms.get(serverRef.location)?.has(serverRef.name) ?? false);
  const changed = useStore((state) => draftStatus(state).changed.get(serverRef.location)?.has(serverRef.name) ?? false);
  const disabled = useStore((state) => isDisabled(state, serverRef));
  const overridden = useStore((state) => overridersOf(state, serverRef).length > 0);

  return (
    <li>
      <ServerContextMenu serverRef={serverRef} server={server} actions={actions}>
        <button
          type="button"
          onClick={() => selectServer(serverRef)}
          aria-current={selected || undefined}
          className={cn(
            "flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left",
            selected ? "bg-primary text-primary-foreground" : "hover:bg-foreground/5",
          )}
        >
          <CubeIcon
            outline={selected}
            className={cn("size-8 shrink-0", !selected && "text-slate-600 dark:text-slate-300", disabled && !selected && "opacity-50")}
          />
          <div className={cn("min-w-0 flex-1", disabled && !selected && "opacity-60")}>
            <div className="flex items-center gap-2">
              <span className="truncate text-base leading-6 font-semibold">{serverRef.name}</span>
              {server.status === "ok" ? (
                <Badge
                  variant="secondary"
                  className={cn(
                    "h-[22px] px-2 text-[13px] font-normal",
                    selected ? "bg-primary-foreground/20 text-primary-foreground" : "bg-foreground/[0.07] text-foreground/80",
                  )}
                >
                  {serverKind(server.config)}
                </Badge>
              ) : (
                <Badge variant="destructive">エラー</Badge>
              )}
              {showScope && (
                <Badge variant="outline" className={cn(selected && "border-primary-foreground/50 text-primary-foreground")}>
                  {scopeLabel(locationOf(serverRef.location))}
                </Badge>
              )}
              {changed && !invalid && (
                <span className="size-2 shrink-0 rounded-full bg-amber-500" role="img" aria-label="未保存" />
              )}
              {invalid && <Badge variant="destructive">入力エラー</Badge>}
              {overridden && (
                <span title="より優先されるスコープの同じ名前のサーバーに上書きされています" className="flex shrink-0">
                  <Layers
                    className={cn("size-3.5", selected ? "text-primary-foreground/80" : "text-muted-foreground")}
                    role="img"
                    aria-label="上書きされています"
                  />
                </span>
              )}
            </div>
            <div
              className={cn(
                "truncate text-[13px] leading-5",
                selected ? "text-primary-foreground/70" : "text-muted-foreground",
              )}
            >
              {serverSummary(server)}
            </div>
          </div>
          <span
            className={cn("size-2.5 shrink-0 rounded-full", disabled ? "bg-zinc-400" : "bg-green-500")}
            role="img"
            aria-label={disabled ? "無効" : "有効"}
          />
        </button>
      </ServerContextMenu>
    </li>
  );
}
