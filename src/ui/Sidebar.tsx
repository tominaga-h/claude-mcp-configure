import { useState, type ComponentProps, type ReactNode } from "react";
import { Globe, Plus, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { abbreviateHome, type SidebarProject } from "@/core/projects";
import { cn } from "@/lib/utils";
import { unregisterProject } from "@/state/projects";
import { draftStatus, projectList, projectServerCount, scopeLocations, serversAt, useStore } from "@/state/store";
import { RegisterProjectDialog } from "./RegisterProjectDialog";

const GLOBAL = { kind: "global" } as const;

export function Sidebar() {
  const ready = useStore((state) => state.load.status === "ready");
  const global = useStore((state) => state.selection.kind === "global");
  const selectScope = useStore((state) => state.selectScope);
  const globalCount = useStore((state) =>
    state.load.status === "ready" ? scopeLocations(GLOBAL).reduce((sum, key) => sum + serversAt(state, key).size, 0) : null,
  );
  const unsaved = useStore((state) => {
    const { unsavedLocations } = draftStatus(state);
    return scopeLocations(GLOBAL).some((key) => unsavedLocations.has(key));
  });
  const projects = useStore(projectList);
  const [registering, setRegistering] = useState(false);

  return (
    // 上の帯に信号ボタンが重なる。余白をつかんでウィンドウを動かせる（行のボタンの上では動かない）
    <aside data-tauri-drag-region className="sidebar-surface flex w-[270px] shrink-0 flex-col">
      <div data-tauri-drag-region className="mx-4 h-14 shrink-0 border-b border-foreground/10" />
      <div data-tauri-drag-region className="flex min-h-0 flex-1 flex-col gap-4 px-4 pt-5 pb-3">
        <SidebarItem
          className="h-12"
          icon={<Globe className="size-[30px] text-primary" strokeWidth={1.6} aria-hidden />}
          selected={global}
          onSelect={() => selectScope({ kind: "global" })}
          unsaved={unsaved}
          count={globalCount}
        >
          <span className="flex-1 font-medium">グローバル</span>
        </SidebarItem>
        <div className="flex min-h-0 flex-1 flex-col gap-1">
          <div className="flex items-center justify-between pl-3 text-[13px] font-medium text-muted-foreground">
            <span>プロジェクト</span>
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground/70"
              disabled={!ready}
              onClick={() => setRegistering(true)}
              aria-label="プロジェクトを登録"
              title="プロジェクトを登録"
            >
              <Plus aria-hidden />
            </Button>
          </div>
          <ul className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
            {projects.map((project) => (
              <ProjectItem key={project.path} project={project} />
            ))}
          </ul>
        </div>
      </div>
      <RegisterProjectDialog open={registering} onOpenChange={setRegistering} />
    </aside>
  );
}

function ProjectItem({ project: { path, registered, variant } }: { project: SidebarProject }) {
  const home = useStore((state) => (state.load.status === "ready" ? state.load.home : ""));
  const selected = useStore((state) => state.selection.kind === "project" && state.selection.project === path);
  const selectScope = useStore((state) => state.selectScope);
  const count = useStore((state) => projectServerCount(state, path));
  const missing = useStore((state) => state.dirs.get(path) === false);
  const unsaved = useStore((state) => {
    const { unsavedLocations } = draftStatus(state);
    return scopeLocations({ kind: "project", project: path }).some((key) => unsavedLocations.has(key));
  });

  const unregister = () =>
    unregisterProject(path).catch((error: unknown) => console.error("登録を解除できませんでした", error));

  return (
    <li>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <SidebarItem
            className="h-11"
            icon={<FolderIcon />}
            selected={selected}
            onSelect={() => selectScope({ kind: "project", project: path })}
            unsaved={unsaved}
            count={count}
          >
            {/* 別表記のある 2 行は同じ文字に見えるので、表記のバッジで見分ける。パスの全体はツールチップで見せる */}
            <span className="min-w-0 flex-1 truncate" title={path}>
              {abbreviateHome(path, home)}
            </span>
            {variant && (
              <Badge
                variant="outline"
                title={`${variant} の表記のパスです。同じディレクトリが別の Unicode 表記（NFC / NFD）でも ~/.claude.json か登録にあり、キーごとに別のプロジェクトとして扱います。`}
              >
                {variant}
              </Badge>
            )}
            {missing && (
              <span title="ディレクトリが見つかりません" className="flex">
                <TriangleAlert className="size-4 text-amber-500" role="img" aria-label="ディレクトリが見つかりません" />
              </span>
            )}
          </SidebarItem>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {/* 未保存の変更を残したまま一覧から消えると、見えない下書きが保存されてしまうので、先に保存か取り消しを求める */}
          <ContextMenuItem disabled={!registered || unsaved} onSelect={() => void unregister()}>
            {!registered
              ? "登録していないプロジェクトです（local の MCP 設定があるので表示しています）"
              : unsaved
                ? "未保存の変更があります（保存するか元に戻してから解除できます）"
                : "登録を解除"}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    </li>
  );
}

/** サイドバーの 1 行。ContextMenuTrigger の asChild で包めるよう、props を button にそのまま渡す。 */
function SidebarItem({
  icon,
  selected,
  onSelect,
  unsaved,
  count,
  children,
  className,
  ...props
}: {
  icon: ReactNode;
  selected: boolean;
  onSelect: () => void;
  unsaved: boolean;
  count: number | null;
  children: ReactNode;
} & Omit<ComponentProps<"button">, "onSelect">) {
  return (
    <button
      type="button"
      {...props}
      onClick={onSelect}
      aria-current={selected ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl px-3 text-left text-[15px]",
        selected ? "bg-primary/15 dark:bg-primary/25" : "hover:bg-foreground/5",
        className,
      )}
    >
      {icon}
      {children}
      {unsaved && <span className="size-2 shrink-0 rounded-full bg-amber-500" role="img" aria-label="未保存の変更あり" />}
      {count !== null && (
        <span
          className={cn(
            "flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-[13px] tabular-nums",
            selected ? "bg-primary text-primary-foreground" : "bg-foreground/10 text-foreground/80",
          )}
          aria-label={`${count} 件`}
        >
          {count}
        </span>
      )}
    </button>
  );
}

/** macOS の Finder のような、塗りつぶした青いフォルダ。奥の面を薄くして手前の面と分ける。 */
function FolderIcon() {
  return (
    <svg viewBox="0 0 30 24" className="h-6 w-[30px] shrink-0 text-primary" fill="currentColor" aria-hidden>
      <path d="M1 3.5A2.5 2.5 0 0 1 3.5 1h7.2l3 3h12.8A2.5 2.5 0 0 1 29 6.5v14a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 1 20.5Z" opacity={0.6} />
      <rect x="1" y="7" width="28" height="16" rx="2.5" />
    </svg>
  );
}
