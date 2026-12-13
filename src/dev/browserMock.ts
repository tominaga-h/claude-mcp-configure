import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { serializeRegisteredProjects, serializeStash } from "@/core/appdata";
import type { ProjectPath, ServerName } from "@/core/model";
import { applyJsonEdits, type JsonEdit } from "@/core/patch";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import mcpJson from "../../tests/fixtures/mcp.json?raw";

/** フィクスチャのパスに合わせる。 */
const HOME = "/Users/alice";
const CLAUDE_JSON_PATH = `${HOME}/.claude.json`;
const APP_DATA = "/mock/app-data";
const DESKTOP_DIR = `${HOME}/Library/Application Support/Claude`;
const DESKTOP_CONFIG_PATH = `${DESKTOP_DIR}/claude_desktop_config.json`;
/** @tauri-apps/api/path の BaseDirectory。 */
const HOME_DIRECTORY = 21;

/**
 * 画面で確かめたい場合を、フィクスチャに足したプロジェクトでそろえる。
 * - my-app: local と .mcp.json の両方。local の github と .mcp.json の events がグローバルを上書きし、
 *   local の tickets が .mcp.json の tickets を上書きする。.mcp.json の browser は無効（disabledMcpjsonServers）
 * - shared-lib: 登録したプロジェクトで、.mcp.json だけを持つ。lint の env に `${VAR}` でない値がある
 * - old-project: local を持つが、ディレクトリが無い
 * - プロジェクト: 同じディレクトリが NFC と NFD の 2 つのキーで入っている。どちらにも .mcp.json が無い
 * - /opt/work/tool: 登録したホームの外のパス。.mcp.json は読み取りが許可されていない
 * - mcp-only: .mcp.json だけがあり、~/.claude.json にも登録にも無いので、サイドバーに出ない
 * - empty-mcp: local の mcpServers が空なので、サイドバーに出ない（フィクスチャのまま）
 * - claude_desktop_config.json: Claude Desktop の設定。filesystem と github を持ち、MCP でない preferences もある
 * - disabled.json: グローバルの archive-search（有効に戻すと docs-search の後ろに入る）と、my-app の local の db
 *   （local に同じ名前の db があるので、有効に戻すと名前の重なりのダイアログが出る）を無効にして退避している
 */
const DEV = `${HOME}/dev`;
const MY_APP = `${DEV}/my-app`;
const SHARED_LIB = `${DEV}/shared-lib`;
const OLD_PROJECT = `${DEV}/old-project`;
const NFC_PROJECT = `${DEV}/プロジェクト`.normalize("NFC");
const NFD_PROJECT = NFC_PROJECT.normalize("NFD");
const OUTSIDE_HOME = "/opt/work/tool";
const MCP_ONLY = `${DEV}/mcp-only`;

const local = (project: string, name: string, value: unknown): JsonEdit => ({
  path: ["projects", project, "mcpServers", name],
  value,
});

const MOCK_CLAUDE_JSON = applyJsonEdits(claudeJson, [
  local(MY_APP, "github", { type: "http", url: "https://github.internal.example.com/mcp" }),
  local(MY_APP, "tickets", { command: "node", args: ["./scripts/tickets-dev.js"] }),
  local(OLD_PROJECT, "legacy", { command: "legacy-mcp" }),
  local(NFC_PROJECT, "github", { command: "npx", args: ["-y", "@example/github-mcp"] }),
  local(NFD_PROJECT, "notes", { command: "notes-mcp" }),
]);

const MY_APP_MCP_JSON = applyJsonEdits(mcpJson, [
  { path: ["mcpServers", "events"], value: { type: "sse", url: "https://events.example.com/team" } },
]);

const SHARED_LIB_MCP_JSON = `{
  "mcpServers": {
    "tickets": {
      "type": "sse",
      "url": "https://tickets.example.com/sse",
      "headers": { "Authorization": "Bearer \${TICKETS_TOKEN}" }
    },
    "lint": {
      "command": "npx",
      "args": ["-y", "@example/lint-mcp"],
      "env": { "LINT_API_KEY": "lint_FAKE_LITERAL_TOKEN", "LINT_HOME": "\${HOME}" }
    }
  }
}
`;

