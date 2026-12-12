import { useState, type ComponentProps, type ReactNode } from "react";
import { Folder, Globe, Plus, TriangleAlert } from "lucide-react";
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
    // 上の余白に信号ボタンが重なる。余白をつかんでウィンドウを動かせる（行のボタンの上では動かない）
    <aside data-tauri-drag-region className="flex w-64 shrink-0 flex-col gap-4 px-3 pt-13 pb-3">
      <SidebarItem
        icon={<Globe className="size-6 text-primary" aria-hidden />}
        selected={global}
        onSelect={() => selectScope({ kind: "global" })}
        unsaved={unsaved}
        count={globalCount}
      >
        <span className="flex-1">グローバル</span>
      </SidebarItem>
      <div className="flex min-h-0 flex-1 flex-col gap-1">
        <div className="flex items-center justify-between pl-3 text-xs font-semibold text-muted-foreground">
          <span>プロジェクト</span>
          <Button
            variant="ghost"
            size="icon-xs"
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
            icon={<Folder className="size-6 fill-current text-primary/80" aria-hidden />}
            selected={selected}
            onSelect={() => selectScope({ kind: "project", project: path })}
            unsaved={unsaved}
            count={count}
          >
            {/* 別表記のある 2 行は同じ文字に見えるので、切り詰めずに末尾まで見せ、表記のバッジで見分ける */}
            <span className={cn("min-w-0 flex-1", variant ? "break-all" : "truncate")} title={path}>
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
        "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left",
        selected ? "bg-primary/15 font-medium" : "hover:bg-foreground/5",
      )}
    >
      {icon}
      {children}
      {unsaved && <span className="size-2 shrink-0 rounded-full bg-amber-500" role="img" aria-label="未保存の変更あり" />}
      {count !== null && (
        <Badge
          variant={selected ? "default" : "secondary"}
          className={cn("min-w-5 px-1.5 tabular-nums", !selected && "bg-foreground/10")}
          aria-label={`${count} 件`}
        >
          {count}
        </Badge>
      )}
    </button>
  );
}
