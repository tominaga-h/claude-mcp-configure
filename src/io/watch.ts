import { watchImmediate, type WatchEvent } from "@tauri-apps/plugin-fs";

/** 続けて来る変更をまとめる間隔。Claude Code は `~/.claude.json` を短い間に何度も書くので、1 回にする。 */
export const WATCH_DELAY_MS = 300;

/**
 * paths のファイルを見張り、変わったら onChange(そのパス) を呼ぶ（F-5）。同じファイルの変更が delayMs 以内に
 * 続いたら、最後の変更から delayMs 経ったときに 1 回だけ呼ぶ。読み取り（access）は変更として扱わない
 * （自分が読み直すたびに知らせが来て、止まらなくなるのを防ぐ）。見張れなかったファイル（許可が無いなど）は
 * 飛ばす。見張りを止める関数を返す。
 */
export async function watchFiles(
  paths: readonly string[],
  onChange: (path: string) => void,
  delayMs = WATCH_DELAY_MS,
): Promise<() => void> {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const changed = (path: string) => (event: WatchEvent) => {
    if (typeof event.type === "object" && "access" in event.type) return;
    clearTimeout(timers.get(path));
    timers.set(
      path,
      setTimeout(() => {
        timers.delete(path);
        onChange(path);
      }, delayMs),
    );
  };

  const results = await Promise.allSettled(paths.map((path) => watchImmediate(path, changed(path))));
  const stops = results.flatMap((result, i) => {
    if (result.status === "fulfilled") return [result.value];
    console.error(`${paths[i]} を見張れませんでした`, result.reason);
    return [];
  });
  return () => {
    for (const stop of stops) stop();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };
}
