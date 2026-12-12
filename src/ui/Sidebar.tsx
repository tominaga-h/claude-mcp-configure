import { Globe } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { draftStatus, useStore } from "@/state/store";

export function Sidebar() {
  const globalCount = useStore((state) =>
    state.load.status === "ready" ? state.working.size : null,
  );
  const { unsaved } = useStore(draftStatus);

  return (
    <aside className="flex w-60 shrink-0 flex-col gap-6 border-r bg-muted/40 p-3">
      <div
        aria-current="page"
        className="flex items-center gap-3 rounded-lg bg-accent px-3 py-2 font-medium text-accent-foreground"
      >
        <Globe className="size-5 text-primary" aria-hidden />
        <span className="flex-1">グローバル</span>
        {unsaved && (
          <span className="size-2 rounded-full bg-amber-500" role="img" aria-label="未保存の変更あり" />
        )}
        {globalCount !== null && <Badge aria-label={`${globalCount} 件`}>{globalCount}</Badge>}
      </div>
      <div className="px-3 text-xs text-muted-foreground">プロジェクト</div>
    </aside>
  );
}
