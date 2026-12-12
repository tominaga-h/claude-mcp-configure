import { describe, expect, it } from "vitest";
import type { ParsedServer, ServerMap, ServerName } from "./model";
import { copyName, predecessor, putServer, withoutServer } from "./transfer";

const server = (command: string): ParsedServer => ({ status: "ok", config: { type: undefined, command }, unknownKeys: [] });
const name = (text: string) => text as ServerName;
const servers: ServerMap = new Map([
  [name("a"), server("a")],
  [name("b"), server("b")],
  [name("c"), server("c")],
]);

describe("predecessor", () => {
  it("すぐ前の名前を返し、先頭なら null、無ければ undefined", () => {
    expect(predecessor(servers, name("b"))).toBe("a");
    expect(predecessor(servers, name("a"))).toBeNull();
    expect(predecessor(servers, name("z"))).toBeUndefined();
  });
});

describe("putServer", () => {
  it("同じ名前があれば、その位置で置き換える", () => {
    const next = putServer(servers, name("b"), server("new"), null);

    expect([...next.keys()]).toEqual(["a", "b", "c"]);
    expect(next.get(name("b"))).toEqual(server("new"));
  });

  it.each([
    ["after のすぐ後ろ", "a", ["a", "x", "b", "c"]],
    ["null なら先頭", null, ["x", "a", "b", "c"]],
    ["undefined なら末尾", undefined, ["a", "b", "c", "x"]],
    ["after が無ければ末尾", "missing", ["a", "b", "c", "x"]],
  ] as const)("無い名前は %s に入れる", (_, after, order) => {
    expect([...putServer(servers, name("x"), server("x"), after as ServerName | null | undefined).keys()]).toEqual(order);
  });

  it("元の Map は変えない", () => {
    putServer(servers, name("x"), server("x"), "a" as ServerName);
    withoutServer(servers, name("a"));

    expect([...servers.keys()]).toEqual(["a", "b", "c"]);
  });
});

describe("copyName", () => {
  it("<名前>-copy にし、重なれば -copy-2、-copy-3 と数を増やす", () => {
    expect(copyName(name("github"), new Set(["github"]))).toBe("github-copy");
    expect(copyName(name("github"), new Set(["github", "github-copy"]))).toBe("github-copy-2");
    expect(copyName(name("github"), new Set(["github", "github-copy", "github-copy-2"]))).toBe("github-copy-3");
  });
});
