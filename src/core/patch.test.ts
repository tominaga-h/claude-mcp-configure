import { findNodeAtLocation, parseTree } from "jsonc-parser";
import { describe, expect, it } from "vitest";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import mcpJson from "../../tests/fixtures/mcp.json?raw";
import { serverPath, type JsonPath } from "./location";
import type { ParsedServer, ProjectPath, ServerConfig, ServerName } from "./model";
import { parseClaudeJson, parseMcpJson } from "./parse";
import { applyJsonEdits } from "./patch";
import { serverToJson } from "./serialize";

type Span = readonly [start: number, end: number];

/**
 * エントリが占める区間。前の兄弟の終わり（無ければ `{` の直後）から、
 * 次の兄弟の始まり（無ければ `}` の直前）まで。兄弟のバイトは含まない。
 */
function entrySpan(text: string, path: JsonPath): Span {
  const property = findNodeAtLocation(parseTree(text)!, [...path])?.parent;
  const object = property?.parent;
  if (!property || !object?.children) throw new Error(`no entry at ${JSON.stringify(path)}`);
  const index = object.children.indexOf(property);
  const previous = object.children[index - 1];
  const next = object.children[index + 1];
  return [
    previous ? previous.offset + previous.length : object.offset + 1,
    next ? next.offset : object.offset + object.length - 1,
  ];
}

/**
 * measured の span より前と後ろのバイトが、other でもそのまま先頭と末尾に残っていること。
 * つまり、共通の先頭が span の始まりまで、共通の末尾が span の終わりから届いている。
 */
function expectSameOutside(measured: string, other: string, [start, end]: Span) {
  const head = measured.slice(0, start);
  const tail = measured.slice(end);
  expect(other.length).toBeGreaterThanOrEqual(head.length + tail.length);
  expect(other.startsWith(head), "bytes before the entry changed").toBe(true);
  expect(other.endsWith(tail), "bytes after the entry changed").toBe(true);
}

/** 書き換わったのが after の entryPath のエントリの中だけであること。 */
function expectOnlyEntryWritten(before: string, after: string, entryPath: JsonPath) {
  expect(after).not.toBe(before);
  expectSameOutside(after, before, entrySpan(after, entryPath));
}

/** 書き換わったのが before の path のエントリの中だけであること。 */
function expectOnlyEntryRemoved(before: string, after: string, path: JsonPath) {
  expect(after).not.toBe(before);
  expectSameOutside(before, after, entrySpan(before, path));
}

type JsonObject = Record<string, unknown>;

function withValue(text: string, path: JsonPath, value: unknown): unknown {
  const root = JSON.parse(text) as JsonObject;
  let object = root;
  for (const key of path.slice(0, -1)) {
    object[key] ??= {};
    object = object[key] as JsonObject;
  }
  const last = path.at(-1)!;
  if (value === undefined) delete object[last];
  else object[last] = value;
  return root;
}

/** 書き換え後の JSON の値が、path を value にしたこと以外は元と同じであること。 */
function expectValues(before: string, after: string, path: JsonPath, value: unknown) {
  expect(JSON.parse(after)).toEqual(withValue(before, path, value));
}

function keysAt(text: string, path: JsonPath): string[] {
  const object = findNodeAtLocation(parseTree(text)!, [...path]);
  return (object?.children ?? []).map((property) => property.children![0].value as string);
}

function set(text: string, path: JsonPath, value: unknown): string {
  return applyJsonEdits(text, [{ path, value }]);
}

function remove(text: string, path: JsonPath): string {
  return applyJsonEdits(text, [{ path, value: undefined }]);
}

const user = (name: string): JsonPath => ["mcpServers", name];
const local = (project: string, name: string): JsonPath => [
  "projects",
  project,
  "mcpServers",
  name,
];

const stdio = { command: "node", args: ["server.js"], env: { TOKEN: "x" } };

