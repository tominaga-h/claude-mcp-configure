import { useEffect, useRef, useState } from "react";
import { clampPaneWidths, type PaneWidths } from "@/core/layout";
import { sidebarFillPercent, type SidebarTransparency } from "@/core/preferences";
import { onSidebarTransparencyChanged, readPaneWidths, readSidebarTransparency, writePaneWidths } from "@/io/settings";
import { loadProjects } from "@/state/projects";
import { useStore } from "@/state/store";
import { ConflictDialog } from "@/ui/ConflictDialog";
import { ExternalChangeBanner } from "@/ui/ExternalChangeBanner";
import { ResizeHandle } from "@/ui/ResizeHandle";
import { QuitGuard } from "@/ui/QuitGuard";
import { ServerDetail } from "@/ui/ServerDetail";
import { ServerList } from "@/ui/ServerList";
import { Sidebar } from "@/ui/Sidebar";

export default function App() {
  const load = useStore((state) => state.load);
  const loadClaudeJson = useStore((state) => state.loadClaudeJson);

  useEffect(() => {
    void loadClaudeJson().then(loadProjects);
  }, [loadClaudeJson]);

  const { widths, handle } = usePaneWidths();
  useSidebarTransparency();

  return (
    <div className="flex h-screen text-sm text-foreground">
      <Sidebar width={widths.sidebar} />
      <ResizeHandle label="サイドバーの幅" {...handle("sidebar")} />
      {load.status === "ready" ? (
        <>
          <ServerList width={widths.list} />
          <ResizeHandle label="サーバー一覧の幅" {...handle("list")} />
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
      <QuitGuard />
    </div>
  );
}

/** サイドバーと一覧の幅。ドラッグで変え、次に開いたときも同じにする。ウィンドウに収まらない分は描くときに削る。 */
function usePaneWidths() {
  const [stored, setStored] = useState(readPaneWidths);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  const dragStart = useRef<PaneWidths | null>(null);
  const widths = clampPaneWidths(stored, windowWidth);

  useEffect(() => {
    const resized = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, []);

  useEffect(() => writePaneWidths(stored), [stored]);

  const handle = (pane: keyof PaneWidths) => ({
    onDrag: (dx: number) => {
      // ドラッグの始めに見えていた幅から測る。収まらない分は覚えず、見えている幅のとおりにする
      dragStart.current ??= widths;
      const start = dragStart.current;
      setStored(clampPaneWidths({ ...start, [pane]: start[pane] + dx }, windowWidth));
    },
    onCommit: () => {
      dragStart.current = null;
    },
  });

  return { widths, handle };
}

/** サイドバーが重ねる色の濃さを index.css の .sidebar-surface に渡す。設定のウィンドウで変えたらすぐ反映する。 */
function useSidebarTransparency() {
  useEffect(() => {
    const apply = (value: SidebarTransparency) =>
      document.documentElement.style.setProperty("--sidebar-fill", `${sidebarFillPercent(value)}%`);
    apply(readSidebarTransparency());
    const unlisten = onSidebarTransparencyChanged(apply);
    return () => void unlisten.then((stop) => stop());
  }, []);
}
