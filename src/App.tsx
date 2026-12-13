import { useEffect } from "react";
import { loadProjects } from "@/state/projects";
import { useStore } from "@/state/store";
import { ConflictDialog } from "@/ui/ConflictDialog";
import { ExternalChangeBanner } from "@/ui/ExternalChangeBanner";
import { QuitGuard } from "@/ui/QuitGuard";
import { ServerDetail } from "@/ui/ServerDetail";
import { ServerList } from "@/ui/ServerList";
import { SettingsDialog } from "@/ui/SettingsDialog";
import { Sidebar } from "@/ui/Sidebar";

export default function App() {
  const load = useStore((state) => state.load);
  const loadClaudeJson = useStore((state) => state.loadClaudeJson);

  useEffect(() => {
    void loadClaudeJson().then(loadProjects);
  }, [loadClaudeJson]);

  return (
    <div className="flex h-screen text-sm text-foreground">
      <Sidebar />
      {load.status === "ready" ? (
        <>
          <ServerList />
          <ServerDetail />
        </>
      ) : (
        <main className="flex flex-1 items-center justify-center border-l bg-background p-6">
          {load.status === "loading" ? (
            <p className="text-muted-foreground">読み込み中…</p>
          ) : (
            <div role="alert" className="flex max-w-lg flex-col gap-2">
              <p className="font-medium">~/.claude.json を読み込めませんでした</p>
              <p className="font-mono text-xs break-all text-muted-foreground">{load.message}</p>
            </div>
          )}
        </main>
      )}
      <ExternalChangeBanner />
      <ConflictDialog />
      <SettingsDialog />
      <QuitGuard />
    </div>
  );
}
