import { describe, expect, it } from "vitest";
import mcpJson from "../../tests/fixtures/mcp.json?raw";
import type { ParsedServer, ParseError, ParseResult, ServerMap } from "./model";
import { parseMcpJson } from "./parse";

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

  it("壊れた JSON は invalid-json", () => {
    expect(failure(parseMcpJson(`{"mcpServers": {`)).kind).toBe("invalid-json");
  });

  it.each([`[]`, `null`, `"text"`, `42`])("トップが %s なら not-an-object", (text) => {
    expect(failure(parseMcpJson(text)).kind).toBe("not-an-object");
  });

  it.each([`[]`, `null`, `"text"`])("mcpServers が %s なら invalid-field", (value) => {
    expect(failure(parseMcpJson(`{"mcpServers": ${value}}`))).toMatchObject({
      kind: "invalid-field",
      path: "mcpServers",
    });
  });
});

const scopes: Record<string, (servers: string) => ServerMap> = {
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
