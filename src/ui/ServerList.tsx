import { useMemo, useState } from "react";
import { CircleAlert, Layers, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { locationOf, refKey, sameRef, type ServerRef } from "@/core/location";
import type { ParsedServer } from "@/core/model";
import { matchesQuery, scopeLabel, serverKind, serverSummary } from "@/core/view";
import { cn } from "@/lib/utils";
import { draftStatus, isDisabled, overridersOf, scopeServers, useStore } from "@/state/store";
import { AddServerSheet } from "./AddServerSheet";
import { CubeIcon } from "./CubeIcon";
import { ServerContextMenu, useServerActions, type ServerActions } from "./ServerContextMenu";

export function ServerList() {
  const servers = useStore(scopeServers);
  const query = useStore((state) => state.query);
  const setQuery = useStore((state) => state.setQuery);
  const visible = useMemo(
    () => servers.filter(({ ref, server }) => matchesQuery(ref.name, server, query)),
    [servers, query],
  );
  const project = useStore((state) => (state.selection.kind === "project" ? state.selection.project : null));
  const [adding, setAdding] = useState(false);
  const [dialogs, actions] = useServerActions();

  return (
    <section className="flex w-80 shrink-0 flex-col border-x bg-background">
      <div data-tauri-drag-region="deep" className="flex h-13 shrink-0 items-center gap-2 border-b px-3">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="サーバーを検索"
            aria-label="サーバーを検索"
            className="border-transparent pl-8"
          />
        </div>
        <Button variant="outline" onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          追加
        </Button>
        <AddServerSheet open={adding} onOpenChange={setAdding} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {project !== null && <McpJsonNotice />}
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
            "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left",
            selected ? "bg-primary text-primary-foreground" : "hover:bg-muted",
          )}
        >
          <CubeIcon
            className={cn("size-8 shrink-0", !selected && "text-zinc-700 dark:text-zinc-300", disabled && !selected && "opacity-50")}
          />
          <div className={cn("min-w-0 flex-1", disabled && !selected && "opacity-60")}>
            <div className="flex items-center gap-2">
              <span className="truncate text-[15px] font-semibold">{serverRef.name}</span>
              {server.status === "ok" ? (
                <Badge variant="secondary" className={cn(selected && "bg-primary-foreground/20 text-primary-foreground")}>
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
                "truncate text-xs",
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