const STASH_JSON = serializeStash([
  {
    location: { scope: "user" },
    name: "archive-search" as ServerName,
    after: "docs-search" as ServerName,
    server: { status: "ok", config: { type: undefined, command: "uvx", args: ["archive-search-mcp"] }, unknownKeys: [] },
  },
  {
    location: { scope: "local", project: MY_APP as ProjectPath },
    name: "db" as ServerName,
    after: null,
    server: {
      status: "ok",
      config: { type: "stdio", command: "node", args: ["./scripts/db-mcp-old.js"] },
      unknownKeys: [],
    },
  },
]);

const DESKTOP_CONFIG_JSON = `{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "${HOME}/Desktop"]
    },
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "ghp_desktop_example" }
    }
  },
  "preferences": {
    "menuBarEnabled": true
  }
}
`;

const MCP_ONLY_JSON = `{
  "mcpServers": {
    "only-here": { "command": "only-here-mcp" }
  }
}
`;

declare global {
  interface Window {
    /**
     * ほかのプログラムがファイルを書き換えたのを真似る。edit は今のテキストを受け取り、新しいテキストを返す。
     * 既定は ~/.claude.json。そのファイルを見張っていれば、変更の知らせも送る。
     */
    __mockExternalEdit?: (edit: (text: string) => string, path?: string) => void;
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
 * ファイルはメモリ上に持ち、~/.claude.json は tests/fixtures/claude.json に上のプロジェクトを足したものから始まる。
 * 保存・バックアップ・外部の変更・終了の確認まで、ブラウザだけで一通り試せる。
 * 読み取りは capabilities と同じく、ホームの下で `.` で始まるフォルダーの中でない場所にかぎる。
 */
export function installBrowserMock(): void {
  const files = new Map<string, Uint8Array<ArrayBuffer>>([
    [CLAUDE_JSON_PATH, encode(MOCK_CLAUDE_JSON)],
    [DESKTOP_CONFIG_PATH, encode(DESKTOP_CONFIG_JSON)],
    [`${MY_APP}/.mcp.json`, encode(MY_APP_MCP_JSON)],
    [`${SHARED_LIB}/.mcp.json`, encode(SHARED_LIB_MCP_JSON)],
    [`${MCP_ONLY}/.mcp.json`, encode(MCP_ONLY_JSON)],
    [`${OUTSIDE_HOME}/.mcp.json`, encode(MCP_ONLY_JSON)],
    [`${APP_DATA}/projects.json`, encode(serializeRegisteredProjects([SHARED_LIB, OUTSIDE_HOME] as ProjectPath[]))],
    [`${APP_DATA}/disabled.json`, encode(STASH_JSON)],
  ]);
  const dirs = new Set<string>([
    HOME,
    DEV,
    MY_APP,
    SHARED_LIB,
    `${DEV}/empty-mcp`,
    NFC_PROJECT,
    NFD_PROJECT,
    MCP_ONLY,
    "/opt",
    "/opt/work",
    OUTSIDE_HOME,
    APP_DATA,
    DESKTOP_DIR,
  ]);
  let unsaved = false;

  // fs の watch。変わったファイルを見張っている Channel に、本物の watchImmediate と同じ形のイベントを送る
  type Watcher = { paths: readonly string[]; channel: { onmessage: (event: unknown) => void } };
  const watchers = new Map<number, Watcher>();
  let nextRid = 1;
  const changed = (path: string) => {
    for (const { paths, channel } of watchers.values()) {
      if (!paths.includes(path)) continue;
      setTimeout(() => channel.onmessage({ type: { modify: { kind: "data", mode: "content" } }, paths: [path], attrs: {} }));
    }
  };

  const readBytes = (path: unknown): ArrayBuffer => {
    const bytes = files.get(allowed(String(path)));
    if (!bytes) throw new Error(`browser mock: no such file: ${String(path)}`);
    return bytes.slice().buffer;
  };

  mockIPC(
    (cmd, payload) => {
      const args = (payload ?? {}) as Record<string, unknown>;
      switch (cmd) {
        case "claude_json_path":
          return CLAUDE_JSON_PATH;
        case "app_data_path":
          return APP_DATA;
        case "desktop_config_path":
          return DESKTOP_CONFIG_PATH;
        case "atomic_write": {
          const path = String(args.path);
          if (path !== CLAUDE_JSON_PATH && path !== DESKTOP_CONFIG_PATH && !path.endsWith("/.mcp.json")) {
            throw new Error(`このパスには書き込めません: ${path}`);
          }
          if (!dirs.has(parent(path))) throw new Error(`${path} に書き込めませんでした: No such file or directory`);
          files.set(path, encode(String(args.contents)));
          changed(path);
          return null;
        }
        case "set_unsaved":
          unsaved = Boolean(args.value);
          return null;
        case "plugin:dialog|open":
          console.info("browser mock: フォルダー選択（本物のアプリなら macOS の選択画面が開く）");
          return `${HOME}/dev/picked-folder`;
        case "quit":
          console.info("browser mock: quit（本物のアプリならここで終了する）");
          return null;
        // 本物の read_text_file / read_file はバイト列を返し、plugin-fs が文字列や Uint8Array にする
        case "plugin:fs|read_text_file":
        case "plugin:fs|read_file":
          return readBytes(args.path);
        case "plugin:fs|exists": {
          const path = allowed(String(args.path));
          return files.has(path) || dirs.has(path);
        }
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
        case "plugin:fs|watch": {
          const paths = (args.paths as string[]).map((path) => allowed(path));
          const rid = nextRid++;
          watchers.set(rid, { paths, channel: args.onEvent as Watcher["channel"] });
          return rid;
        }
        case "plugin:resources|close":
          watchers.delete(Number(args.rid));
          return null;
        case "plugin:path|resolve_directory":
          if (args.directory === HOME_DIRECTORY) return HOME;
          throw new Error(`browser mock: directory ${String(args.directory)} is not mocked`);
        case "plugin:path|join":
          return (args.paths as string[]).join("/").replace(/\/+/g, "/");
        default:
          throw new Error(`browser mock: ${cmd} is not mocked`);
      }
    },
    { shouldMockEvents: true },
  );

  // writeFile と writeTextFile はパスをヘッダーで送るが、mockIPC はヘッダーを捨てるので、その手前で受け取る
  const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
  const invoke = internals.invoke;
  internals.invoke = async (cmd, args, options) => {
    if (cmd !== "plugin:fs|write_file" && cmd !== "plugin:fs|write_text_file") return invoke(cmd, args, options);
    const path = decodeURIComponent(options?.headers?.path ?? "");
    if (!dirs.has(parent(path))) throw new Error(`browser mock: no such directory: ${parent(path)}`);
    files.set(path, new Uint8Array(args as Uint8Array));
    changed(path);
    return null;
  };

  window.__mockExternalEdit = (edit, path = CLAUDE_JSON_PATH) => {
    const bytes = files.get(path);
    files.set(path, encode(edit(bytes ? decode(bytes) : "")));
    changed(path);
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

/**
 * capabilities の読み取りの許可（$HOME/.claude.json、$HOME/**、$HOME/**\/.mcp.json、$APPDATA/**）を真似る。
 * Tauri は `**` が `.` で始まる名前に当たらないので、ホームの下でも `.` で始まるフォルダーの中は読めない。
 */
function allowed(path: string): string {
  if (path === CLAUDE_JSON_PATH || path === DESKTOP_CONFIG_PATH) return path;
  if (path === APP_DATA || path.startsWith(`${APP_DATA}/`)) return path;
  const parts = path.startsWith(`${HOME}/`) ? path.slice(HOME.length + 1).split("/") : null;
  const hidden = parts?.some((part, i) => part.startsWith(".") && !(i === parts.length - 1 && part === ".mcp.json"));
  if (parts && !hidden) return path;
  throw new Error(`forbidden path: ${path}, maybe it is not allowed on the scope for \`allow-read\` permission in your capability file`);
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
