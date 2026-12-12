import { useMemo, useState, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { fromForm, type ServerForm } from "@/core/form";
import {
  defaultDecision,
  parsePastedServers,
  resolvePaste,
  uniqueName,
  type PasteDecision,
  type PastedServer,
} from "@/core/paste";
import { locationKey, locationOf, type LocationKey } from "@/core/location";
import type { ProjectPath } from "@/core/model";
import { abbreviateHome } from "@/core/projects";
import { fileOf } from "@/core/save";
import { literalSecrets, type LiteralSecret } from "@/core/secrets";
import { hasErrors, validateServer } from "@/core/validate";
import { serverKind, serverSummary } from "@/core/view";
import { fileLabel, scopeLocations, serversAt, useStore, type State } from "@/state/store";
import { FieldError } from "./FieldError";
import { SecretWarning } from "./SecretWarning";
import { ServerFields } from "./ServerFields";

/**
 * 「＋ 追加」のシート（F-10, F-11）。グローバルを選んでいるあいだは、保存先はグローバルに決まっている。
 * プロジェクトを選んでいるあいだは local と `.mcp.json` から選べ、初めは local。
 */
export function AddServerSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <AddServer onAdded={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** シートを開くたびに作り直されるので、保存先や入力は開くたびに初めに戻る。 */
function AddServer({ onAdded }: { onAdded: () => void }) {
  const selection = useStore((state) => state.selection);
  const [destination, setDestination] = useState(() => scopeLocations(selection)[0]);
  const description = useStore((state) => destinationDescription(state, destination));

  return (
    <>
      <DialogHeader>
        <DialogTitle>サーバーを追加</DialogTitle>
        <DialogDescription>{description}保存するまでファイルには書きません。</DialogDescription>
      </DialogHeader>
      {selection.kind === "project" && (
        <DestinationPicker project={selection.project} value={destination} onChange={setDestination} />
      )}
      <Tabs defaultValue="form">
        <TabsList>
          <TabsTrigger value="form">フォーム</TabsTrigger>
          <TabsTrigger value="paste">JSON 貼り付け</TabsTrigger>
        </TabsList>
        <TabsContent value="form" className="flex flex-col gap-4 pt-2">
          <FormTab destination={destination} onAdded={onAdded} />
        </TabsContent>
        <TabsContent value="paste" className="flex flex-col gap-4 pt-2">
          <PasteTab destination={destination} onAdded={onAdded} />
        </TabsContent>
      </Tabs>
    </>
  );
}

/** 保存先の選択（F-10）。`.mcp.json` を読めていないときは、書くと壊しうるので選べない。 */
function DestinationPicker({
  project,
  value,
  onChange,
}: {
  project: ProjectPath;
  value: LocationKey;
  onChange: (destination: LocationKey) => void;
}) {
  const local = locationKey({ scope: "local", project });
  const shared = locationKey({ scope: "project", project });
  const blocked = useStore((state) => mcpJsonBlocked(state, project));

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium">保存先</span>
        <Select value={value} onValueChange={(next) => onChange(next as LocationKey)}>
          <SelectTrigger className="w-80" aria-label="保存先">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={local}>local（~/.claude.json・自分だけ）</SelectItem>
            <SelectItem value={shared} disabled={blocked !== null}>
              .mcp.json（共有・リポジトリにコミットされる）
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      {blocked !== null && <p className="text-xs text-muted-foreground">.mcp.json には追加できません: {blocked}</p>}
    </div>
  );
}

/** `.mcp.json` に追加できない理由。追加できれば null。 */
function mcpJsonBlocked({ mcpFiles, dirs }: State, project: ProjectPath): string | null {
  const file = mcpFiles.get(project);
  if (file === undefined) return "読み込み中です";
  if (file.status === "unreadable") return `読み込めませんでした（${file.message}）`;
  if (file.status === "absent" && dirs.get(project) === false) return "ディレクトリが見つかりません";
  return null;
}

function destinationDescription(state: State, destination: LocationKey): string {
  if (state.load.status !== "ready") return "";
  const location = locationOf(destination);
  const file = fileLabel(state.load, fileOf(location));
  switch (location.scope) {
    case "user":
      return `保存先: グローバル（${file} の mcpServers）。`;
    case "local":
      return `保存先: ${file} の ${abbreviateHome(location.project, state.load.home)} の mcpServers（自分だけ）。`;
    case "project":
      return state.mcpFiles.get(location.project)?.status === "absent"
        ? `保存先: ${file}（まだ無いので、保存するときに作ります）。`
        : `保存先: ${file}（リポジトリにコミットされるファイル）。`;
  }
}

const NEW_SERVER: ServerForm = { name: "", config: { type: "stdio", command: "" }, unknownKeys: [] };

function FormTab({ destination, onAdded }: { destination: LocationKey; onAdded: () => void }) {
  const working = useStore((state) => serversAt(state, destination));
  const addServers = useStore((state) => state.addServers);
  const shared = locationOf(destination).scope === "project";
  const [form, setForm] = useState(NEW_SERVER);
  const [revealed, setRevealed] = useState(false);
  // 空のフォームにいきなりエラーを並べないよう、追加を押すまではエラーを出さない
  const [submitted, setSubmitted] = useState(false);
  const errors = useMemo(
    () => validateServer(form.name, form.config, new Set(working.keys())),
    [form, working],
  );

  const secrets = useMemo(() => (shared ? literalSecrets(fromForm(form)[1].config) : []), [shared, form]);

  const add = () => {
    setSubmitted(true);
    if (hasErrors(errors)) return;
    addServers(destination, [fromForm(form)]);
    onAdded();
  };

  return (
    <>
      <ServerFields
        form={form}
        errors={submitted ? errors : {}}
        revealed={revealed}
        onToggleReveal={() => setRevealed(!revealed)}
        onChange={setForm}
      />
      <SecretWarning secrets={secrets} />
      <Footer>
        <Button onClick={add} disabled={submitted && hasErrors(errors)}>
          追加
        </Button>
      </Footer>
    </>
  );
}

function PasteTab({ destination, onAdded }: { destination: LocationKey; onAdded: () => void }) {
  const working = useStore((state) => serversAt(state, destination));
  const shared = locationOf(destination).scope === "project";
  const addServers = useStore((state) => state.addServers);
  const existing = useMemo(() => new Set<string>(working.keys()), [working]);
  const [text, setText] = useState("");
  const [overrides, setOverrides] = useState<Record<number, PasteDecision>>({});
  const result = useMemo(() => (text.trim() === "" ? null : parsePastedServers(text)), [text]);
  const servers = result?.ok ? result.servers : [];
  const decisions = servers.map((server, index) => overrides[index] ?? defaultDecision(server, existing));
  const { add, errors } = resolvePaste(servers, decisions, existing);

  const decide = (index: number, decision: PasteDecision) => setOverrides({ ...overrides, [index]: decision });

  return (
    <>
      <Textarea
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setOverrides({});
        }}
        placeholder={`{"mcpServers": {"名前": {"command": "npx", "args": ["-y", "…"]}}}`}
        aria-label="貼り付ける JSON"
        className="min-h-32 font-mono text-xs"
      />
      <p className="text-xs text-muted-foreground">
        {`{"名前": {…}}`}、{`{"mcpServers": {…}}`}、設定本体だけの {`{…}`} を受け付けます。
      </p>
      {result && !result.ok && (
        <p role="alert" className="text-sm text-destructive">
          {result.message}
        </p>
      )}
      {servers.length > 0 && (
        <ul className="flex flex-col gap-2">
          {servers.map((server, index) => (
            <PastedRow
              key={index}
              server={server}
              decision={decisions[index]}
              error={errors[index]}
              needsName={result?.ok === true && result.needsName}
              exists={existing.has(server.name)}
              secrets={shared && server.status === "ok" ? literalSecrets(server.server.config) : []}
              onDecide={(decision) => decide(index, decision)}
              suggestName={() =>
                uniqueName(server.name, new Set([...existing, ...decisions.map(({ name }) => name)]))
              }
            />
          ))}
        </ul>
      )}
      <Footer>
        <Button
          disabled={add.length === 0}
          onClick={() => {
            addServers(destination, add);
            onAdded();
          }}
        >
          {add.length > 0 ? `${add.length} 件を追加` : "追加"}
        </Button>
      </Footer>
    </>
  );
}

