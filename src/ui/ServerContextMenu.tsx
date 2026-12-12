import { useState, type ReactNode } from "react";
import { Copy, CopyPlus, FolderInput, Trash2 } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { AlertDialog } from "@/components/ui/alert-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { locationOf, type LocationKey, type ServerRef } from "@/core/location";
import type { ParsedServer } from "@/core/model";
import { literalSecrets } from "@/core/secrets";
import { copyName } from "@/core/transfer";
import {
  locationLabel,
  namesAround,
  projectList,
  serversAt,
  transferDestination,
  transferTargets,
  useStore,
} from "@/state/store";
import { DeleteServerContent } from "./DeleteServerDialog";
import { useNameRequest } from "./NameConflictDialog";
import { SecretWarning } from "./SecretWarning";

/** 一覧の右クリックでできること。ダイアログは一覧に 1 つだけ置き、行からはこれを呼ぶ。 */
export type ServerActions = {
  /** 場所 to にコピー（keep）か移動する（F-50）。同じ名前があれば選ばせる（F-51）。 */
  transfer: (ref: ServerRef, to: LocationKey, keep: boolean) => void;
  /** 同じ場所に `<名前>-copy` を、元のすぐ後ろに足す。 */
  duplicate: (ref: ServerRef) => void;
  /** 確認してから下書きから消す（F-22）。 */
  remove: (ref: ServerRef) => void;
};

/** 右クリックの操作と、それが出すダイアログ。ダイアログは返した要素を描いたところに出る。 */
export function useServerActions(): [dialogs: ReactNode, actions: ServerActions] {
  const transferServer = useStore((state) => state.transferServer);
  const [nameDialog, ask] = useNameRequest();
  const [deleting, setDeleting] = useState<ServerRef | null>(null);

  const actions: ServerActions = {
    transfer: (ref, to, keep) => {
      const state = useStore.getState();
      const server = serversAt(state, ref.location).get(ref.name);
      if (state.load.status !== "ready" || server?.status !== "ok") return;
      const at = transferDestination(state, ref, to);
      const secrets = locationOf(to).scope === "project" ? literalSecrets(server.config) : [];
      ask({
        name: ref.name,
        taken: new Set(serversAt(state, at).keys()),
        action: keep ? "コピー" : "移動",
        destination: locationLabel(state.load, at, projectList(state)),
        notice: secrets.length > 0 ? <SecretWarning secrets={secrets} /> : undefined,
        onConfirm: (name) => transferServer(ref, to, name, { keep }),
      });
    },
    duplicate: (ref) => {
      const state = useStore.getState();
      const name = copyName(ref.name, namesAround(state, ref.location));
      transferServer(ref, ref.location, name, { keep: true, after: ref.name });
    },
    remove: setDeleting,
  };

  const dialogs = (
    <>
      {nameDialog}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        {deleting && <DeleteServerContent serverRef={deleting} />}
      </AlertDialog>
    </>
  );
  return [dialogs, actions];
}

/**
 * 一覧の行の右クリックメニュー（F-50）。コピー・移動・複製は下書きだけを変え、ファイルに書くのは保存したとき。
 * 読み取れなかったサーバーは、書き出せないのでコピー・移動・複製できない。
 */
export function ServerContextMenu({
  serverRef,
  server,
  actions,
  children,
}: {
  serverRef: ServerRef;
  server: ParsedServer;
  actions: ServerActions;
  children: ReactNode;
}) {
  const readable = server.status === "ok";
  return (
    // modal にすると、メニューが閉じるのと同時に開くダイアログの操作を妨げることがある
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled={!readable}>
            <Copy aria-hidden />
            コピー先…
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <TargetItems serverRef={serverRef} onSelect={(to) => actions.transfer(serverRef, to, true)} />
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled={!readable}>
            <FolderInput aria-hidden />
            移動先…
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <TargetItems serverRef={serverRef} onSelect={(to) => actions.transfer(serverRef, to, false)} />
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuItem disabled={!readable} onSelect={() => actions.duplicate(serverRef)}>
          <CopyPlus aria-hidden />
          複製
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={() => actions.remove(serverRef)}>
          <Trash2 aria-hidden />
          削除
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** コピー・移動の行き先。グローバルと、サイドバーの各プロジェクトの local と（書けるなら）`.mcp.json`。 */
function TargetItems({ serverRef, onSelect }: { serverRef: ServerRef; onSelect: (to: LocationKey) => void }) {
  const projects = useStore(projectList);
  const targets = useStore(useShallow((state) => transferTargets(state, projects, serverRef)));
  const load = useStore((state) => state.load);
  if (load.status !== "ready") return null;
  return targets.map((key) => (
    <ContextMenuItem key={key} onSelect={() => onSelect(key)}>
      {locationLabel(load, key, projects)}
    </ContextMenuItem>
  ));
}
