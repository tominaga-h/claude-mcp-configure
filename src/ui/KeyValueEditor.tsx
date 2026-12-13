import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { KeyValueRow } from "@/core/form";
import { cn } from "@/lib/utils";
import { FieldError } from "./FieldError";
import { FIELD_INPUT, insertAfter, RowButtons } from "./RowButtons";

/**
 * env / headers のキーと値の組を編集する（F-70 の伏せ字つき）。
 * 伏せているあいだも値は入力欄で書き換えられ、文字は表示しない。値の欄の目のアイコンで、組全体の表示を切り替える。
 */
export function KeyValueEditor({
  label,
  rows = [],
  errors = {},
  revealed,
  onToggleReveal,
  onChange,
}: {
  label: string;
  rows?: readonly KeyValueRow[];
  errors?: Readonly<Record<number, string>>;
  revealed: boolean;
  onToggleReveal: () => void;
  onChange: (rows: KeyValueRow[]) => void;
}) {
  const update = (index: number, row: Partial<KeyValueRow>) =>
    onChange(rows.map((current, i) => (i === index ? { ...current, ...row } : current)));
  const empty: KeyValueRow = { key: "", value: "" };

  if (rows.length === 0)
    return <RowButtons onInsert={() => onChange([empty])} insertLabel={`${label} を追加`} />;
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row, index) => (
        <div key={index} className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Input
              value={row.key}
              onChange={(event) => update(index, { key: event.target.value })}
              aria-label={`${label} のキー ${index + 1}`}
              aria-invalid={errors[index] !== undefined || undefined}
              placeholder="キー"
              className={cn(FIELD_INPUT, "min-w-0 flex-[2]")}
            />
            <div className="relative min-w-0 flex-[3]">
              <Input
                type={revealed ? "text" : "password"}
                autoComplete="off"
                value={row.value}
                onChange={(event) => update(index, { value: event.target.value })}
                aria-label={`${row.key || label} の値`}
                placeholder="値"
                className={cn(FIELD_INPUT, "pr-8")}
              />
              <button
                type="button"
                onClick={onToggleReveal}
                aria-pressed={revealed}
                aria-label={revealed ? `${label} の値を隠す` : `${label} の値を表示`}
                title={revealed ? `${label} の値を隠す` : `${label} の値を表示`}
                className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
              >
                {revealed ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
              </button>
            </div>
            <RowButtons
              onInsert={() => onChange(insertAfter(rows, index, empty))}
              onRemove={() => onChange(rows.filter((_, i) => i !== index))}
              insertLabel={`${label} の ${index + 1} 行目の後に追加`}
              removeLabel={`${label} の ${index + 1} 行目を消す`}
            />
          </div>
          <FieldError message={errors[index]} />
        </div>
      ))}
    </div>
  );
}
