import { useEffect, useId, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { parseSidebarTransparency, sidebarFillPercent, type SidebarTransparency } from "@/core/preferences";
import { onSettingsRequested, readSidebarTransparency, writeSidebarTransparency } from "@/io/settings";

/** サイドバーが重ねる色の濃さを、index.css の .sidebar-surface に渡す。 */
function applySidebarTransparency(value: SidebarTransparency) {
  document.documentElement.style.setProperty("--sidebar-fill", `${sidebarFillPercent(value)}%`);
}

/** アプリのメニューの「設定…」（Cmd+,）で開く設定。今はサイドバーの透明度だけ。 */
export function SettingsDialog() {
  const [open, setOpen] = useState(false);
  const [transparency, setTransparency] = useState(readSidebarTransparency);
  const sliderId = useId();

  useEffect(() => {
    applySidebarTransparency(transparency);
  }, [transparency]);

  useEffect(() => {
    const unlisten = onSettingsRequested(() => setOpen(true));
    return () => void unlisten.then((stop) => stop());
  }, []);

  const change = (raw: string) => {
    const value = parseSidebarTransparency(raw);
    setTransparency(value);
    writeSidebarTransparency(value);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>設定</DialogTitle>
          <DialogDescription>変えるとすぐに反映され、次に開いたときも同じになります。</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <label htmlFor={sliderId} className="font-medium">
              サイドバーの透明度
            </label>
            <output htmlFor={sliderId} className="tabular-nums text-muted-foreground">
              {transparency}%
            </output>
          </div>
          <input
            id={sliderId}
            type="range"
            min={0}
            max={100}
            step={5}
            value={transparency}
            onChange={(event) => change(event.target.value)}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>透けない</span>
            <span>macOS 標準の半透明</span>
          </div>
          <p className="text-xs text-muted-foreground">
            macOS の「アクセシビリティ &gt; ディスプレイ &gt; 透明度を下げる」がオンのあいだは、どの値でも透けません。
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
