import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import claudeJson from "../../tests/fixtures/claude.json?raw";

const HOME = "/mock/home";
const CLAUDE_JSON_PATH = `${HOME}/.claude.json`;
const APP_DATA = "/mock/app-data";
/** @tauri-apps/api/path の BaseDirectory.AppData。 */
const APP_DATA_DIRECTORY = 14;

declare global {
  interface Window {
    /** Claude Code が ~/.claude.json を書き換えたのを真似る。edit は今のテキストを受け取り、新しいテキストを返す。 */
    __mockExternalEdit?: (edit: (text: string) => string) => void;
    /** モックのファイルの中身。既定は ~/.claude.json。 */
    __mockReadFile?: (path?: string) => string | undefined;
    /** モックにあるファイルのパス（バックアップを含む）。 */
    __mockFiles?: () => string[];
    /** ウィンドウの閉じるボタンや Cmd+Q を真似る。未保存の変更があれば確認のダイアログが出る。 */
    __mockQuitRequest?: () => void;
  }
}

type Invoke = (cmd: string, args?: unknown, options?: { headers?: Record<string, string> }) => Promise<unknown>;

/**
 * Tauri の外（普通のブラウザ）で画面を確かめるための IPC の代役。開発サーバーでだけ読み込まれる。
 * ファイルはメモリ上に持ち、~/.claude.json は tests/fixtures/claude.json から始まる。
 * 保存・バックアップ・外部の変更・終了の確認まで、ブラウザだけで一通り試せる。
 */
export function installBrowserMock(): void {
  const files = new Map<string, Uint8Array<ArrayBuffer>>([[CLAUDE_JSON_PATH, encode(claudeJson)]]);
  const dirs = new Set<string>([HOME]);
  let unsaved = false;

  const readBytes = (path: unknown): ArrayBuffer => {
    const bytes = files.get(String(path));
    if (!bytes) throw new Error(`browser mock: no such file: ${String(path)}`);
    return bytes.slice().buffer;
  };

  mockIPC(
    (cmd, payload) => {
      const args = (payload ?? {}) as Record<string, unknown>;
      switch (cmd) {
        case "claude_json_path":
          return CLAUDE_JSON_PATH;
        case "atomic_write": {
          const path = String(args.path);
          if (path !== CLAUDE_JSON_PATH && !path.endsWith("/.mcp.json")) {
            throw new Error(`このパスには書き込めません: ${path}`);
          }
          files.set(path, encode(String(args.contents)));
          return null;
        }
        case "set_unsaved":
          unsaved = Boolean(args.value);
          return null;
        case "quit":
          console.info("browser mock: quit（本物のアプリならここで終了する）");
          return null;
        // 本物の read_text_file / read_file はバイト列を返し、plugin-fs が文字列や Uint8Array にする
        case "plugin:fs|read_text_file":
        case "plugin:fs|read_file":
          return readBytes(args.path);
        case "plugin:fs|exists":
          return files.has(String(args.path)) || dirs.has(String(args.path));
        case "plugin:fs|mkdir":
          for (let dir = String(args.path); dir !== "" && dir !== "/"; dir = parent(dir)) dirs.add(dir);
          return null;
        case "plugin:fs|read_dir":
          return [...files.keys()]
            .filter((path) => parent(path) === String(args.path))
            .map((path) => ({ name: path.slice(path.lastIndexOf("/") + 1), isFile: true, isDirectory: false, isSymlink: false }));
        case "plugin:fs|remove":
          files.delete(String(args.path));
          return null;
        case "plugin:path|resolve_directory":
          if (args.directory === APP_DATA_DIRECTORY) return APP_DATA;
          throw new Error(`browser mock: directory ${String(args.directory)} is not mocked`);
        case "plugin:path|join":
          return (args.paths as string[]).join("/").replace(/\/+/g, "/");
        default:
          throw new Error(`browser mock: ${cmd} is not mocked`);
      }
    },
    { shouldMockEvents: true },
  );

  // writeFile はパスをヘッダーで送るが、mockIPC はヘッダーを捨てるので、その手前で受け取る
  const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
  const invoke = internals.invoke;
  internals.invoke = async (cmd, args, options) => {
    if (cmd !== "plugin:fs|write_file") return invoke(cmd, args, options);
    const path = decodeURIComponent(options?.headers?.path ?? "");
    if (!dirs.has(parent(path))) throw new Error(`browser mock: no such directory: ${parent(path)}`);
    files.set(path, new Uint8Array(args as Uint8Array));
    return null;
  };

  window.__mockExternalEdit = (edit) => {
    files.set(CLAUDE_JSON_PATH, encode(edit(decode(readBytes(CLAUDE_JSON_PATH)))));
  };
  window.__mockReadFile = (path = CLAUDE_JSON_PATH) => {
    const bytes = files.get(path);
    return bytes && decode(bytes);
  };
  window.__mockFiles = () => [...files.keys()];
  window.__mockQuitRequest = () => {
    if (unsaved) void emit("quit-requested");
    else console.info("browser mock: 未保存の変更が無いので、確認せずに終了する");
  };
}

function parent(path: string): string {
  return path.slice(0, path.lastIndexOf("/"));
}

function encode(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

function decode(bytes: BufferSource): string {
  return new TextDecoder().decode(bytes);
}
