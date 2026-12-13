import { useState, type ComponentProps, type ReactNode } from "react";
import { Globe, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { abbreviateHome, type SidebarProject } from "@/core/projects";
import { cn } from "@/lib/utils";
import { unregisterProject } from "@/state/projects";
import { draftStatus, projectList, projectServerCount, scopeLocations, serversAt, useStore } from "@/state/store";
import { FolderIcon } from "./FolderIcon";
import { RegisterProjectDialog } from "./RegisterProjectDialog";
import { RemoveProjectDialog } from "./RemoveProjectDialog";

const GLOBAL = { kind: "global" } as const;

export function Sidebar({ width }: { width: number }) {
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
    <aside data-tauri-drag-region className="sidebar-surface flex shrink-0 flex-col" style={{ width }}>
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

function ProjectItem({ project: { path, registered, name, parent, altSpelling } }: { project: SidebarProject }) {
  const home = useStore((state) => (state.load.status === "ready" ? state.load.home : ""));
  const selected = useStore((state) => state.selection.kind === "project" && state.selection.project === path);
  const selectScope = useStore((state) => state.selectScope);
  const count = useStore((state) => projectServerCount(state, path));
  const missing = useStore((state) => state.dirs.get(path) === false);
  const unsaved = useStore((state) => {
    const { unsavedLocations } = draftStatus(state);
    return scopeLocations({ kind: "project", project: path }).some((key) => unsavedLocations.has(key));
  });

  // フォルダーが無いプロジェクトの削除はすぐ保存するので、ほかの下書きを巻き込まないよう、どこかに未保存の変更があれば止める
  const anyUnsaved = useStore((state) => draftStatus(state).unsaved);
  const [removing, setRemoving] = useState(false);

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
            {/* 名前はフォルダー名だけ。パスの全体はツールチップで見せ、見分けや注意は 2 行目に添える */}
            <span className="flex min-w-0 flex-1 flex-col leading-tight" title={abbreviateHome(path, home)}>
              <span className="truncate">{name}</span>
              {(parent || altSpelling || missing) && (
                <span className="truncate text-xs text-muted-foreground">
                  {[
                    parent,
                    altSpelling && (
                      <span
                        key="alt"
                        title="同じフォルダーが、濁点などの文字の表し方（NFC と NFD）だけが違う 2 つのパスで ~/.claude.json に入っています。Claude Code はキーごとに別のプロジェクトとして扱うので、ここでも別の行にしています。こちらはふだんと違う表し方（NFD）のほうです。"
                      >
                        別表記（NFD）
                      </span>
                    ),
                    missing && (
                      <span
                        key="missing"
                        className="text-amber-600 dark:text-amber-400"
                        title="このパスのフォルダーが見つかりません。移動か削除された可能性があります。MCP の設定は ~/.claude.json に残っています。"
                      >
                        フォルダーが見つかりません
                      </span>
                    ),
                  ]
                    .filter(Boolean)
                    .flatMap((note, i) => (i === 0 ? [note] : [" · ", note]))}
                </span>
              )}
            </span>
          </SidebarItem>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {missing ? (
            <ContextMenuItem variant="destructive" disabled={anyUnsaved} onSelect={() => setRemoving(true)}>
              {anyUnsaved ? "未保存の変更があります（保存するか元に戻してから削除できます）" : "削除…"}
            </ContextMenuItem>
          ) : (
            /* 未保存の変更を残したまま一覧から消えると、見えない下書きが保存されてしまうので、先に保存か取り消しを求める */
            <ContextMenuItem disabled={!registered || unsaved} onSelect={() => void unregister()}>
              {!registered
                ? "登録していないプロジェクトです（local の MCP 設定があるので表示しています）"
                : unsaved
                  ? "未保存の変更があります（保存するか元に戻してから解除できます）"
                  : "登録を解除"}
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
      <RemoveProjectDialog project={path} name={name} count={count} open={removing} onOpenChange={setRemoving} />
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
