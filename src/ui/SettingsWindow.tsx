import { useId, useState } from "react";
import { Contrast } from "lucide-react";
import { parseSidebarTransparency } from "@/core/preferences";
import { emitSidebarTransparencyChanged, readSidebarTransparency, writeSidebarTransparency } from "@/io/settings";

/**
 * Cmd+, で開く設定のウィンドウ（`?view=settings`）。サイドバーは透けさせない。項目は今は「外観」だけ。
 * 値は変えるとすぐに保存し、メインのウィンドウに知らせて反映させる。
 */
export function SettingsWindow() {
  return (
    <div className="flex h-screen bg-background text-sm text-foreground">
      <nav data-tauri-drag-region className="flex w-[180px] shrink-0 flex-col border-r border-foreground/10 bg-muted">
        <div data-tauri-drag-region className="h-12 shrink-0" />
        <ul className="flex flex-col gap-0.5 px-3">
          <li>
            <span
              aria-current="page"
              className="flex h-9 items-center gap-2.5 rounded-lg bg-primary/15 px-2.5 font-medium text-primary"
            >
              <Contrast className="size-[18px]" aria-hidden />
              外観
            </span>
          </li>
        </ul>
      </nav>
      <main className="flex min-w-0 flex-1 flex-col">
        <div data-tauri-drag-region className="h-12 shrink-0" />
        <div className="flex flex-col gap-4 px-7 pb-7">
          <h1 className="text-2xl font-bold">外観</h1>
          <TransparencySetting />
        </div>
      </main>
    </div>
  );
}

function TransparencySetting() {
  const [value, setValue] = useState(readSidebarTransparency);
  const sliderId = useId();

  const change = (raw: string) => {
    const next = parseSidebarTransparency(raw);
    setValue(next);
    writeSidebarTransparency(next);
    emitSidebarTransparencyChanged(next).catch((error: unknown) => console.error("メインに知らせられませんでした", error));
  };

  return (
    <section className="flex flex-col gap-2 rounded-xl border border-foreground/10 bg-muted/40 px-5 py-4">
      <div className="flex items-center gap-5">
        <label htmlFor={sliderId} className="shrink-0 font-medium whitespace-nowrap">
          サイドバーの透明度
        </label>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <input
            id={sliderId}
            type="range"
            min={0}
            max={100}
            step={5}
            value={value}
            onChange={(event) => change(event.target.value)}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>0%</span>
            <span>100%</span>
          </div>
        </div>
        <output htmlFor={sliderId} className="w-12 shrink-0 text-right text-base font-medium tabular-nums">
          {value}%
        </output>
      </div>
      <p className="text-xs text-muted-foreground">
        100% は macOS 標準の半透明です。macOS の「アクセシビリティ &gt; ディスプレイ &gt; 透明度を下げる」がオンのあいだは、どの値でも透けません。
      </p>
    </section>
  );
}
