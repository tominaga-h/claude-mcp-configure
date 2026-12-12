import { loadProjects } from "./projects";
import { useStore } from "./store";

export const MOCK_HOME = "/Users/alice";
export const MOCK_CLAUDE_JSON = `${MOCK_HOME}/.claude.json`;
export const MOCK_STASH = "/mock/app-data/disabled.json";

/**
 * テスト用に、ブラウザのモック（src/dev/browserMock.ts）の上でアプリの状態を読み込む。
 * files を渡すと、読み込む前にモックのファイルをその中身にする。ストアは初めの状態に戻してから読む。
 */
export async function startMockApp(files: Record<string, string> = {}): Promise<void> {
  (globalThis as unknown as { window: unknown }).window ??= globalThis;
  const { installBrowserMock } = await import("@/dev/browserMock");
  installBrowserMock();
  for (const [path, text] of Object.entries(files)) window.__mockExternalEdit!(() => text, path);
  useStore.setState(useStore.getInitialState(), true);
  await useStore.getState().loadClaudeJson();
  await loadProjects();
}

export function mockFile(path: string): string | undefined {
  return window.__mockReadFile!(path);
}