describe("applyJsonEdits: user のサーバー", () => {
  it("既存のサーバーを差し替えると、そのエントリだけが変わる", () => {
    const path = user("filesystem");
    const after = set(claudeJson, path, stdio);

    expectOnlyEntryWritten(claudeJson, after, path);
    expectValues(claudeJson, after, path, stdio);
    expect(keysAt(after, ["mcpServers"])).toEqual(["github", "filesystem", "docs-search", "events"]);
  });

  it("新しいサーバーは末尾に足され、ほかのバイトは変わらない", () => {
    const path = user("new");
    const after = set(claudeJson, path, stdio);

    expectOnlyEntryWritten(claudeJson, after, path);
    expectValues(claudeJson, after, path, stdio);
    expect(keysAt(after, ["mcpServers"])).toEqual([
      "github",
      "filesystem",
      "docs-search",
      "events",
      "new",
    ]);
  });

  it("足したエントリは兄弟と同じ深さから 2 スペースずつ字下げされる", () => {
    const after = set(claudeJson, user("new"), {
      command: "x",
      args: ["a"],
      env: { K: "v" },
    });

    expect(after).toContain(
      [
        `    "events": {`,
        `      "type": "sse",`,
        `      "url": "https://events.example.com/sse"`,
        `    },`,
        `    "new": {`,
        `      "command": "x",`,
        `      "args": [`,
        `        "a"`,
        `      ],`,
        `      "env": {`,
        `        "K": "v"`,
        `      }`,
        `    }`,
        `  },`,
        `  "projects": {`,
      ].join("\n"),
    );
  });

  it.each(["github", "docs-search", "events"])("%s を消すと、そのエントリと区切りだけが消える", (name) => {
    const path = user(name);
    const after = remove(claudeJson, path);

    expectOnlyEntryRemoved(claudeJson, after, path);
    expectValues(claudeJson, after, path, undefined);
  });

  it("最後の 1 件を消すと mcpServers は {} として残る", () => {
    const before = `{\n  "mcpServers": {\n    "only": {\n      "command": "x"\n    }\n  },\n  "theme": "dark"\n}\n`;

    expect(remove(before, user("only"))).toBe(`{\n  "mcpServers": {},\n  "theme": "dark"\n}\n`);
  });

  it("名前を変えるときは、消してから新しい名前で足す（新しい名前は末尾）", () => {
    const after = applyJsonEdits(claudeJson, [
      { path: user("github"), value: undefined },
      { path: user("gh"), value: { type: "http", url: "https://api.example.com/mcp/" } },
    ]);

    expect(keysAt(after, ["mcpServers"])).toEqual(["filesystem", "docs-search", "events", "gh"]);
    expect(JSON.parse(after).mcpServers.gh).toEqual({
      type: "http",
      url: "https://api.example.com/mcp/",
    });
  });

  it("トップに mcpServers が無ければ作る", () => {
    const before = `{\n  "numStartups": 1\n}`;
    const after = set(before, user("s"), { command: "x" });

    expect(after).toBe(
      `{\n  "numStartups": 1,\n  "mcpServers": {\n    "s": {\n      "command": "x"\n    }\n  }\n}`,
    );
  });

  it("無いサーバーを消しても何も変わらない", () => {
    expect(remove(claudeJson, user("missing"))).toBe(claudeJson);
    expect(remove(claudeJson, local("/Users/nobody", "missing"))).toBe(claudeJson);
  });

  it("after を書くと、そのサーバーのすぐ後ろに足す", () => {
    const after = applyJsonEdits(claudeJson, [{ path: user("new"), value: stdio, after: "github" }]);

    expectOnlyEntryWritten(claudeJson, after, user("new"));
    expect(keysAt(after, ["mcpServers"])).toEqual(["github", "new", "filesystem", "docs-search", "events"]);
  });

  it("after が null なら先頭に足す", () => {
    const after = applyJsonEdits(claudeJson, [{ path: user("new"), value: stdio, after: null }]);

    expectOnlyEntryWritten(claudeJson, after, user("new"));
    expect(keysAt(after, ["mcpServers"])).toEqual(["new", "github", "filesystem", "docs-search", "events"]);
  });

  it("after のサーバーが無ければ末尾に足す", () => {
    const after = applyJsonEdits(claudeJson, [{ path: user("new"), value: stdio, after: "missing" }]);

    expect(keysAt(after, ["mcpServers"]).at(-1)).toBe("new");
  });

  describe("消したエントリを同じ位置に足すと、元のバイトに戻る", () => {
    // Claude Code と同じ 2 スペースの整形
    const formatted = `${JSON.stringify(
      {
        numStartups: 3,
        mcpServers: { first: { command: "a" }, middle: { type: "http", url: "https://m.example.com" }, last: stdio },
        projects: { "/p": { allowedTools: [], mcpServers: { only: { command: "o", args: ["x"] } } } },
      },
      null,
      2,
    )}\n`;
    const valueAt = (path: JsonPath) => path.reduce<JsonObject>((object, key) => object[key] as JsonObject, JSON.parse(formatted));

    it.each([
      ["先頭", user("first"), null],
      ["途中", user("middle"), "first"],
      ["末尾", user("last"), "middle"],
      ["ただ 1 件の local", local("/p", "only"), undefined],
    ] as const)("%s", (_, path, previous) => {
      const value = valueAt(path);
      const removed = remove(formatted, path);

      expect(applyJsonEdits(removed, [{ path, value, after: previous }])).toBe(formatted);
    });
  });
});

