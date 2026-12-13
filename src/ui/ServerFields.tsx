import { useId, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { changeKind, isRemoteForm, type FormConfig, type KeyValueRow, type ServerForm } from "@/core/form";
import type { FieldErrors } from "@/core/validate";
import type { ServerKind } from "@/core/view";
import { cn } from "@/lib/utils";
import { FieldError } from "./FieldError";
import { KeyValueEditor } from "./KeyValueEditor";
import { FIELD_INPUT, insertAfter, RowButtons } from "./RowButtons";

const KINDS: readonly ServerKind[] = ["stdio", "http", "sse"];

/**
 * サーバー 1 件のフォーム。詳細画面と追加シートで使う。値の変更はすべて onChange に渡す。
 * 名前は詳細画面では見出しで変えるので、ここには持たない（追加シートは NameField を leading に渡す）。
 */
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
  /** 種類の前に並べる行（詳細画面の「有効」、追加シートの「名前」）。 */
  leading?: ReactNode;
}) {
  const id = useId();
  const { config } = form;
  const setConfig = (next: FormConfig) => onChange({ ...form, config: next });
  const secrets = (label: string, rows: readonly KeyValueRow[] | undefined, set: (rows: KeyValueRow[]) => void) => (
    <>
      <FieldLabel>{label}</FieldLabel>
      <KeyValueEditor
        label={label}
        rows={rows}
        errors={errors.keys}
        revealed={revealed}
        onToggleReveal={onToggleReveal}
        onChange={set}
      />
    </>
  );

  return (
    <>
      <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-3">
        {leading}

        <FieldLabel htmlFor={`${id}-kind`}>種類</FieldLabel>
        <Select
          value={config.type ?? "stdio"}
          onValueChange={(kind) => setConfig(changeKind(config, kind as ServerKind))}
        >
          <SelectTrigger id={`${id}-kind`} className="h-[34px]! w-full text-sm">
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
                className={FIELD_INPUT}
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
                className={FIELD_INPUT}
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
    <Label htmlFor={htmlFor} className="h-[34px] text-[15px] font-normal">
      {children}
    </Label>
  );
}

/** 追加シートの「名前」の行。詳細画面では見出しをクリックして名前を変える。 */
export function NameField({
  form,
  errors,
  onChange,
}: {
  form: ServerForm;
  errors: FieldErrors;
  onChange: (form: ServerForm) => void;
}) {
  const id = useId();
  return (
    <>
      <FieldLabel htmlFor={`${id}-name`}>名前</FieldLabel>
      <Field error={errors.name}>
        <Input
          id={`${id}-name`}
          value={form.name}
          onChange={(event) => onChange({ ...form, name: event.target.value })}
          aria-invalid={errors.name !== undefined || undefined}
          className={FIELD_INPUT}
        />
      </Field>
    </>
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
  if (args.length === 0)
    return <RowButtons onInsert={() => onChange([""])} insertLabel="args を追加" />;
  return (
    <div className="flex flex-col gap-2">
      {args.map((arg, index) => (
        <div key={index} className="flex items-center gap-2">
          <Input
            value={arg}
            onChange={(event) => onChange(args.map((current, i) => (i === index ? event.target.value : current)))}
            aria-label={`args ${index + 1}`}
            className={cn(FIELD_INPUT, "flex-1")}
          />
          <RowButtons
            onInsert={() => onChange(insertAfter(args, index, ""))}
            onRemove={() => onChange(args.filter((_, i) => i !== index))}
            insertLabel={`args の ${index + 1} 行目の後に追加`}
            removeLabel={`args の ${index + 1} 行目を消す`}
          />
        </div>
      ))}
    </div>
  );
}
