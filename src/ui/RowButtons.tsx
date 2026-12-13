import { CircleMinus, CirclePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** フォームの入力欄の大きさと書体。 */
export const FIELD_INPUT = "h-[34px] rounded-lg font-mono";

/** 行の右に並べる ⊕ ⊖。⊕ はその行の後ろに 1 行足し、⊖ はその行を消す。 */
export function RowButtons({
  onInsert,
  onRemove,
  insertLabel,
  removeLabel,
}: {
  onInsert: () => void;
  onRemove?: () => void;
  insertLabel: string;
  removeLabel?: string;
}) {
  const icon = "size-5 text-muted-foreground";
  return (
    <div className={cn("flex h-[34px] shrink-0 items-center", onRemove && "w-[60px]")}>
      <Button variant="ghost" size="icon-sm" className="rounded-full" onClick={onInsert} aria-label={insertLabel}>
        <CirclePlus className={icon} strokeWidth={1.5} aria-hidden />
      </Button>
      {onRemove && (
        <Button variant="ghost" size="icon-sm" className="rounded-full" onClick={onRemove} aria-label={removeLabel}>
          <CircleMinus className={icon} strokeWidth={1.5} aria-hidden />
        </Button>
      )}
    </div>
  );
}

/** 列の index の後ろに item を差し込む。 */
export function insertAfter<T>(items: readonly T[], index: number, item: T): T[] {
  return [...items.slice(0, index + 1), item, ...items.slice(index + 1)];
}

