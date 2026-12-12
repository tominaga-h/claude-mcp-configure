import { useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ServerName } from "@/core/model";
import { uniqueName } from "@/core/paste";
import { validateName } from "@/core/validate";
import { FieldError } from "./FieldError";

/** サーバーを場所に入れる操作（有効に戻す・無効にする・コピー・移動）。 */
export type NameRequest = {
  name: ServerName;
  /** 行き先にあるサーバーの名前。 */
  taken: ReadonlySet<string>;
  /** 「有効に戻す」「コピー」など。ボタンと見出しに使う。 */
  action: string;
  /** 行き先。「グローバル」「~/dev/app の .mcp.json」など。 */
  destination: string;
  /** 同じ名前が無くても確認を出すときの知らせ（`.mcp.json` に入れるときのトークンの警告）。 */
  notice?: ReactNode;
  onConfirm: (name: ServerName) => void;
};

/**
 * サーバーを場所に入れるときの確認を出すフック。行き先に同じ名前があれば、上書き・名前を変える・キャンセルを
 * 選ばせる（F-42, F-51）。同じ名前も notice も無ければ、確認を出さずにすぐ onConfirm を呼ぶ。
 */
export function useNameRequest(): [dialog: ReactNode, ask: (request: NameRequest) => void] {
  const [request, setRequest] = useState<NameRequest | null>(null);
  const ask = (next: NameRequest) => {
    if (!next.taken.has(next.name) && next.notice === undefined) next.onConfirm(next.name);
    else setRequest(next);
  };
  const dialog = (
    <AlertDialog open={request !== null} onOpenChange={(open) => !open && setRequest(null)}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
        {request && <NameConflict key={`${request.destination}/${request.name}`} request={request} onDone={() => setRequest(null)} />}
      </AlertDialogContent>
    </AlertDialog>
  );
  return [dialog, ask];
}

/** ダイアログを開くたびに作り直されるので、名前の入力は開くたびに初めに戻る。 */
function NameConflict({ request, onDone }: { request: NameRequest; onDone: () => void }) {
  const { name, taken, action, destination, notice, onConfirm } = request;
  const conflict = taken.has(name);
  const [rename, setRename] = useState(() => uniqueName(name, taken));
  const error = validateName(rename, taken);
  const confirm = (as: string) => {
    onConfirm(as as ServerName);
    onDone();
  };

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {conflict ? `${destination} に ${name} がすでにあります` : `${name} を ${destination} に${action}`}
        </AlertDialogTitle>
        {conflict && (
          <AlertDialogDescription>
            上書きするか、名前を変えるかを選んでください。ファイルに反映されるのは保存したときです。
          </AlertDialogDescription>
        )}
      </AlertDialogHeader>
      {notice}
      {conflict && (
        <div className="flex flex-col gap-1">
          <label htmlFor="name-conflict-rename" className="text-sm font-medium">
            新しい名前
          </label>
          <Input
            id="name-conflict-rename"
            value={rename}
            onChange={(event) => setRename(event.target.value)}
            aria-invalid={error !== undefined || undefined}
            className="font-mono"
          />
          <FieldError message={error} />
        </div>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel>キャンセル</AlertDialogCancel>
        {conflict ? (
          <>
            <Button variant="destructive" onClick={() => confirm(name)}>
              上書き
            </Button>
            <Button disabled={error !== undefined} onClick={() => confirm(rename)}>
              名前を変えて{action}
            </Button>
          </>
        ) : (
          <Button onClick={() => confirm(name)}>{action}</Button>
        )}
      </AlertDialogFooter>
    </>
  );
}