function PastedRow({
  server,
  decision,
  error,
  needsName,
  exists,
  secrets,
  onDecide,
  suggestName,
}: {
  server: PastedServer;
  decision: PasteDecision;
  error: string | undefined;
  needsName: boolean;
  exists: boolean;
  secrets: readonly LiteralSecret[];
  onDecide: (decision: PasteDecision) => void;
  suggestName: () => string;
}) {
  if (server.status === "invalid") {
    return (
      <li className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-destructive">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="flex min-w-0 flex-col gap-1">
          <p>
            <span className="font-mono">{server.name || "（名前なし）"}</span> は追加できません
          </p>
          <ul className="list-disc pl-5 font-mono text-xs">
            {server.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      </li>
    );
  }

  const choose = (action: PasteDecision["action"]) =>
    onDecide({ action, name: action === "add" && exists ? suggestName() : server.name });

  return (
    <li className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-center gap-2">
        {decision.action === "add" ? (
          <Input
            value={decision.name}
            onChange={(event) => onDecide({ ...decision, name: event.target.value })}
            aria-label="追加する名前"
            placeholder={needsName ? "名前を入力" : undefined}
            aria-invalid={error !== undefined || undefined}
            className="flex-1 font-mono"
          />
        ) : (
          <span className="flex-1 truncate font-mono">{server.name}</span>
        )}
        <Badge variant="secondary">{serverKind(server.server.config)}</Badge>
        {!needsName && (
          <Select value={decision.action} onValueChange={(action) => choose(action as PasteDecision["action"])}>
            <SelectTrigger className="w-44" aria-label={`${server.name} の扱い`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {exists && <SelectItem value="overwrite">上書き</SelectItem>}
              <SelectItem value="add">{exists ? "名前を変えて追加" : "追加"}</SelectItem>
              <SelectItem value="skip">スキップ</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>
      {exists && decision.action === "skip" && (
        <p className="text-xs text-muted-foreground">同じ名前のサーバーがあります。上書きするか、名前を変えて追加できます。</p>
      )}
      <p className="truncate font-mono text-xs text-muted-foreground">{serverSummary(server.server)}</p>
      {decision.action !== "skip" && <SecretWarning secrets={secrets} />}
      <FieldError message={error} />
    </li>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return (
    <DialogFooter>
      <DialogClose asChild>
        <Button variant="outline">キャンセル</Button>
      </DialogClose>
      {children}
    </DialogFooter>
  );
}
