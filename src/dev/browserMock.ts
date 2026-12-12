import { mockIPC } from "@tauri-apps/api/mocks";
import claudeJson from "../../tests/fixtures/claude.json?raw";

const CLAUDE_JSON_PATH = "/mock/home/.claude.json";

/**
 * Tauri の外（普通のブラウザ）で画面を確かめるための IPC の代役。開発サーバーでだけ読み込まれる。
 * 本物の `~/.claude.json` の代わりに tests/fixtures/claude.json を返す。
 */
export function installBrowserMock(): void {
  mockIPC((cmd, args) => {
    switch (cmd) {
      case "claude_json_path":
        return CLAUDE_JSON_PATH;
      case "plugin:fs|read_text_file": {
        const path = (args as { path?: unknown } | undefined)?.path;
        if (path !== CLAUDE_JSON_PATH) throw new Error(`browser mock: no such file: ${String(path)}`);
        // 本物の read_text_file はバイト列を返し、readTextFile が UTF-8 として読む
        return new TextEncoder().encode(claudeJson).buffer;
      }
      default:
        throw new Error(`browser mock: ${cmd} is not mocked`);
    }
  });
}
