import { describe, expect, it } from "vitest";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import mcpJson from "../../tests/fixtures/mcp.json?raw";
import type { ClaudeJsonModel, ProjectPath } from "./model";
import { parseClaudeJson } from "./parse";
import {
  abbreviateHome,
  disabledMcpjsonServers,
  expandHome,
  mcpJsonPath,
  resolveRegistration,
  folderName,
  projectSuggestions,
  sidebarProjects,
  toMcpJsonFile,
} from "./projects";

const HOME = "/Users/alice";
const path = (text: string) => text as ProjectPath;
const NFC = "/Users/alice/dev/プロジェクト".normalize("NFC");
const NFD = NFC.normalize("NFD");

function model(text: string): ClaudeJsonModel {
  const result = parseClaudeJson(text);
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.error)}`);
  return result.value;
}

const fixture = model(claudeJson);

/** projects に、local の mcpServers を 1 件ずつ持つパスを並べたもの。 */
function withLocalServers(...paths: string[]): ClaudeJsonModel {
  const projects = Object.fromEntries(paths.map((key) => [key, { mcpServers: { a: { command: "a" } } }]));
  return model(JSON.stringify({ projects }));
}

describe("sidebarProjects", () => {
  it("local の mcpServers が 1 件以上あるパスだけを出す（空の mcpServers や disabledMcpjsonServers だけのパスは出さない）", () => {
    expect(sidebarProjects(fixture, []).map((project) => project.path)).toEqual(["/Users/alice/dev/my-app"]);
  });

  it("登録したパスも、辞書順にまぜて出す。自動で出るパスを登録しても 1 回だけ出す", () => {
    const registered = [path("/Users/alice/dev/shared-lib"), path("/Users/alice/dev/my-app"), path("/opt/tool")];

    expect(sidebarProjects(fixture, registered)).toEqual([
      { path: "/Users/alice/dev/my-app", registered: true, name: "my-app", parent: null, altSpelling: false },
      { path: "/Users/alice/dev/shared-lib", registered: true, name: "shared-lib", parent: null, altSpelling: false },
      { path: "/opt/tool", registered: true, name: "tool", parent: null, altSpelling: false },
    ]);
  });

  it("同じフォルダー名の別のディレクトリが並ぶときだけ、親フォルダーの名前を添える", () => {
    const projects = sidebarProjects(withLocalServers("/Users/alice/work/app", "/Users/alice/play/app", "/Users/alice/x"), []);

    expect(projects.map(({ name, parent }) => [name, parent])).toEqual([
      ["app", "play"],
      ["app", "work"],
      ["x", null],
    ]);
  });

  it("NFC にそろえると同じになるパスが 2 つ並べば、どちらも出し、NFC でないほうに別表記の印を付ける", () => {
    const projects = sidebarProjects(withLocalServers(NFC, NFD, "/Users/alice/dev/other"), []);

    expect(projects.map(({ path, altSpelling, parent }) => [path, altSpelling, parent])).toEqual([
      ["/Users/alice/dev/other", false, null],
      ...[NFC, NFD].sort().map((key) => [key, key === NFD, null]),
    ]);
  });

  it("別の表記が登録の側にしかなくても、2 行並ぶので印を付ける", () => {
    const projects = sidebarProjects(withLocalServers(NFD), [path(NFC)]);

    expect(projects.map((project) => [project.path, project.altSpelling])).toEqual(
      [NFC, NFD].sort().map((key) => [key, key === NFD]),
    );
  });

  it("別の表記がサイドバーに並ばない（MCP 設定の無い projects のキーだけ）なら、印を付けない", () => {
    const json = JSON.stringify({ projects: { [NFD]: { mcpServers: { a: { command: "a" } } }, [NFC]: { mcpServers: {} } } });

    expect(sidebarProjects(model(json), [])).toEqual([
      expect.objectContaining({ path: NFD, altSpelling: false }),
    ]);
  });

  it("NFC でも NFD でもない書き方も、NFC でないので印を付ける", () => {
    // 2 つの文字のうち、片方だけを分解した書き方
    const mixed = `/Users/alice/${"が".normalize("NFD")}${"ぎ".normalize("NFC")}`;
    const projects = sidebarProjects(withLocalServers(mixed, mixed.normalize("NFC")), []);

    expect(projects.find((project) => project.path === mixed)?.altSpelling).toBe(true);
  });
});

describe("folderName", () => {
  it.each([
    ["/Users/alice/dev/app", "app"],
    ["/Users/alice/dev/app/", "app"],
    ["/", "/"],
  ])("%s → %s", (input, expected) => {
    expect(folderName(input)).toBe(expected);
  });
});

describe("abbreviateHome", () => {
  it.each([
    ["/Users/alice/dev/my-app", "~/dev/my-app"],
    ["/Users/alice", "~"],
    ["/Users/alice2/dev", "/Users/alice2/dev"],
    ["/opt/tool", "/opt/tool"],
  ])("%s は %s", (input, expected) => {
    expect(abbreviateHome(input, HOME)).toBe(expected);
  });
});

describe("expandHome", () => {
  it.each([
    ["~/dev/my-app", "/Users/alice/dev/my-app"],
    ["  ~/dev/my-app/  ", "/Users/alice/dev/my-app"],
    ["~", "/Users/alice"],
    ["/opt/tool", "/opt/tool"],
    ["/", "/"],
  ])("%s は %s", (input, expected) => {
    expect(expandHome(input, HOME)).toBe(expected);
  });

  it.each(["dev/my-app", "~alice/dev", "", "/Users/alice/../bob", "/Users/./alice"])(
    "%s は登録できない",
    (input) => {
      expect(expandHome(input, HOME)).toBeNull();
    },
  );
});

describe("mcpJsonPath", () => {
  it("プロジェクトのディレクトリ直下の .mcp.json", () => {
    expect(mcpJsonPath(path("/Users/alice/dev/my-app"))).toBe("/Users/alice/dev/my-app/.mcp.json");
    expect(mcpJsonPath(path("/"))).toBe("/.mcp.json");
  });
});

describe("resolveRegistration", () => {
  const listed = sidebarProjects(fixture, []).map((project) => project.path);

  it("サイドバーにあるパスは登録しない", () => {
    expect(resolveRegistration("~/dev/my-app/", HOME, fixture, listed)).toEqual({
      status: "listed",
      path: "/Users/alice/dev/my-app",
    });
  });

  it("NFC で同じパスがサイドバーにあれば、そちらを選ぶ", () => {
    const nfd = withLocalServers(NFD);

    expect(resolveRegistration(NFC, HOME, nfd, [path(NFD)])).toEqual({ status: "listed", path: NFD });
  });

  it("~/.claude.json に同じディレクトリの MCP 設定があれば、そのキーで登録する", () => {
    const disabledOnly = model(JSON.stringify({ projects: { [NFD]: { disabledMcpjsonServers: ["x"] } } }));

    expect(resolveRegistration(NFC, HOME, disabledOnly, [])).toEqual({ status: "new", path: NFD });
  });

  it("知らないパスは、展開したパスのまま登録する", () => {
    expect(resolveRegistration("~/dev/new-app", HOME, fixture, listed)).toEqual({
      status: "new",
      path: "/Users/alice/dev/new-app",
    });
  });

  it("絶対パスにならなければ登録できない", () => {
    expect(resolveRegistration("dev/new-app", HOME, fixture, listed)).toEqual({ status: "invalid" });
  });
});

describe("toMcpJsonFile", () => {
  it("ファイルが無ければ absent", () => {
    expect(toMcpJsonFile(null)).toEqual({ status: "absent" });
  });

  it("読めればテキストとサーバーを持つ", () => {
    const file = toMcpJsonFile(mcpJson);

    expect(file.status === "loaded" && [...file.servers.keys()]).toEqual(["browser", "tickets"]);
  });

  it("JSON として読めなければ unreadable で、編集させない", () => {
    expect(toMcpJsonFile(`{"mcpServers": `).status).toBe("unreadable");
  });
});

describe("disabledMcpjsonServers", () => {
  it("そのプロジェクトで無効にした .mcp.json のサーバー", () => {
    expect([...disabledMcpjsonServers(fixture, path("/Users/alice/dev/my-app"))]).toEqual(["browser"]);
    expect(disabledMcpjsonServers(fixture, path("/Users/alice/dev/new-app")).size).toBe(0);
  });

  it("NFD と NFC のどちらのキーで無効にしても含める", () => {
    const projects = { [NFD]: { disabledMcpjsonServers: ["a"] }, [NFC]: { disabledMcpjsonServers: ["b"] } };

    expect([...disabledMcpjsonServers(model(JSON.stringify({ projects })), path(NFC))].sort()).toEqual(["a", "b"]);
  });
});

describe("projectSuggestions", () => {
  const HOME = "/Users/alice";
  const history = (...paths: string[]) =>
    model(JSON.stringify({ projects: Object.fromEntries(paths.map((key) => [key, { mcpServers: {} }])) }));

  it("Claude Code で開いたフォルダーのうち、サイドバーに無いものをフォルダー名の順に出す", () => {
    const suggestions = projectSuggestions(
      history("/Users/alice/dev/zeta", "/Users/alice/dev/alpha", "/Users/alice/dev/listed"),
      [path("/Users/alice/dev/listed")],
      "",
      HOME,
    );

    expect(suggestions).toEqual([
      { path: "/Users/alice/dev/alpha", name: "alpha", display: "~/dev/alpha" },
      { path: "/Users/alice/dev/zeta", name: "zeta", display: "~/dev/zeta" },
    ]);
  });

  it("隠しフォルダー（. で始まる）は最後に並べる", () => {
    const suggestions = projectSuggestions(history("/Users/alice/.claude", "/Users/alice/dev/zeta", "/Users/alice/.config"), [], "", HOME);

    expect(suggestions.map((s) => s.name)).toEqual(["zeta", ".claude", ".config"]);
  });

  it("入力した文字を含むものだけに絞る。~ で始めても絶対パスでも、大文字小文字は区別しない", () => {
    const projects = history("/Users/alice/dev/MyApp", "/Users/alice/work/other");

    expect(projectSuggestions(projects, [], "myapp", HOME).map((s) => s.name)).toEqual(["MyApp"]);
    expect(projectSuggestions(projects, [], "~/work", HOME).map((s) => s.name)).toEqual(["other"]);
    expect(projectSuggestions(projects, [], "/Users/alice/dev", HOME).map((s) => s.name)).toEqual(["MyApp"]);
  });

  it("NFC と NFD の 2 つのキーは 1 つにまとめ、どちらかがサイドバーにあれば出さない", () => {
    expect(projectSuggestions(history(NFC, NFD), [], "", HOME)).toHaveLength(1);
    expect(projectSuggestions(history(NFC, NFD), [path(NFD)], "", HOME)).toEqual([]);
  });

  it("濁点を分けて入力しても、分けずに入力しても見つかる", () => {
    const projects = history(NFD);

    expect(projectSuggestions(projects, [], "プロジェクト".normalize("NFC"), HOME)).toHaveLength(1);
    expect(projectSuggestions(projects, [], "プロジェクト".normalize("NFD"), HOME)).toHaveLength(1);
  });
});
