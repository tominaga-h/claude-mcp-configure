import { describe, expect, it } from "vitest";
import {
  groupStash,
  parseRegisteredProjects,
  parseStash,
  serializeRegisteredProjects,
  serializeStash,
  stashEntries,
  type StashEntry,
} from "./appdata";
import { refKey, stashKey } from "./location";
import type { ParsedServer, ProjectPath, ServerName } from "./model";

const paths = ["/Users/alice/dev/b", "/Users/alice/dev/a"] as ProjectPath[];

describe("parseRegisteredProjects", () => {
  it("書き出したテキストを読むと、同じパスが同じ順に戻る", () => {
    expect(parseRegisteredProjects(serializeRegisteredProjects(paths))).toEqual(paths);
  });

  it("ファイルが無ければ空", () => {
    expect(parseRegisteredProjects(null)).toEqual([]);
  });

  it.each([
    ["JSON として読めない", `{"projects": ["/a"`],
    ["オブジェクトでない", `["/a"]`],
    ["projects が配列でない", `{"projects": "/a"}`],
    ["projects が無い", `{}`],
  ])("%s ときは空", (_, text) => {
    expect(parseRegisteredProjects(text)).toEqual([]);
  });

  it("文字列でないものと空の文字列を捨て、重複は最初の 1 つだけ残す", () => {
    expect(parseRegisteredProjects(`{"projects": ["/a", 1, "", null, "/b", "/a"]}`)).toEqual(["/a", "/b"]);
  });
});

describe("serializeRegisteredProjects", () => {
  it("2 スペースで整形し、末尾に改行を入れる", () => {
    expect(serializeRegisteredProjects(["/a"] as ProjectPath[])).toBe(`{\n  "projects": [\n    "/a"\n  ]\n}\n`);
  });
});

describe("parseStash / serializeStash", () => {
  const github: ParsedServer = {
    status: "ok",
    config: { type: "http", url: "https://api.example.com/mcp/", headers: { Authorization: "Bearer x" } },
    unknownKeys: [["AquaVoice", { enabled: true }]],
  };
  const db: ParsedServer = { status: "ok", config: { type: undefined, command: "node", args: ["db.js"] }, unknownKeys: [] };
  const entries: StashEntry[] = [
    { location: { scope: "user" }, name: "github" as ServerName, server: github, after: null },
    { location: { scope: "local", project: "/Users/alice/dev/a" as ProjectPath }, name: "db" as ServerName, server: db, after: "x" as ServerName },
    { location: { scope: "local", project: "/Users/alice/dev/a" as ProjectPath }, name: "plain" as ServerName, server: db },
  ];

  it("書き出したテキストを読むと、同じ場所・名前・設定・位置が同じ順に戻る", () => {
    expect(parseStash(serializeStash(entries))).toEqual(entries);
  });

  it("設定は ~/.claude.json に書く形（フォームで扱わないキーも含む）で書く", () => {
    const written = JSON.parse(serializeStash(entries.slice(0, 1)));

    expect(written).toEqual({
      servers: [
        {
          location: { scope: "user" },
          name: "github",
          after: null,
          config: {
            type: "http",
            url: "https://api.example.com/mcp/",
            headers: { Authorization: "Bearer x" },
            AquaVoice: { enabled: true },
          },
        },
      ],
    });
  });

  it("ファイルが無ければ空", () => {
    expect(parseStash(null)).toEqual([]);
  });

  it.each([
    ["JSON として読めない", `{"servers": [`],
    ["オブジェクトでない", `[]`],
    ["servers が配列でない", `{"servers": {}}`],
  ])("%s ときは空", (_, text) => {
    expect(parseStash(text)).toEqual([]);
  });

  it("場所・名前・設定のどれかが読めない要素は捨て、同じ場所と名前の重複は最初の 1 つだけ残す", () => {
    const text = JSON.stringify({
      servers: [
        { location: { scope: "user" }, name: "a", config: { command: "first" } },
        { location: { scope: "project", project: "/p" }, name: "b", config: { command: "x" } },
        { location: { scope: "local" }, name: "c", config: { command: "x" } },
        { location: { scope: "user" }, name: "", config: { command: "x" } },
        { location: { scope: "user" }, name: "d" },
        { location: { scope: "user" }, name: "a", config: { command: "second" } },
        "junk",
      ],
    });

    expect(parseStash(text).map(({ name, server }) => [name, server.status === "ok" && server.config])).toEqual([
      ["a", { type: undefined, command: "first" }],
    ]);
  });

  it("形が正しくない設定は invalid として残し、書き出すと読んだときの値のまま戻る", () => {
    const text = JSON.stringify({ servers: [{ location: { scope: "user" }, name: "broken", config: { command: 42 } }] });
    const [entry] = parseStash(text);

    expect(entry.server.status).toBe("invalid");
    expect(JSON.parse(serializeStash([entry])).servers[0].config).toEqual({ command: 42 });
  });
});

describe("groupStash / stashEntries", () => {
  const server: ParsedServer = { status: "ok", config: { type: undefined, command: "x" }, unknownKeys: [] };
  const local = { scope: "local", project: "/p" as ProjectPath } as const;

  it("退避先のキーごとに分け、位置は refKey で引ける", () => {
    const { servers, after } = groupStash([
      { location: local, name: "b" as ServerName, server, after: "a" as ServerName },
      { location: { scope: "user" }, name: "u" as ServerName, server },
    ]);

    expect([...servers.keys()]).toEqual([stashKey(local), stashKey({ scope: "user" })]);
    expect(after.get(refKey({ location: stashKey(local), name: "b" as ServerName }))).toBe("a");
    expect(after.has(refKey({ location: stashKey({ scope: "user" }), name: "u" as ServerName }))).toBe(false);
  });

  it("グローバル、続いてプロジェクトのパスの順に並べ、位置が分からないものは after を書かない", () => {
    const map = new Map([["s" as ServerName, server]]);
    const entries = stashEntries(
      [
        [stashKey({ scope: "local", project: "/z" as ProjectPath }), map],
        [stashKey({ scope: "user" }), map],
        [stashKey(local), map],
      ],
      (key) => (key === stashKey(local) ? null : undefined),
    );

    expect(entries.map(({ location, after }) => [location, after])).toEqual([
      [{ scope: "user" }, undefined],
      [local, null],
      [{ scope: "local", project: "/z" }, undefined],
    ]);
    expect(JSON.parse(serializeStash(entries)).servers[0]).not.toHaveProperty("after");
  });
});
