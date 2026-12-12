import { describe, expect, it } from "vitest";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import mcpJson from "../../tests/fixtures/mcp.json?raw";
import type { ParsedServer, ParseError, ParseResult, ServerMap } from "./model";
import { parseClaudeJson, parseMcpJson } from "./parse";

function unwrap<T>(result: ParseResult<T>): T {
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.error)}`);
  return result.value;
}

function failure<T>(result: ParseResult<T>): ParseError {
  if (result.ok) throw new Error("expected the parse to fail");
  return result.error;
}

function invalid(parsed: ParsedServer) {
  if (parsed.status !== "invalid") throw new Error(`expected invalid: ${JSON.stringify(parsed)}`);
  return parsed;
}

describe.each<[string, (text: string) => ParseResult<unknown>]>([
  ["parseClaudeJson", parseClaudeJson],
  ["parseMcpJson", parseMcpJson],
])("%s のトップレベル", (_, parse) => {
  it("壊れた JSON は invalid-json", () => {
    expect(failure(parse(`{"mcpServers": {`)).kind).toBe("invalid-json");
  });

  it.each([`[]`, `null`, `"text"`, `42`])("トップが %s なら not-an-object", (text) => {
    expect(failure(parse(text)).kind).toBe("not-an-object");
  });

  it.each([`[]`, `null`, `"text"`])("mcpServers が %s なら invalid-field", (value) => {
    expect(failure(parse(`{"mcpServers": ${value}}`))).toMatchObject({
      kind: "invalid-field",
      path: "mcpServers",
    });
  });
});

describe("parseClaudeJson", () => {
  it("トップの mcpServers を user のサーバーとしてファイルの順に取り出す", () => {
    const model = unwrap(parseClaudeJson(claudeJson));

    expect([...model.user]).toEqual([
      [
        "github",
        {
          status: "ok",
          config: {
            type: "http",
            url: "https://api.example.com/mcp/",
            headers: { Authorization: "Bearer ghp_FAKE" },
          },
          unknownKeys: [],
        },
      ],
      [
        "filesystem",
        {
          status: "ok",
          config: {
            type: undefined,
            command: "npx",
            args: ["-y", "@example/fs-mcp", "/Users/alice/notes"],
          },
          unknownKeys: [],
        },
      ],
      [
        "docs-search",
        {
          status: "ok",
          config: {
            type: undefined,
            command: "uvx",
            args: ["docs-search-mcp@latest"],
            env: { DOCS_REGION: "us-east-1" },
          },
          unknownKeys: [["SomeTool", { type: "http", url: "https://tools.example.com/mcp" }]],
        },
      ],
      [
        "events",
        {
          status: "ok",
          config: { type: "sse", url: "https://events.example.com/sse" },
          unknownKeys: [],
        },
      ],
    ]);
  });

  it("mcpServers か disabledMcpjsonServers を持つプロジェクトだけを local として取り出す", () => {
    const model = unwrap(parseClaudeJson(claudeJson));

    expect(
      [...model.projects].map(([path, project]) => ({
        path,
        servers: [...project.servers],
        disabled: project.disabledMcpjsonServers,
      })),
    ).toEqual([
      {
        path: "/Users/alice/dev/my-app",
        servers: [
          [
            "db",
            {
              status: "ok",
              config: {
                type: "stdio",
                command: "node",
                args: ["./scripts/db-mcp.js"],
                env: { DATABASE_URL: "postgres://localhost/my_app_dev" },
              },
              unknownKeys: [],
            },
          ],
        ],
        disabled: ["browser"],
      },
      { path: "/Users/alice/dev/shared-lib", servers: [], disabled: ["tickets"] },
      { path: "/Users/alice/dev/empty-mcp", servers: [], disabled: [] },
    ]);
  });

  it("mcpServers も projects も無ければどちらも 0 件", () => {
    const model = unwrap(parseClaudeJson(`{"numStartups": 1}`));

    expect(model.user.size).toBe(0);
    expect(model.projects.size).toBe(0);
  });

  it("disabledMcpjsonServers の文字列以外の要素は捨てる", () => {
    const model = unwrap(
      parseClaudeJson(`{"projects": {"/Users/alice/dev/my-app": {"disabledMcpjsonServers": ["a", 1, null, "b"]}}}`),
    );

    expect([...model.projects.values()].map((p) => p.disabledMcpjsonServers)).toEqual([["a", "b"]]);
  });

  it("オブジェクトでないプロジェクトは無視する", () => {
    const model = unwrap(
      parseClaudeJson(`{"projects": {"/Users/alice/a": null, "/Users/alice/b": {"mcpServers": {}}}}`),
    );

    expect([...model.projects.keys()]).toEqual(["/Users/alice/b"]);
  });

  it.each([`[]`, `null`, `"text"`])("projects が %s なら invalid-field", (value) => {
    expect(failure(parseClaudeJson(`{"projects": ${value}}`))).toMatchObject({
      kind: "invalid-field",
      path: "projects",
    });
  });

  it("プロジェクトの mcpServers がオブジェクトでなければ invalid-field", () => {
    const text = `{"projects": {"/Users/alice/dev/my-app": {"mcpServers": []}}}`;

    expect(failure(parseClaudeJson(text))).toMatchObject({
      kind: "invalid-field",
      path: `projects["/Users/alice/dev/my-app"].mcpServers`,
    });
  });

  it("disabledMcpjsonServers が配列でなければ invalid-field", () => {
    const text = `{"projects": {"/Users/alice/dev/my-app": {"disabledMcpjsonServers": "browser"}}}`;

    expect(failure(parseClaudeJson(text))).toMatchObject({
      kind: "invalid-field",
      path: `projects["/Users/alice/dev/my-app"].disabledMcpjsonServers`,
    });
  });

  it("400KB を超える入力でも MCP を持つプロジェクトだけを返す", () => {
    const projects = Object.fromEntries(
      Array.from({ length: 101 }, (_, i) => [
        `/Users/alice/dev/project-${i}`,
        {
          allowedTools: ["Bash", "Edit"],
          history: Array.from({ length: 15 }, (_, j) => ({
            display: `prompt ${j} `.repeat(30),
            pastedContents: {},
          })),
          hasTrustDialogAccepted: true,
          ...(i % 40 === 7 && { mcpServers: { [`server-${i}`]: { command: "npx" } } }),
        },
      ]),
    );
    const text = JSON.stringify({ numStartups: 100, projects });

    const model = unwrap(parseClaudeJson(text));

    expect(text.length).toBeGreaterThan(400_000);
    expect(
      [...model.projects].map(([path, project]) => [path, [...project.servers.keys()]]),
    ).toEqual([
      ["/Users/alice/dev/project-7", ["server-7"]],
      ["/Users/alice/dev/project-47", ["server-47"]],
      ["/Users/alice/dev/project-87", ["server-87"]],
    ]);
  });
});

describe("parseMcpJson", () => {
  it(".mcp.json のサーバーをファイルの順に取り出し、mcpServers 以外のキーは無視する", () => {
    const model = unwrap(parseMcpJson(mcpJson));

    expect([...model.servers]).toEqual([
      [
        "browser",
        {
          status: "ok",
          config: {
            type: undefined,
            command: "npx",
            args: ["-y", "@example/browser-mcp@latest"],
          },
          unknownKeys: [],
        },
      ],
      [
        "tickets",
        {
          status: "ok",
          config: {
            type: "sse",
            url: "https://tickets.example.com/sse",
            headers: { Authorization: "Bearer ${TICKETS_TOKEN}" },
          },
          unknownKeys: [],
        },
      ],
    ]);
  });

  it("mcpServers が無ければサーバーは 0 件", () => {
    expect(unwrap(parseMcpJson(`{"other": 1}`)).servers.size).toBe(0);
  });
});

const scopes: Record<string, (servers: string) => ServerMap> = {
  user: (servers) => unwrap(parseClaudeJson(`{"mcpServers": ${servers}}`)).user,
  local: (servers) => {
    const text = `{"projects": {"/Users/alice/dev/my-app": {"mcpServers": ${servers}}}}`;
    return [...unwrap(parseClaudeJson(text)).projects.values()][0].servers;
  },
  ".mcp.json": (servers) => unwrap(parseMcpJson(`{"mcpServers": ${servers}}`)).servers,
};

describe.each(Object.entries(scopes))("%s のエントリ", (_, serversOf) => {
  function parseOne(entry: unknown) {
    const servers = [...serversOf(JSON.stringify({ x: entry })).values()];
    expect(servers).toHaveLength(1);
    return servers[0];
  }

  it("type が無いエントリは stdio として読み、type は undefined のまま", () => {
    expect(parseOne({ command: "npx", args: ["-y", "pkg"] })).toEqual({
      status: "ok",
      config: { type: undefined, command: "npx", args: ["-y", "pkg"] },
      unknownKeys: [],
    });
  });

  it("args と env が無ければ空にせず undefined のまま", () => {
    const parsed = parseOne({ type: "stdio", command: "uvx" });

    expect(parsed).toEqual({
      status: "ok",
      config: { type: "stdio", command: "uvx" },
      unknownKeys: [],
    });
  });

  it("stdio の env と http の headers を読む", () => {
    expect(parseOne({ command: "node", env: { API_KEY: "ghp_FAKE" } })).toMatchObject({
      config: { type: undefined, command: "node", env: { API_KEY: "ghp_FAKE" } },
    });
    expect(
      parseOne({
        type: "http",
        url: "https://mcp.example.com/mcp",
        headers: { Authorization: "Bearer FAKE" },
      }),
    ).toEqual({
      status: "ok",
      config: {
        type: "http",
        url: "https://mcp.example.com/mcp",
        headers: { Authorization: "Bearer FAKE" },
      },
      unknownKeys: [],
    });
  });

  it("フォームで扱わないキーを値ごと、ファイル上の順に残す", () => {
    const parsed = parseOne({
      timeout: 30000,
      command: "uvx",
      SomeTool: { type: "http", url: "https://tools.example.com/mcp" },
      args: ["docs-server"],
      autoApprove: ["read"],
    });

    expect(parsed).toEqual({
      status: "ok",
      config: { type: undefined, command: "uvx", args: ["docs-server"] },
      unknownKeys: [
        ["timeout", 30000],
        ["SomeTool", { type: "http", url: "https://tools.example.com/mcp" }],
        ["autoApprove", ["read"]],
      ],
    });
  });

  it("別の種類のキーはエラーにせず不明なキーとして残す", () => {
    expect(
      parseOne({ command: "npx", url: "https://a.example.com", headers: { A: "1" } }),
    ).toEqual({
      status: "ok",
      config: { type: undefined, command: "npx" },
      unknownKeys: [
        ["url", "https://a.example.com"],
        ["headers", { A: "1" }],
      ],
    });
    expect(
      parseOne({
        type: "sse",
        command: "npx",
        url: "https://b.example.com/sse",
        args: ["x"],
        env: { B: "2" },
      }),
    ).toEqual({
      status: "ok",
      config: { type: "sse", url: "https://b.example.com/sse" },
      unknownKeys: [
        ["command", "npx"],
        ["args", ["x"]],
        ["env", { B: "2" }],
      ],
    });
  });

  it.each([
    ["文字列", "npx some-server", 1],
    ["配列", ["npx", "some-server"], 1],
    ["null", null, 1],
    ["未知の type", { type: "websocket", url: "wss://ws.example.com" }, 1],
    ["文字列でない type", { type: 1, command: "npx" }, 1],
    ["command が無い stdio", { args: ["x"] }, 1],
    ["command が文字列でない", { command: ["npx"] }, 1],
    ["args が配列でない", { command: "npx", args: "-y pkg" }, 1],
    ["args に文字列以外", { command: "npx", args: ["--port", 8080] }, 1],
    ["env が配列", { command: "npx", env: ["A=1"] }, 1],
    ["env の値が文字列でない", { command: "npx", env: { PORT: 8080 } }, 1],
    ["url が無い http", { type: "http" }, 1],
    ["url が文字列でない sse", { type: "sse", url: 42 }, 1],
    ["headers の値が文字列でない", { type: "http", url: "https://x.example.com", headers: { X: 1 } }, 1],
    ["違反が 3 つ", { command: 1, args: "x", env: { A: 1 } }, 3],
    ["command が無く args も不正", { args: "x" }, 2],
  ])("%s は invalid になり、元の値と違反ごとの問題を持つ", (_, entry, problemCount) => {
    const parsed = invalid(parseOne(entry));

    expect(parsed.raw).toEqual(entry);
    expect(parsed.problems).toHaveLength(problemCount);
  });

  it("読めないエントリがあっても他のエントリは読める", () => {
    const servers = serversOf(`{"bad": 1, "good": {"command": "npx"}}`);

    expect([...servers]).toEqual([
      ["bad", { status: "invalid", raw: 1, problems: expect.any(Array) }],
      ["good", { status: "ok", config: { type: undefined, command: "npx" }, unknownKeys: [] }],
    ]);
  });

  it("__proto__ という名前のサーバーや env のキーも普通のキーとして残す", () => {
    const servers = serversOf(`{"__proto__": {"command": "npx", "env": {"__proto__": "x"}}}`);

    expect([...servers]).toEqual([
      [
        "__proto__",
        {
          status: "ok",
          config: { type: undefined, command: "npx", env: JSON.parse(`{"__proto__": "x"}`) },
          unknownKeys: [],
        },
      ],
    ]);
  });
});
