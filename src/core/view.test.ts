import { describe, expect, it } from "vitest";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import type { ParsedServer, ParseError, ServerMap, ServerName } from "./model";
import { parseClaudeJson } from "./parse";
import { serverToJson } from "./serialize";
import { filterServers, jsonTokens, MASK, parseErrorMessage, previewLines, serverSummary } from "./view";

function userServers(text: string): ServerMap {
  const result = parseClaudeJson(text);
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.error)}`);
  return result.value.user;
}

const fixture = userServers(claudeJson);

const withInvalid = userServers(`{
  "mcpServers": {
    "broken": { "command": 42, "env": { "TOKEN": "s3cret" } },
    "remote": { "type": "http", "url": "https://broken.example.com/mcp" }
  }
}`);

function server(servers: ServerMap, name: string): ParsedServer {
  const found = servers.get(name as ServerName);
  if (!found) throw new Error(`no server named ${name}`);
  return found;
}

function names(entries: ReadonlyArray<readonly [ServerName, ParsedServer]>): string[] {
  return entries.map(([name]) => name);
}

describe("filterServers", () => {
  it("空の検索語ならファイルの順のまま全件を返す", () => {
    expect(names(filterServers(fixture, ""))).toEqual(["github", "filesystem", "docs-search", "events"]);
    expect(names(filterServers(fixture, "  "))).toEqual(["github", "filesystem", "docs-search", "events"]);
  });

  it("名前の部分一致で絞り込む", () => {
    expect(names(filterServers(fixture, "search"))).toEqual(["docs-search"]);
  });

  it("stdio は command の部分一致でも絞り込む", () => {
    expect(names(filterServers(fixture, "uvx"))).toEqual(["docs-search"]);
  });

  it("http / sse は URL の部分一致でも絞り込み、ファイルの順を保つ", () => {
    expect(names(filterServers(fixture, "example.com"))).toEqual(["github", "events"]);
  });

  it("大文字と小文字を区別しない", () => {
    expect(names(filterServers(fixture, "GitHub"))).toEqual(["github"]);
    expect(names(filterServers(fixture, "NPX"))).toEqual(["filesystem"]);
  });

  it("args や env の値では一致しない", () => {
    expect(filterServers(fixture, "@example/fs-mcp")).toEqual([]);
    expect(filterServers(fixture, "us-east-1")).toEqual([]);
  });

  it("読み取れないエントリは名前だけで一致する", () => {
    expect(names(filterServers(withInvalid, "brok"))).toEqual(["broken", "remote"]);
    expect(names(filterServers(withInvalid, "42"))).toEqual([]);
  });
});

describe("serverSummary", () => {
  it("stdio は command と args を空白でつなぐ", () => {
    expect(serverSummary(server(fixture, "filesystem"))).toBe("npx -y @example/fs-mcp /Users/alice/notes");
  });

  it("args の無い stdio は command だけ", () => {
    const servers = userServers(`{"mcpServers": {"plain": {"command": "node"}}}`);
    expect(serverSummary(server(servers, "plain"))).toBe("node");
  });

  it("http / sse は URL", () => {
    expect(serverSummary(server(fixture, "github"))).toBe("https://api.example.com/mcp/");
    expect(serverSummary(server(fixture, "events"))).toBe("https://events.example.com/sse");
  });

  it("読み取れないエントリは設定の値を出さない", () => {
    const summary = serverSummary(server(withInvalid, "broken"));
    expect(summary).not.toContain("42");
    expect(summary).not.toContain("s3cret");
  });
});

describe("previewLines", () => {
  it("エントリを mcpServers に包み、収まる配列とオブジェクトは 1 行にする。伏せ字なら env の値だけを伏せる", () => {
    expect(previewLines("docs-search" as ServerName, server(fixture, "docs-search"), { mask: true })).toEqual([
      `{`,
      `  "mcpServers": {`,
      `    "docs-search": {`,
      `      "command": "uvx",`,
      `      "args": ["docs-search-mcp@latest"],`,
      `      "env": { "DOCS_REGION": "${MASK}" },`,
      `      "SomeTool": {`,
      `        "type": "http",`,
      `        "url": "https://tools.example.com/mcp"`,
      `      }`,
      `    }`,
      `  }`,
      `}`,
    ]);
  });

  it("伏せ字なら headers の値を伏せる", () => {
    expect(previewLines("github" as ServerName, server(fixture, "github"), { mask: true })).toEqual([
      `{`,
      `  "mcpServers": {`,
      `    "github": {`,
      `      "type": "http",`,
      `      "url": "https://api.example.com/mcp/",`,
      `      "headers": { "Authorization": "${MASK}" }`,
      `    }`,
      `  }`,
      `}`,
    ]);
  });

  it("1 行に収まらない配列とオブジェクトは開いて書く", () => {
    const servers = userServers(`{"mcpServers": {"long": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/alice/Documents"],
      "env": {}
    }}}`);

    expect(previewLines("long" as ServerName, server(servers, "long"), { mask: true })).toEqual([
      `{`,
      `  "mcpServers": {`,
      `    "long": {`,
      `      "command": "npx",`,
      `      "args": [`,
      `        "-y",`,
      `        "@modelcontextprotocol/server-filesystem",`,
      `        "/Users/alice/Documents"`,
      `      ],`,
      `      "env": {}`,
      `    }`,
      `  }`,
      `}`,
    ]);
  });

  it("1 行にするかは、字下げとキーを含めた行の長さで決める", () => {
    const servers = userServers(`{"mcpServers": {"s": {
      "command": "npx",
      "args": ["-y", "@ex/fs-mcp", "/Users/al"],
      "a-much-longer-key-name": ["-y", "@example/fs-mcp"]
    }}}`);

    const lines = previewLines("s" as ServerName, server(servers, "s"), { mask: true });

    expect(lines).toContain(`      "args": ["-y", "@ex/fs-mcp", "/Users/al"],`);
    expect(lines).toContain(`      "a-much-longer-key-name": [`);
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(50);
  });

  it("伏せ字にしなければ env と headers の値をそのまま出す", () => {
    const github = previewLines("github" as ServerName, server(fixture, "github"), { mask: false });
    const docs = previewLines("docs-search" as ServerName, server(fixture, "docs-search"), { mask: false });

    expect(github).toContain(`        "Authorization": "Bearer ghp_FAKE"`);
    expect(docs).toContain(`      "env": { "DOCS_REGION": "us-east-1" },`);
  });

  it("type の無い stdio に type を足さない", () => {
    const lines = previewLines("filesystem" as ServerName, server(fixture, "filesystem"), { mask: true });
    expect(lines.join("\n")).not.toContain(`"type"`);
  });

  it("読み取れないエントリは元の値をそのまま出す", () => {
    expect(previewLines("broken" as ServerName, server(withInvalid, "broken"), { mask: false })).toEqual([
      `{`,
      `  "mcpServers": {`,
      `    "broken": {`,
      `      "command": 42,`,
      `      "env": { "TOKEN": "s3cret" }`,
      `    }`,
      `  }`,
      `}`,
    ]);
  });

  it("読み取れないエントリでも、伏せ字なら env の値を伏せる", () => {
    const lines = previewLines("broken" as ServerName, server(withInvalid, "broken"), { mask: true });

    expect(lines).toContain(`      "env": { "TOKEN": "${MASK}" }`);
    expect(lines.join("\n")).not.toContain("s3cret");
  });

  it("どの行をつないでも同じ値の JSON に戻る", () => {
    const lines = previewLines("docs-search" as ServerName, server(fixture, "docs-search"), { mask: false });
    const entry = server(fixture, "docs-search");
    if (entry.status !== "ok") throw new Error("expected a readable entry");

    expect(JSON.parse(lines.join("\n"))).toEqual({
      mcpServers: { "docs-search": JSON.parse(JSON.stringify(serverToJson(entry.config, entry.unknownKeys))) },
    });
  });

  it("モデルを書き換えない", () => {
    const github = server(fixture, "github");
    const before = structuredClone(github);
    previewLines("github" as ServerName, github, { mask: true });

    expect(github).toEqual(before);
  });
});

describe("parseErrorMessage", () => {
  it.each<ParseError>([
    { kind: "invalid-json", message: "Unexpected end of JSON input" },
    { kind: "not-an-object" },
    { kind: "invalid-field", path: "mcpServers", message: "must be an object" },
  ])("$kind を含める", (error) => {
    expect(parseErrorMessage(error)).toContain(error.kind);
  });
});

describe("jsonTokens", () => {
  it("キーと文字列の値を分け、つなぐと元の行に戻る", () => {
    const line = `  "args": ["-y", "a \\"quoted\\" b"],`;
    const tokens = jsonTokens(line);

    expect(tokens.map((token) => token.text).join("")).toBe(line);
    expect(tokens.filter((token) => token.kind === "key").map((token) => token.text)).toEqual([`"args"`]);
    expect(tokens.filter((token) => token.kind === "string").map((token) => token.text)).toEqual([
      `"-y"`,
      `"a \\"quoted\\" b"`,
    ]);
  });

  it("数値・true / false / null は literal にする。文字列の中の数字は分けない", () => {
    const tokens = jsonTokens(`  "timeout": 30, "on": true, "x": null, "port": "8080"`);

    expect(tokens.filter((token) => token.kind === "literal").map((token) => token.text)).toEqual(["30", "true", "null"]);
    expect(tokens.filter((token) => token.kind === "string").map((token) => token.text)).toEqual([`"8080"`]);
  });

  it("プレビューのどの行も、つなぐと元に戻る", () => {
    const lines = previewLines("docs-search" as ServerName, server(fixture, "docs-search"), { mask: true });

    expect(lines.map((line) => jsonTokens(line).map((token) => token.text).join(""))).toEqual(lines);
  });
});
