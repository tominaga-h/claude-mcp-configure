import { useMemo, useState } from "react";
import { Box, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ParsedServer, ServerName } from "@/core/model";
import { filterServers, serverKind, serverSummary } from "@/core/view";
import { cn } from "@/lib/utils";
import { draftStatus, selectedServers, useStore } from "@/state/store";
import { AddServerSheet } from "./AddServerSheet";

export function ServerList() {
  const servers = useStore(selectedServers);
  const query = useStore((state) => state.query);
  const setQuery = useStore((state) => state.setQuery);
  const visible = useMemo(() => filterServers(servers, query), [servers, query]);
  const { changed } = useStore(draftStatus);
  const invalidForms = useStore((state) => state.invalidForms);
  const [adding, setAdding] = useState(false);
  const global = useStore((state) => state.selection.kind === "global");

  return (
    <section className="flex w-80 shrink-0 flex-col border-r">
      <div className="flex items-center gap-2 p-3">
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
            className="pl-8"
          />
        </div>
        <Button variant="outline" disabled={!global} onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          追加
        </Button>
        <AddServerSheet open={adding} onOpenChange={setAdding} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {visible.length === 0 ? (
          <p className="px-3 py-6 text-center text-muted-foreground">
            {servers.size === 0 ? "サーバーがありません" : "一致するサーバーがありません"}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {visible.map(([name, server]) => (
              <ServerRow
                key={name}
                name={name}
                server={server}
                mark={invalidForms.has(name) ? "invalid" : changed.has(name) ? "changed" : undefined}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** changed は未保存の変更、invalid は入力チェックに通っていない入力があること。 */
type RowMark = "changed" | "invalid" | undefined;

function ServerRow({ name, server, mark }: { name: ServerName; server: ParsedServer; mark: RowMark }) {
  const selected = useStore((state) => state.selectedServer === name);
  const selectServer = useStore((state) => state.selectServer);

  return (
    <li>
      <button
        type="button"
        onClick={() => selectServer(name)}
        aria-current={selected || undefined}
        className={cn(
          "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left",
          selected ? "bg-primary text-primary-foreground" : "hover:bg-muted",
        )}
      >
        <Box className="size-6 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{name}</span>
            {server.status === "ok" ? (
              <Badge variant="secondary">{serverKind(server.config)}</Badge>
            ) : (
              <Badge variant="destructive">エラー</Badge>
            )}
            {mark === "changed" && (
              <span className="size-2 shrink-0 rounded-full bg-amber-500" role="img" aria-label="未保存" />
            )}
            {mark === "invalid" && <Badge variant="destructive">入力エラー</Badge>}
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
        <span className="size-2.5 shrink-0 rounded-full bg-green-500" role="img" aria-label="有効" />
      </button>
    </li>
  );
}
