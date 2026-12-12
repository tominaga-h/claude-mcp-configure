import { useEffect, useState } from "react";
import { stat } from "@tauri-apps/plugin-fs";
import { formatBytes } from "@/core/format";
import { claudeJsonPath } from "@/io/paths";

type FileInfo =
  | { state: "loading" }
  | { state: "ok"; path: string; size: number }
  | { state: "error"; message: string };

function useClaudeJsonInfo(): FileInfo {
  const [info, setInfo] = useState<FileInfo>({ state: "loading" });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const path = await claudeJsonPath();
        const s = await stat(path);
        if (!cancelled) setInfo({ state: "ok", path, size: s.size });
      } catch (e) {
        if (!cancelled) setInfo({ state: "error", message: String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return info;
}

export default function App() {
  const info = useClaudeJsonInfo();

  return (
    <div className="flex h-screen bg-background text-foreground text-sm">
      {/* サイドバー（スコープ一覧） */}
      <aside className="flex w-60 shrink-0 flex-col border-r bg-muted/40 p-3">
        <div className="rounded-md bg-accent px-3 py-2 font-medium">グローバル</div>
        <div className="mt-6 px-3 text-xs text-muted-foreground">プロジェクト</div>
      </aside>

      {/* サーバー一覧 */}
      <section className="flex w-80 shrink-0 flex-col border-r p-3">
        <div className="text-muted-foreground">サーバー一覧（Task 5 で実装）</div>
      </section>

      {/* 詳細 */}
      <main className="flex min-w-0 flex-1 flex-col p-6">
        <div className="text-muted-foreground">詳細（Task 5 で実装）</div>
        <div className="mt-auto text-xs text-muted-foreground" data-testid="claude-json-info">
          {info.state === "loading" && "~/.claude.json を確認中…"}
          {info.state === "ok" && `${info.path}: ${formatBytes(info.size)}`}
          {info.state === "error" && `~/.claude.json を読めません: ${info.message}`}
        </div>
      </main>
    </div>
  );
}
