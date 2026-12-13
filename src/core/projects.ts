import type { ClaudeJsonModel, ProjectPath, ServerMap, ServerName } from "./model";
import { parseMcpJson } from "./parse";
import { parseErrorMessage } from "./view";

/** サイドバーに並べるプロジェクト 1 件。 */
export type SidebarProject = {
  path: ProjectPath;
  /** projects.json に登録してある（右クリックで解除できる）。 */
  registered: boolean;
  /** 見せる名前。パスの最後のフォルダー名。 */
  name: string;
  /** 同じフォルダー名の別のディレクトリが並ぶときに添える、親フォルダーの名前。ほかに無ければ null。 */
  parent: string | null;
  /**
   * 同じディレクトリが文字の表し方（NFC / NFD）違いのパスでもう 1 行並んでいて、こちらが NFC でないほう。
   * 2 行は同じ文字に見えるので、こちらに「別表記」と添えて見分ける。
   */
  altSpelling: boolean;
};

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
  const registeredPaths = new Set(registered);
  const paths = [...new Set([...withServers, ...stashed, ...registered])].sort(byCodeUnit);
  // 見分けが要るのは、サイドバーに並ぶ行どうしだけ
  const directories = countBy(paths, (path) => path.normalize("NFC"));
  const names = countBy(new Set(paths.map((path) => path.normalize("NFC"))), folderName);
  return paths.map((path) => ({
    path,
    registered: registeredPaths.has(path),
    name: folderName(path),
    parent: (names.get(folderName(path.normalize("NFC"))) ?? 0) > 1 ? folderName(parentPath(path)) : null,
    altSpelling: (directories.get(path.normalize("NFC")) ?? 0) > 1 && path !== path.normalize("NFC"),
  }));
}

function countBy<T>(items: Iterable<T>, key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return counts;
}

/** パスの最後のフォルダー名。ルートは `/`。 */
export function folderName(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed.slice(trimmed.lastIndexOf("/") + 1);
}

function parentPath(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed.slice(0, trimmed.lastIndexOf("/")) || "/";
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

/** 登録の候補 1 件。Claude Code で開いたことがあり、まだサイドバーに無いフォルダー。 */
export type ProjectSuggestion = { path: ProjectPath; name: string; display: string };

/**
 * 登録の候補（F-60）。~/.claude.json の projects には Claude Code で開いたフォルダーが入っているので、
 * サイドバーに無いものを、入力した文字（フォルダー名かパスの一部、大文字小文字は区別しない）で絞って並べる。
 * NFC と NFD の 2 つのキーがあれば 1 つにまとめ、フォルダー名の順にする。隠しフォルダーは最後に置く。
 */
export function projectSuggestions(
  model: ClaudeJsonModel,
  listed: readonly ProjectPath[],
  query: string,
  home: string,
): ProjectSuggestion[] {
  const needle = query.trim().normalize("NFC").toLowerCase();
  const seen = new Set(listed.map((path) => path.normalize("NFC")));
  const suggestions: ProjectSuggestion[] = [];
  for (const path of model.projects.keys()) {
    const key = path.normalize("NFC");
    if (seen.has(key)) continue;
    seen.add(key);
    const display = abbreviateHome(path, home);
    if (needle !== "" && !display.normalize("NFC").toLowerCase().includes(needle) && !key.toLowerCase().includes(needle)) {
      continue;
    }
    suggestions.push({ path, name: folderName(path), display });
  }
  // `.claude` のような隠しフォルダーはプロジェクトとして選ぶことがまず無いので、後ろに回す
  const hidden = (suggestion: ProjectSuggestion) => (suggestion.name.startsWith(".") ? 1 : 0);
  return suggestions.sort(
    (a, b) =>
      hidden(a) - hidden(b) ||
      a.name.localeCompare(b.name, "ja", { sensitivity: "base" }) ||
      byCodeUnit(a.display, b.display),
  );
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
