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
      { path: "/Users/alice/dev/my-app", registered: true, variant: null },
      { path: "/Users/alice/dev/shared-lib", registered: true, variant: null },
      { path: "/opt/tool", registered: true, variant: null },
    ]);
  });

  it("NFC にそろえると同じになるパスが 2 つあれば、どちらも別の行で出し、見分けられるよう表記を付ける", () => {
    const projects = sidebarProjects(withLocalServers(NFC, NFD, "/Users/alice/dev/other"), []);

    expect(projects.map(({ path, variant }) => [path, variant])).toEqual([
      ["/Users/alice/dev/other", null],
      ...[NFC, NFD].sort().map((key) => [key, key === NFC ? "NFC" : "NFD"]),
    ]);
  });

  it("別の表記が登録の側にしかなくても表記を付ける", () => {
    const projects = sidebarProjects(withLocalServers(NFD), [path(NFC)]);

    expect(new Set(projects.map((project) => project.variant))).toEqual(new Set(["NFC", "NFD"]));
  });

  it("NFC でも NFD でもない書き方は「混在」とする", () => {
    // 2 つの文字のうち、片方だけを分解した書き方
    const mixed = `/Users/alice/${"が".normalize("NFD")}${"ぎ".normalize("NFC")}`;
    const projects = sidebarProjects(withLocalServers(mixed, mixed.normalize("NFC")), []);

    expect(projects.find((project) => project.path === mixed)?.variant).toBe("混在");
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
