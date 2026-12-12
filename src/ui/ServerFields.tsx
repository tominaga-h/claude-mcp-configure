import { useId, type ReactNode } from "react";
import { Eye, EyeOff, Minus, Plus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { changeKind, isRemoteForm, type FormConfig, type KeyValueRow, type ServerForm } from "@/core/form";
import type { FieldErrors } from "@/core/validate";
import type { ServerKind } from "@/core/view";
import { FieldError } from "./FieldError";
import { KeyValueEditor } from "./KeyValueEditor";

const KINDS: readonly ServerKind[] = ["stdio", "http", "sse"];

/** サーバー 1 件のフォーム。詳細画面と追加シートで使う。値の変更はすべて onChange に渡す。 */
export function ServerFields({
  form,
  errors,
  revealed,
  onToggleReveal,
  onChange,
  leading,
}: {
  form: ServerForm;
  errors: FieldErrors;
  revealed: boolean;
  onToggleReveal: () => void;
  onChange: (form: ServerForm) => void;
  /** 名前の前に並べる行（詳細画面の「有効」など）。 */
  leading?: ReactNode;
}) {
  const id = useId();
  const { config } = form;
  const setConfig = (next: FormConfig) => onChange({ ...form, config: next });
  const secrets = (label: string, rows: readonly KeyValueRow[] | undefined, set: (rows: KeyValueRow[]) => void) => (
    <>
      <div className="flex h-8 items-center gap-1">
        <FieldLabel>{label}</FieldLabel>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onToggleReveal}
          aria-pressed={revealed}
          aria-label={revealed ? `${label} の値を隠す` : `${label} の値を表示`}
        >
          {revealed ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </Button>
      </div>
      <KeyValueEditor label={label} rows={rows} errors={errors.keys} revealed={revealed} onChange={set} />
    </>
  );

  return (
    <>
      <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-x-4 gap-y-3">
        {leading}

        <FieldLabel htmlFor={`${id}-name`}>名前</FieldLabel>
        <Field error={errors.name}>
          <Input
            id={`${id}-name`}
            value={form.name}
            onChange={(event) => onChange({ ...form, name: event.target.value })}
            aria-invalid={errors.name !== undefined || undefined}
            className="font-mono"
          />
        </Field>

        <FieldLabel htmlFor={`${id}-kind`}>種類</FieldLabel>
        <Select
          value={config.type ?? "stdio"}
          onValueChange={(kind) => setConfig(changeKind(config, kind as ServerKind))}
        >
          <SelectTrigger id={`${id}-kind`} className="w-full">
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

        {isRemoteForm(config) ? (
          <>
            <FieldLabel htmlFor={`${id}-url`}>url</FieldLabel>
            <Field error={errors.url}>
              <Input
                id={`${id}-url`}
                value={config.url}
                onChange={(event) => setConfig({ ...config, url: event.target.value })}
                aria-invalid={errors.url !== undefined || undefined}
                placeholder="https://"
                className="font-mono"
              />
            </Field>
            {secrets("headers", config.headers, (headers) => setConfig({ ...config, headers }))}
          </>
        ) : (
          <>
            <FieldLabel htmlFor={`${id}-command`}>command</FieldLabel>
            <Field error={errors.command}>
              <Input
                id={`${id}-command`}
                value={config.command}
                onChange={(event) => setConfig({ ...config, command: event.target.value })}
                aria-invalid={errors.command !== undefined || undefined}
                className="font-mono"
              />
            </Field>
            <FieldLabel>args</FieldLabel>
            <ArgsEditor args={config.args ?? []} onChange={(args) => setConfig({ ...config, args })} />
            {secrets("env", config.env, (env) => setConfig({ ...config, env }))}
          </>
        )}
      </div>
      {form.unknownKeys.length > 0 && (
        <div
          role="note"
          className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="flex min-w-0 flex-col gap-1">
            <p>フォームで扱わないキーがあります。値はそのまま残り、保存しても変わりません。</p>
            <p className="font-mono text-xs break-all">{form.unknownKeys.map(([key]) => key).join(", ")}</p>
          </div>
        </div>
      )}
    </>
  );
}

export function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return (
    <Label htmlFor={htmlFor} className="h-8">
      {children}
    </Label>
  );
}

function Field({ error, children }: { error: string | undefined; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      {children}
      <FieldError message={error} />
    </div>
  );
}

function ArgsEditor({ args, onChange }: { args: readonly string[]; onChange: (args: string[]) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {args.map((arg, index) => (
        <div key={index} className="flex gap-2">
          <Input
            value={arg}
            onChange={(event) => onChange(args.map((current, i) => (i === index ? event.target.value : current)))}
            aria-label={`args ${index + 1}`}
            className="flex-1 font-mono"
          />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onChange(args.filter((_, i) => i !== index))}
            aria-label={`args の ${index + 1} 行目を消す`}
          >
            <Minus aria-hidden />
          </Button>
        </div>
      ))}
      <Button variant="outline" size="sm" className="self-start" onClick={() => onChange([...args, ""])}>
        <Plus aria-hidden />
        args を追加
      </Button>
    </div>
  );
}
