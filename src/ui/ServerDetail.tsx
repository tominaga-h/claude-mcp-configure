import type { ReactNode } from "react";
import { Box, CircleAlert, Eye, EyeOff, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { ParsedServer } from "@/core/model";
import { isRemote, MASK, previewLines, serverKind, type ServerKind } from "@/core/view";
import { selectedServers, useStore } from "@/state/store";
import { JsonPreview } from "./JsonPreview";

const KINDS: readonly ServerKind[] = ["stdio", "http", "sse"];

export function ServerDetail() {
  const servers = useStore(selectedServers);
  const name = useStore((state) => state.selectedServer);
  const path = useStore((state) => (state.load.status === "ready" ? state.load.path : ""));
  const revealed = useStore((state) => name !== null && state.revealed.has(name));
  const toggleReveal = useStore((state) => state.toggleReveal);
  const server = name === null ? undefined : servers.get(name);

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <div className="flex justify-end gap-2 p-3">
        <Button variant="outline" disabled>
          元に戻す
        </Button>
        <Button disabled>保存</Button>
      </div>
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
              <div className="flex min-w-0 flex-col items-start gap-1">
                <h1 className="max-w-full truncate text-2xl font-semibold">{name}</h1>
                <Badge variant="secondary">グローバル</Badge>
              </div>
            </header>
            {server.status === "ok" ? (
              <ServerForm server={server} revealed={revealed} onToggleReveal={() => toggleReveal(name)} />
            ) : (
              <Problems problems={server.problems} />
            )}
            <JsonPreview fileName={fileName(path)} lines={previewLines(name, server, { mask: !revealed })} />
          </div>
        )}
      </div>
    </main>
  );
}

type OkServer = Extract<ParsedServer, { status: "ok" }>;

function ServerForm({
  server: { config, unknownKeys },
  revealed,
  onToggleReveal,
}: {
  server: OkServer;
  revealed: boolean;
  onToggleReveal: () => void;
}) {
  return (
    <>
      <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-x-4 gap-y-3">
        <FieldLabel htmlFor="server-enabled">有効</FieldLabel>
        <div className="flex h-8 items-center">
          <Switch id="server-enabled" checked disabled />
        </div>

        <FieldLabel htmlFor="server-kind">種類</FieldLabel>
        <Select value={serverKind(config)} disabled>
          <SelectTrigger id="server-kind" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {KINDS.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {kind}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {isRemote(config) ? (
          <>
            <FieldLabel htmlFor="server-url">url</FieldLabel>
            <Input id="server-url" readOnly value={config.url} className="font-mono" />
            <Secrets label="headers" record={config.headers} revealed={revealed} onToggle={onToggleReveal} />
          </>
        ) : (
          <>
            <FieldLabel htmlFor="server-command">command</FieldLabel>
            <Input id="server-command" readOnly value={config.command} className="font-mono" />
            <FieldLabel>args</FieldLabel>
            <List empty={!config.args?.length}>
              {config.args?.map((arg, index) => (
                <Input key={index} readOnly value={arg} aria-label={`args ${index + 1}`} className="font-mono" />
              ))}
            </List>
            <Secrets label="env" record={config.env} revealed={revealed} onToggle={onToggleReveal} />
          </>
        )}
      </div>
      {unknownKeys.length > 0 && (
        <div
          role="note"
          className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="flex min-w-0 flex-col gap-1">
            <p>フォームで扱わないキーがあります。値はそのまま残り、保存しても変わりません。</p>
            <p className="font-mono text-xs break-all">{unknownKeys.map(([key]) => key).join(", ")}</p>
          </div>
        </div>
      )}
    </>
  );
}

function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return (
    <Label htmlFor={htmlFor} className="h-8">
      {children}
    </Label>
  );
}

function List({ empty, children }: { empty: boolean; children: ReactNode }) {
  if (empty) return <span className="flex h-8 items-center text-muted-foreground">なし</span>;
  return <div className="flex flex-col gap-2">{children}</div>;
}

function Secrets({
  label,
  record,
  revealed,
  onToggle,
}: {
  label: string;
  record: Record<string, string> | undefined;
  revealed: boolean;
  onToggle: () => void;
}) {
  const entries = Object.entries(record ?? {});
  return (
    <>
      <div className="flex h-8 items-center gap-1">
        <FieldLabel>{label}</FieldLabel>
        {entries.length > 0 && (
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onToggle}
            aria-pressed={revealed}
            aria-label={revealed ? `${label} の値を隠す` : `${label} の値を表示`}
          >
            {revealed ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        )}
      </div>
      <List empty={entries.length === 0}>
        {entries.map(([key, value]) => (
          <div key={key} className="flex gap-2">
            <Input readOnly value={key} aria-label={`${label} のキー`} className="w-2/5 font-mono" />
            <Input
              readOnly
              value={revealed ? value : MASK}
              aria-label={`${key} の値`}
              className="flex-1 font-mono"
            />
          </div>
        ))}
      </List>
    </>
  );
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
