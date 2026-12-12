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
import { hasErrors, validateServer } from "@/core/validate";
import { serverKind, serverSummary } from "@/core/view";
import { USER } from "@/core/location";
import { serversAt, useStore } from "@/state/store";
import { FieldError } from "./FieldError";
import { ServerFields } from "./ServerFields";

/** 「＋ 追加」のシート（F-10, F-11）。グローバルを選んでいるあいだは、保存先はグローバルに決まっている。 */
export function AddServerSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const close = () => onOpenChange(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>サーバーを追加</DialogTitle>
          <DialogDescription>保存先: グローバル（~/.claude.json の mcpServers）。保存するまでファイルには書きません。</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="form">
          <TabsList>
            <TabsTrigger value="form">フォーム</TabsTrigger>
            <TabsTrigger value="paste">JSON 貼り付け</TabsTrigger>
          </TabsList>
          <TabsContent value="form" className="flex flex-col gap-4 pt-2">
            <FormTab onAdded={close} />
          </TabsContent>
          <TabsContent value="paste" className="flex flex-col gap-4 pt-2">
            <PasteTab onAdded={close} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

const NEW_SERVER: ServerForm = { name: "", config: { type: "stdio", command: "" }, unknownKeys: [] };

function FormTab({ onAdded }: { onAdded: () => void }) {
  const working = useStore((state) => serversAt(state, USER));
  const addServers = useStore((state) => state.addServers);
  const [form, setForm] = useState(NEW_SERVER);
  const [revealed, setRevealed] = useState(false);
  // 空のフォームにいきなりエラーを並べないよう、追加を押すまではエラーを出さない
  const [submitted, setSubmitted] = useState(false);
  const errors = useMemo(
    () => validateServer(form.name, form.config, new Set(working.keys())),
    [form, working],
  );

  const add = () => {
    setSubmitted(true);
    if (hasErrors(errors)) return;
    addServers(USER, [fromForm(form)]);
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
      <Footer>
        <Button onClick={add} disabled={submitted && hasErrors(errors)}>
          追加
        </Button>
      </Footer>
    </>
  );
}

function PasteTab({ onAdded }: { onAdded: () => void }) {
  const working = useStore((state) => serversAt(state, USER));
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
            addServers(USER, add);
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
  onDecide,
  suggestName,
}: {
  server: PastedServer;
  decision: PasteDecision;
  error: string | undefined;
  needsName: boolean;
  exists: boolean;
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
