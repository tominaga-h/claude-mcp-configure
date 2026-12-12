import { describe, expect, it } from "vitest";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import { changedServers, diffServers } from "./diff";
import type { OkServer, ParsedServer, ServerLocation, ServerMap, ServerName } from "./model";
import { parseClaudeJson } from "./parse";

const user: ServerLocation = { scope: "user" };

function userServers(text: string): ServerMap {
  const result = parseClaudeJson(text);
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.error)}`);
  return result.value.user;
}

const base = userServers(claudeJson);

function ok(servers: ServerMap, name: string): OkServer {
  const server = servers.get(name as ServerName);
  if (server?.status !== "ok") throw new Error(`no readable server named ${name}`);
  return server;
}

function edited(servers: ServerMap, change: (map: Map<ServerName, ParsedServer>) => void): ServerMap {
  const copy = new Map(servers);
  change(copy);
  return copy;
}

const name = (text: string) => text as ServerName;

describe("diffServers", () => {
  it("何も変えていなければ編集は無い", () => {
    expect(diffServers(user, base, base)).toEqual([]);
    expect(diffServers(user, base, new Map(base))).toEqual([]);
  });

  it("中身が同じ別のオブジェクトに置き換えても編集にならない", () => {
    const working = edited(base, (map) => {
      const github = ok(base, "github");
      map.set(name("github"), { ...github, config: { ...github.config } });
    });

    expect(diffServers(user, base, working)).toEqual([]);
  });

  it("変えたサーバーだけを、ファイルに書く形で書く", () => {
    const events = ok(base, "events");
    const working = edited(base, (map) =>
      map.set(name("events"), { ...events, config: { type: "sse", url: "https://events.example.com/v2" } }),
    );

    expect(diffServers(user, base, working)).toEqual([
      { path: ["mcpServers", "events"], value: { type: "sse", url: "https://events.example.com/v2" } },
    ]);
  });

  it("type の無いエントリは、ほかの項目を変えても type を書かない", () => {
    const filesystem = ok(base, "filesystem");
    const working = edited(base, (map) =>
      map.set(name("filesystem"), {
        ...filesystem,
        config: { ...filesystem.config, command: "bunx" } as OkServer["config"],
      }),
    );

    expect(diffServers(user, base, working)).toEqual([
      {
        path: ["mcpServers", "filesystem"],
        value: { command: "bunx", args: ["-y", "@example/fs-mcp", "/Users/alice/notes"] },
      },
    ]);
  });

  it("フォームで扱わないキーは値ごと書き戻す", () => {
    const docs = ok(base, "docs-search");
    const working = edited(base, (map) =>
      map.set(name("docs-search"), { ...docs, config: { type: undefined, command: "uv" } }),
    );

    expect(diffServers(user, base, working)).toEqual([
      {
        path: ["mcpServers", "docs-search"],
        value: { command: "uv", SomeTool: { type: "http", url: "https://tools.example.com/mcp" } },
      },
    ]);
  });

  it("working に無いサーバーは消す", () => {
    const working = edited(base, (map) => map.delete(name("github")));

    expect(diffServers(user, base, working)).toEqual([{ path: ["mcpServers", "github"], value: undefined }]);
  });

  it("新しいサーバーは working の順に足す", () => {
    const added: OkServer = { status: "ok", config: { type: "stdio", command: "a" }, unknownKeys: [] };
    const working = edited(base, (map) => {
      map.set(name("zeta"), added);
      map.set(name("alpha"), added);
    });

    expect(diffServers(user, base, working).map(({ path }) => path)).toEqual([
      ["mcpServers", "zeta"],
      ["mcpServers", "alpha"],
    ]);
  });

  it("名前の変更は、古い名前を消し、新しい名前を同じ位置（すぐ前のサーバーの後ろ）に書く", () => {
    const working = new Map(
      [...base].map(([key, server]) => [key === "events" ? name("events-v2") : key, server] as const),
    );

    expect(diffServers(user, base, working)).toEqual([
      { path: ["mcpServers", "events"], value: undefined },
      {
        path: ["mcpServers", "events-v2"],
        value: { type: "sse", url: "https://events.example.com/sse" },
        after: "docs-search",
      },
    ]);
  });

  it("先頭に入れた新しいサーバーは、先頭に足す", () => {
    const added: OkServer = { status: "ok", config: { type: "stdio", command: "a" }, unknownKeys: [] };
    const working = new Map([[name("first"), added as ParsedServer], ...base]);

    expect(diffServers(user, base, working)).toEqual([
      { path: ["mcpServers", "first"], value: { type: "stdio", command: "a" }, after: null },
    ]);
  });

  it("local のサーバーは projects の下のパスで編集する", () => {
    const local: ServerLocation = { scope: "local", project: "/p" as never };
    const working = edited(base, (map) => map.delete(name("github")));

    expect(diffServers(local, base, working)).toEqual([
      { path: ["projects", "/p", "mcpServers", "github"], value: undefined },
    ]);
  });

  it("読み取れなかったエントリは、そのまま残っていれば書き換えない", () => {
    const withBroken = userServers(`{"mcpServers": {"broken": {"command": 42}, "ok": {"command": "a"}}}`);

    expect(diffServers(user, withBroken, new Map(withBroken))).toEqual([]);
  });

  it("読み取れなかったエントリも、消せば消す", () => {
    const withBroken = userServers(`{"mcpServers": {"broken": {"command": 42}}}`);

    expect(diffServers(user, withBroken, new Map())).toEqual([
      { path: ["mcpServers", "broken"], value: undefined },
    ]);
  });
});

describe("changedServers", () => {
  it("書く編集の名前だけを返し、消す編集は含めない", () => {
    const working = new Map(
      [...base].map(([key, server]) => [key === "events" ? name("events-v2") : key, server] as const),
    );

    expect(changedServers(diffServers(user, base, working))).toEqual(new Set(["events-v2"]));
  });
});
