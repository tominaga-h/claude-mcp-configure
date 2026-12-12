import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { KeyValueRow } from "@/core/form";
import { FieldError } from "./FieldError";

/**
 * env / headers のキーと値の組を編集する（F-70 の伏せ字つき）。
 * 伏せているあいだも値は入力欄で書き換えられ、文字は表示しない。
 */
export function KeyValueEditor({
  label,
  rows = [],
  errors = {},
  revealed,
  onChange,
}: {
  label: string;
  rows?: readonly KeyValueRow[];
  errors?: Readonly<Record<number, string>>;
  revealed: boolean;
  onChange: (rows: KeyValueRow[]) => void;
}) {
  const update = (index: number, row: Partial<KeyValueRow>) =>
    onChange(rows.map((current, i) => (i === index ? { ...current, ...row } : current)));

  return (
    <div className="flex flex-col gap-2">
      {rows.map((row, index) => (
        <div key={index} className="flex flex-col gap-1">
          <div className="flex gap-2">
            <Input
              value={row.key}
              onChange={(event) => update(index, { key: event.target.value })}
              aria-label={`${label} のキー ${index + 1}`}
              aria-invalid={errors[index] !== undefined || undefined}
              placeholder="キー"
              className="w-2/5 font-mono"
            />
            <Input
              type={revealed ? "text" : "password"}
              autoComplete="off"
              value={row.value}
              onChange={(event) => update(index, { value: event.target.value })}
              aria-label={`${row.key || label} の値`}
              placeholder="値"
              className="flex-1 font-mono"
            />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
              aria-label={`${label} の ${index + 1} 行目を消す`}
            >
              <Minus aria-hidden />
            </Button>
          </div>
          <FieldError message={errors[index]} />
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => onChange([...rows, { key: "", value: "" }])}
      >
        <Plus aria-hidden />
        {label} を追加
      </Button>
    </div>
  );
}
