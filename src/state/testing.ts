import { loadProjects } from "./projects";
import { useStore } from "./store";

export const MOCK_HOME = "/Users/alice";
export const MOCK_CLAUDE_JSON = `${MOCK_HOME}/.claude.json`;
export const MOCK_STASH = "/mock/app-data/disabled.json";

/**
 * テスト用に、ブラウザのモック（src/dev/browserMock.ts）の上でアプリの状態を読み込む。
 * files を渡すと、読み込む前にモックのファイルをその中身にする。ストアは初めの状態に戻してから読む。
 * localStorage（Node には無いのでメモリ上の代役）も空にする。keepStorage なら残して、アプリを開き直したのを真似る。
 */
export async function startMockApp(
  files: Record<string, string> = {},
  { keepStorage = false }: { keepStorage?: boolean } = {},
): Promise<void> {
  (globalThis as unknown as { window: unknown }).window ??= globalThis;
  globalThis.localStorage ??= memoryStorage();
  if (!keepStorage) localStorage.clear();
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

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

export const MOCK_DESKTOP_CONFIG = `${MOCK_HOME}/Library/Application Support/Claude/claude_desktop_config.json`;
