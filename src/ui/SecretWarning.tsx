import { TriangleAlert } from "lucide-react";
import type { LiteralSecret } from "@/core/secrets";

/** `.mcp.json` に値がそのまま書かれた env / headers があるときの警告（F-71）。保存は止めない。 */
export function SecretWarning({ secrets }: { secrets: readonly LiteralSecret[] }) {
  if (secrets.length === 0) return null;
  return (
    <div
      role="note"
      className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-col gap-1">
        <p>
          リポジトリにコミットされるファイルです。<code className="font-mono">{"${VAR}"}</code> での参照を推奨します。
        </p>
        <p className="font-mono text-xs break-all">{secrets.map(({ field, key }) => `${field}.${key}`).join(", ")}</p>
      </div>
    </div>
  );
}