describe("applyJsonEdits: local のサーバー", () => {
  it("mcpServers を持つプロジェクトのサーバーを差し替える", () => {
    const path = local("/Users/alice/dev/my-app", "db");
    const after = set(claudeJson, path, stdio);

    expectOnlyEntryWritten(claudeJson, after, path);
    expectValues(claudeJson, after, path, stdio);
  });

  it("空の mcpServers に足す", () => {
    const path = local("/Users/alice/dev/empty-mcp", "s");
    const after = set(claudeJson, path, stdio);

    expectOnlyEntryWritten(claudeJson, after, path);
    expectValues(claudeJson, after, path, stdio);
    expect(after).toContain(
      `    "/Users/alice/dev/empty-mcp": {\n      "mcpServers": {\n        "s": {\n          "command": "node",`,
    );
  });

  it("mcpServers を持たないプロジェクトには、mcpServers を末尾に足す", () => {
    const path = local("/Users/alice", "s");
    const after = set(claudeJson, path, stdio);

    expectOnlyEntryWritten(claudeJson, after, ["projects", "/Users/alice", "mcpServers"]);
    expectValues(claudeJson, after, path, stdio);
  });

  it("projects に無いパスには {\"mcpServers\": {…}} だけのエントリを作る（F-64）", () => {
    const after = set(claudeJson, local("/Users/alice/new", "s"), stdio);

    expectOnlyEntryWritten(claudeJson, after, ["projects", "/Users/alice/new"]);
    expect(JSON.parse(after).projects["/Users/alice/new"]).toEqual({ mcpServers: { s: stdio } });
    expect(after).toContain(
      [
        `    "/Users/alice/new": {`,
        `      "mcpServers": {`,
        `        "s": {`,
        `          "command": "node",`,
      ].join("\n"),
    );
  });

  it("projects そのものが無ければ作る", () => {
    const before = `{\n  "numStartups": 1\n}\n`;
    const after = set(before, local("/p", "s"), { command: "x" });

    expect(JSON.parse(after)).toEqual({
      numStartups: 1,
      projects: { "/p": { mcpServers: { s: { command: "x" } } } },
    });
    expectOnlyEntryWritten(before, after, ["projects"]);
  });

  it("disabledMcpjsonServers を差し替える", () => {
    const path = ["projects", "/Users/alice/dev/my-app", "disabledMcpjsonServers"];
    const after = set(claudeJson, path, ["browser", "tickets"]);

    expectOnlyEntryWritten(claudeJson, after, path);
    expectValues(claudeJson, after, path, ["browser", "tickets"]);
  });

  it("disabledMcpjsonServers が無いプロジェクトには足す", () => {
    const path = ["projects", "/Users/alice/tmp/scratch", "disabledMcpjsonServers"];
    const after = set(claudeJson, path, ["x"]);

    expectOnlyEntryWritten(claudeJson, after, path);
    expectValues(claudeJson, after, path, ["x"]);
  });
});

