import type { ClaudeJsonModel, ProjectPath, ServerMap, ServerName } from "./model";
import { parseMcpJson } from "./parse";
import { parseErrorMessage } from "./view";

/** サイドバーに並べるプロジェクト 1 件。 */
export type SidebarProject = {
  path: ProjectPath;
  /** projects.json に登録してある（右クリックで解除できる）。 */
  registered: boolean;
  /**
   * NFC にそろえると同じになるパスが、ほかにも ~/.claude.json か登録にあるときの、このパスの表記。
   * 画面では同じ文字に見えるので、これを添えて見分ける。ほかに無ければ null。
   */
  variant: Spelling | null;
};

/** パスの Unicode の表記。NFC でも NFD でもない（一部だけ分解した）ものは「混在」。 */
export type Spelling = "NFC" | "NFD" | "混在";

function spellingOf(path: string): Spelling {
  if (path === path.normalize("NFC")) return "NFC";
  return path === path.normalize("NFD") ? "NFD" : "混在";
}

/**
 * サイドバーのプロジェクト（§4.1）。local の mcpServers が 1 件以上あるパスと、local のサーバーを無効にして
 * 退避しているパス（stashed。有効に戻せるように）と、手動登録したパスを、パスの辞書順に並べる。
 * `.mcp.json` しかないパスは、登録していなければ出さない。
 */
export function sidebarProjects(
  model: ClaudeJsonModel,
  registered: readonly ProjectPath[],
  stashed: Iterable<ProjectPath> = [],
): SidebarProject[] {
  const withServers = [...model.projects].filter(([, project]) => project.servers.size > 0).map(([path]) => path);
  const auto = [...withServers, ...stashed];
  const registeredPaths = new Set(registered);
  const spellings = new Map<string, number>();
  for (const path of new Set([...model.projects.keys(), ...registered])) {
    const key = path.normalize("NFC");
    spellings.set(key, (spellings.get(key) ?? 0) + 1);
  }
  return [...new Set([...auto, ...registered])].sort(byCodeUnit).map((path) => ({
    path,
    registered: registeredPaths.has(path),
    variant: (spellings.get(path.normalize("NFC")) ?? 0) > 1 ? spellingOf(path) : null,
  }));
}

/**
 * 同じディレクトリを指すか。macOS では同じディレクトリが NFD と NFC の 2 つの表記で
 * `projects` に入っていることがあるので、NFC にそろえて比べる。キーそのものは書き換えない。
 */
export function sameDirectory(a: string, b: string): boolean {
  return a === b || a.normalize("NFC") === b.normalize("NFC");
}

/** ホームの下なら `~` で始まる形にする（§4.1）。 */
export function abbreviateHome(path: string, home: string): string {
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/**
 * 入力されたパスを、登録する絶対パスにする（F-60）。前後の空白と末尾の `/` を取り、先頭の `~` をホームにする。
 * 絶対パスにならないときと、`.` や `..` を含むときは null。
 */
export function expandHome(input: string, home: string): ProjectPath | null {
  const trimmed = input.trim();
  const expanded = trimmed === "~" || trimmed.startsWith("~/") ? home + trimmed.slice(1) : trimmed;
  const path = expanded.replace(/(?<=.)\/+$/, "");
  if (!path.startsWith("/")) return null;
  if (path.split("/").some((part) => part === "." || part === "..")) return null;
  return path as ProjectPath;
}

/** プロジェクトの `.mcp.json` のパス。 */
export function mcpJsonPath(project: ProjectPath): string {
  return `${project === "/" ? "" : project}/.mcp.json`;
}

/** 登録しようとしたパスの扱い。listed はすでにサイドバーにあるので登録しない。 */
export type Registration =
  | { status: "invalid" }
  | { status: "listed"; path: ProjectPath }
  | { status: "new"; path: ProjectPath };

/**
 * 入力されたパスを登録するときの扱い。サイドバーに同じディレクトリ（NFC で同じものを含む）があれば
 * 何もしない。`~/.claude.json` に同じディレクトリの MCP 設定があれば、そのキーを登録する
 * （NFD と NFC で二重に入っているときは、MCP 設定を持つほうに書き込むため）。
 */
export function resolveRegistration(
  input: string,
  home: string,
  model: ClaudeJsonModel,
  listed: readonly ProjectPath[],
): Registration {
  const path = expandHome(input, home);
  if (path === null) return { status: "invalid" };
  const find = (candidates: readonly ProjectPath[]) =>
    candidates.find((candidate) => candidate === path) ??
    candidates.find((candidate) => sameDirectory(candidate, path));
  const shown = find(listed);
  if (shown !== undefined) return { status: "listed", path: shown };
  return { status: "new", path: find([...model.projects.keys()]) ?? path };
}

/**
 * `.mcp.json` のうち無効にしたサーバーの名前（F-41）。同じディレクトリが NFD と NFC の 2 つのキーで
 * 入っていれば、どちらかで無効にしたものを含める。
 */
export function disabledMcpjsonServers(model: ClaudeJsonModel, project: ProjectPath): ReadonlySet<ServerName> {
  return new Set(
    [...model.projects]
      .filter(([path]) => sameDirectory(path, project))
      .flatMap(([, entry]) => entry.disabledMcpjsonServers),
  );
}

/** 読み込んだ `.mcp.json`。absent はファイルが無いことで、保存すると作る（F-12）。 */
export type McpJsonFile =
  | { status: "loaded"; text: string; servers: ServerMap }
  | { status: "absent" }
  /** 読めなかった（読み取りの許可が無い、JSON として読めないなど）。書き込むと壊しうるので編集させない。 */
  | { status: "unreadable"; message: string };

/** 読んだテキスト（無ければ null）を `.mcp.json` の状態にする。 */
export function toMcpJsonFile(text: string | null): McpJsonFile {
  if (text === null) return { status: "absent" };
  const parsed = parseMcpJson(text);
  if (!parsed.ok) return { status: "unreadable", message: parseErrorMessage(parsed.error) };
  return { status: "loaded", text, servers: parsed.value.servers };
}

function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
