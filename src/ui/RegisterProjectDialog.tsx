import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { expandHome, resolveRegistration } from "@/core/projects";
import { directoryExists } from "@/io/fs";
import { registerProject } from "@/state/projects";
import { projectList, useStore } from "@/state/store";
import { FieldError } from "./FieldError";

/** サイドバーの「＋」。パスを入力してプロジェクトを登録する（F-60〜F-62）。 */
export function RegisterProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>プロジェクトを登録</DialogTitle>
          <DialogDescription>
            登録はこのアプリの中だけに保存し、~/.claude.json には書きません。
          </DialogDescription>
        </DialogHeader>
        <RegisterForm onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function RegisterForm({ onDone }: { onDone: () => void }) {
  const load = useStore((state) => state.load);
  const projects = useStore(projectList);
  const selectScope = useStore((state) => state.selectScope);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const registration = useMemo(() => {
    if (load.status !== "ready" || input.trim() === "") return null;
    const listed = projects.map((project) => project.path);
    return resolveRegistration(input, load.home, load.model, listed);
  }, [load, projects, input]);
  const path = registration?.status === "new" || registration?.status === "listed" ? registration.path : null;
  const exists = useDirectoryExists(registration?.status === "new" ? registration.path : null);
  const typed = load.status === "ready" ? expandHome(input, load.home) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (registration?.status === "listed") {
      selectScope({ kind: "project", project: registration.path });
      onDone();
      return;
    }
    if (registration?.status !== "new") return;
    setBusy(true);
    try {
      await registerProject(registration.path);
      onDone();
    } catch (cause) {
      setError(`登録できませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Input
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
          }}
          placeholder="~/dev/my-app"
          aria-label="プロジェクトのパス"
          aria-invalid={registration?.status === "invalid" || undefined}
          autoFocus
          className="font-mono"
        />
        {registration?.status === "invalid" && (
          <FieldError message="~ か / で始まるパスを入力してください（. と .. は使えません）" />
        )}
        {path !== null && <p className="font-mono text-xs break-all text-muted-foreground">{path}</p>}
        {registration?.status === "listed" && (
          <p className="text-sm text-muted-foreground">すでにサイドバーにあります。登録はせずに、そのプロジェクトを開きます。</p>
        )}
        {registration?.status === "new" && registration.path !== typed && (
          <p className="text-sm text-muted-foreground">
            同じディレクトリが別の Unicode 表記で ~/.claude.json にあるので、その表記で登録します。
          </p>
        )}
        {registration?.status === "new" && exists === false && (
          <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
            このディレクトリは見つかりません。登録はできます。
          </p>
        )}
        {registration?.status === "new" && exists === "unknown" && (
          <p className="text-sm text-muted-foreground">
            アプリから確かめられない場所です。.mcp.json は読み込めませんが、local のサーバーは扱えます。
          </p>
        )}
        <FieldError message={error ?? undefined} />
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">キャンセル</Button>
        </DialogClose>
        <Button type="submit" disabled={path === null || busy}>
          {registration?.status === "listed" ? "開く" : "登録"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** ディレクトリがあるか。確かめている途中は undefined、確かめる許可が無ければ "unknown"。 */
function useDirectoryExists(path: string | null): boolean | "unknown" | undefined {
  const [checked, setChecked] = useState<{ path: string; exists: boolean | "unknown" } | null>(null);
  useEffect(() => {
    if (path === null) return;
    let current = true;
    void directoryExists(path).then((exists) => {
      if (current) setChecked({ path, exists: exists ?? "unknown" });
    });
    return () => {
      current = false;
    };
  }, [path]);
  return checked?.path === path ? checked.exists : undefined;
}