describe("applyJsonEdits: 数字だけの名前", () => {
  const before = [
    `{`,
    `  "mcpServers": {`,
    `    "b": { "command": "b" },`,
    `    "1": { "command": "one" },`,
    `    "a": { "command": "a" }`,
    `  }`,
    `}`,
  ].join("\n");

  it("差し替えても、ほかのエントリはファイルの順のまま", () => {
    const after = set(before, user("1"), { command: "uno" });

    expectOnlyEntryWritten(before, after, user("1"));
    expect(keysAt(after, ["mcpServers"])).toEqual(["b", "1", "a"]);
    expect(JSON.parse(after).mcpServers["1"]).toEqual({ command: "uno" });
  });

  it("足すと末尾に入る", () => {
    const after = set(before, user("2"), { command: "two" });

    expectOnlyEntryWritten(before, after, user("2"));
    expect(keysAt(after, ["mcpServers"])).toEqual(["b", "1", "a", "2"]);
  });

  it("消すとそのエントリだけが消える", () => {
    const after = remove(before, user("1"));

    expectOnlyEntryRemoved(before, after, user("1"));
    expect(keysAt(after, ["mcpServers"])).toEqual(["b", "a"]);
  });
});

describe("applyJsonEdits: 書式が変わった兄弟のエントリ", () => {
  const compact = `"first": {"command":"x"}`;
  const odd = `"odd" :  { "command" : "y" ,"args":[ "1" ] }`;
  const compactLast = `"last":{"command":"z"}`;
  const before = `{\n  "mcpServers": {\n    ${compact},\n    ${odd},\n    ${compactLast}\n  },\n  "n":1.50\n}\n`;

  it.each<[string, (text: string) => string, string[]]>([
    ["末尾に足す", (text) => set(text, user("new"), { command: "n" }), [compact, odd, compactLast]],
    ["先頭を消す", (text) => remove(text, user("first")), [odd, compactLast]],
    ["真ん中を消す", (text) => remove(text, user("odd")), [compact, compactLast]],
    ["末尾を消す", (text) => remove(text, user("last")), [compact, odd]],
    ["真ん中を差し替える", (text) => set(text, user("odd"), { command: "w" }), [compact, compactLast]],
  ])("%s と、触っていない兄弟は 1 バイトも変わらない", (_, edit, untouched) => {
    const after = edit(before);

    for (const sibling of untouched) expect(after).toContain(sibling);
    expect(after.endsWith(`\n  },\n  "n":1.50\n}\n`)).toBe(true);
  });

  it("先頭を消すと、次のエントリが先頭の位置に来る", () => {
    expect(remove(before, user("first"))).toBe(
      `{\n  "mcpServers": {\n    ${odd},\n    ${compactLast}\n  },\n  "n":1.50\n}\n`,
    );
  });

  it("末尾を消すと、前のエントリのあとのカンマも消える", () => {
    expect(remove(before, user("last"))).toBe(
      `{\n  "mcpServers": {\n    ${compact},\n    ${odd}\n  },\n  "n":1.50\n}\n`,
    );
  });
});

