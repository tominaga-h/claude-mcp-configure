import { describe, expect, it } from "vitest";
import { backupFileName, backupsToPrune } from "./backup";

const claudeJson = "/Users/alice/.claude.json";

/** 2026-01-01 から minutes 分ずつずらした時刻。 */
function minutesLater(minutes: number): Date {
  return new Date(Date.UTC(2026, 0, 1) + minutes * 60_000);
}

function backups(source: string, count: number, offset = 0): string[] {
  return Array.from({ length: count }, (_, i) => backupFileName(source, minutesLater(offset + i)));
}

/** 並び順に頼っていないことを確かめるため、決まった順で混ぜる。 */
function shuffled<T>(items: readonly T[]): T[] {
  return items
    .map((item, i) => [(i * 41) % 101, item] as const)
    .sort(([a], [b]) => a - b)
    .map(([, item]) => item);
}

describe("backupFileName", () => {
  it("元のパスを符号化した名前に UTC のミリ秒までの日時を付ける", () => {
    const at = new Date(Date.UTC(2026, 11, 13, 1, 2, 3, 4));

    expect(backupFileName(claudeJson, at)).toBe("%2FUsers%2Falice%2F.claude.json.20261213T010203004Z");
  });

  it("文字列として並べると日時の順になる", () => {
    const times = [
      new Date(Date.UTC(2026, 1, 9, 23, 59, 59, 999)),
      new Date(Date.UTC(2026, 1, 10, 0, 0, 0, 0)),
      new Date(Date.UTC(2026, 1, 10, 0, 0, 0, 10)),
      new Date(Date.UTC(2026, 1, 10, 0, 0, 0, 100)),
      new Date(Date.UTC(2026, 9, 1, 9, 0, 0, 0)),
      new Date(Date.UTC(2026, 9, 1, 10, 0, 0, 0)),
      new Date(Date.UTC(2027, 0, 1, 0, 0, 0, 0)),
    ];
    const names = times.map((at) => backupFileName(claudeJson, at));

    expect(shuffled(names).sort()).toEqual(names);
  });
});

describe("backupsToPrune", () => {
  it("20 世代までは何も消さない", () => {
    expect(backupsToPrune(shuffled(backups(claudeJson, 20)), claudeJson)).toEqual([]);
  });

  it("25 世代あれば、古い 5 つを古い順に返す", () => {
    const names = backups(claudeJson, 25);

    expect(backupsToPrune(shuffled(names), claudeJson)).toEqual(names.slice(0, 5));
  });

  it("ほかのファイルのバックアップは数えず、返さない", () => {
    const mine = backups(claudeJson, 21, 100);
    const others = backups("/Users/alice/dev/my-app/.mcp.json", 30);

    expect(backupsToPrune(shuffled([...others, ...mine]), claudeJson)).toEqual([mine[0]]);
    expect(backupsToPrune(mine, "/Users/alice/dev/my-app/.mcp.json")).toEqual([]);
  });

  it("別のプロジェクトの .mcp.json は、パスの頭が同じでも混ざらない", () => {
    const parent = backups("/a/.mcp.json", 21);
    const child = backups("/a/b/.mcp.json", 22);
    const lookalike = backups("/a/.mcp.json.old/.mcp.json", 23);
    const all = shuffled([...parent, ...child, ...lookalike]);

    expect(backupsToPrune(all, "/a/.mcp.json")).toEqual(parent.slice(0, 1));
    expect(backupsToPrune(all, "/a/b/.mcp.json")).toEqual(child.slice(0, 2));
    expect(backupsToPrune(all, "/a/.mcp.json.old/.mcp.json")).toEqual(lookalike.slice(0, 3));
  });

  it("長いパスでも名前は 255 バイトに収まり、末尾が同じ別のパスとは混ざらない", () => {
    // 日本語のディレクトリ名は符号化すると 1 文字 9 バイト。濁点が分かれた NFD ではさらに長い
    const dir = "/Users/alice/Documents/プロジェクト/顧客管理システム/バックエンド".normalize("NFD");
    const alice = `${dir}/.mcp.json`;
    const bob = `${dir.replace("alice", "bob")}/.mcp.json`;
    const names = [...backups(alice, 21), ...backups(bob, 22)];

    for (const name of names) expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
    expect(backupsToPrune(shuffled(names), alice)).toEqual(backups(alice, 1));
    expect(backupsToPrune(shuffled(names), bob)).toEqual(backups(bob, 2));
  });

  it("日時の形をしていない名前は無視する", () => {
    const names = backups(claudeJson, 21);
    const prefix = "%2FUsers%2Falice%2F.claude.json";
    const garbage = [
      ".DS_Store",
      prefix,
      `${prefix}.`,
      `${prefix}.tmp`,
      `${prefix}.20260101T000000000`,
      `${prefix}.20260101T0000000000Z`,
      `${prefix}.20260101T000000000Z.tmp`,
      `${prefix}.00000000T000000000Z.bak`,
      "/Users/alice/.claude.json.20250101T000000000Z",
    ];

    expect(backupsToPrune(shuffled([...garbage, ...names]), claudeJson)).toEqual([names[0]]);
  });
});