describe("applyJsonEdits: 400KB を超えるファイル", () => {
  function largeClaudeJson(): string {
    const projects = Array.from({ length: 500 }, (_, i) => {
      const history = Array.from(
        { length: 10 },
        (_, j) => `        { "display": "prompt ${i}-${j} caf\\u00e9", "pastedContents": {} }`,
      );
      const servers =
        i === 250 ? `,\n      "mcpServers": {\n        "db": {\n          "command": "pg"\n        }\n      }` : "";
      return [
        `    "/Users/alice/dev/p${i}": {`,
        `      "allowedTools": [],`,
        `      "history": [\n${history.join(",\n")}\n      ],`,
        `      "lastCost": 1.50,`,
        `      "lastDuration": 1e3,`,
        `      "lastTotalInputTokens": 12000${servers}`,
        `    }`,
      ].join("\n");
    });
    return [
      `{`,
      `  "numStartups": 42,`,
      `  "ratio": 0.10,`,
      `  "mcpServers": {`,
      `    "github": {\n      "type": "http",\n      "url": "https://api.example.com/mcp/"\n    },`,
      `    "fs": {\n      "command": "npx"\n    }`,
      `  },`,
      `  "projects": {\n${projects.join(",\n")}\n  },`,
      `  "userID": "0000"`,
      `}`,
      ``,
    ].join("\n");
  }

  const before = largeClaudeJson();

  it("user のサーバーを差し替えても、そのエントリの外は 1 バイトも変わらない", () => {
    expect(before.length).toBeGreaterThan(400_000);
    const path = user("github");
    const after = set(before, path, { type: "http", url: "https://new.example.com/mcp" });

    expectOnlyEntryWritten(before, after, path);
    expectValues(before, after, path, { type: "http", url: "https://new.example.com/mcp" });
  });

  it("途中のプロジェクトに local のサーバーを足しても、そのエントリの外は 1 バイトも変わらない", () => {
    const path = local("/Users/alice/dev/p250", "cache");
    const after = set(before, path, { command: "redis" });

    expectOnlyEntryWritten(before, after, path);
    expectValues(before, after, path, { command: "redis" });
    expect(after).toContain(
      `        "db": {\n          "command": "pg"\n        },\n        "cache": {\n          "command": "redis"\n        }\n      }\n    },`,
    );
  });
});

describe("serverToJson → applyJsonEdits → parse の往復", () => {
  function roundTrip(
    label: string,
    config: ServerConfig,
    unknownKeys: Array<readonly [string, unknown]>,
  ) {
    return { label, config, unknownKeys, value: serverToJson(config, unknownKeys) };
  }

  const cases = [
    roundTrip(
      "type 無しの stdio と不明なキー",
      { type: undefined, command: "uvx", args: ["pkg"], env: { A: "1" } },
      [
        ["timeout", 30],
        ["__proto__", { nested: true }],
      ],
    ),
    roundTrip("sse と headers", { type: "sse", url: "https://example.com/sse", headers: { H: "v" } }, []),
    roundTrip("type 付きの stdio", { type: "stdio", command: "node" }, [["disabled", false]]),
  ];

  const ok = (server: ParsedServer | undefined) => {
    if (server?.status !== "ok") throw new Error(`expected ok: ${JSON.stringify(server)}`);
    return { config: server.config, unknownKeys: server.unknownKeys };
  };

  it.each(cases)("user: $label", ({ config, unknownKeys, value }) => {
    const name = "added" as ServerName;
    const text = set(claudeJson, serverPath({ scope: "user" }, name), value);
    const model = parseClaudeJson(text);
    if (!model.ok) throw new Error(JSON.stringify(model.error));

    expect(ok(model.value.user.get(name))).toEqual({ config, unknownKeys });
  });

  it.each(cases)("local（新しいプロジェクト）: $label", ({ config, unknownKeys, value }) => {
    const name = "added" as ServerName;
    const project = "/Users/alice/new" as ProjectPath;
    const text = set(claudeJson, serverPath({ scope: "local", project }, name), value);
    const model = parseClaudeJson(text);
    if (!model.ok) throw new Error(JSON.stringify(model.error));

    expect(ok(model.value.projects.get(project)?.servers.get(name))).toEqual({ config, unknownKeys });
  });

  it.each(cases)("project（.mcp.json）: $label", ({ config, unknownKeys, value }) => {
    const name = "browser" as ServerName;
    const project = "/Users/alice/dev/my-app" as ProjectPath;
    const text = set(mcpJson, serverPath({ scope: "project", project }, name), value);
    const model = parseMcpJson(text);
    if (!model.ok) throw new Error(JSON.stringify(model.error));

    expect(ok(model.value.servers.get(name))).toEqual({ config, unknownKeys });
    expect(text.startsWith(`{\n  "$schema": "https://example.com/schemas/mcp.json",\n`)).toBe(true);
  });
});
