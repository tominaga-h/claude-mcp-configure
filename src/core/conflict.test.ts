import { describe, expect, it } from "vitest";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import { findConflicts } from "./conflict";
import type { JsonPath } from "./location";

const github: JsonPath = ["mcpServers", "github"];
const added: JsonPath = ["mcpServers", "added"];
const db: JsonPath = ["projects", "/Users/alice/dev/my-app", "mcpServers", "db"];
const disabled: JsonPath = ["projects", "/Users/alice/dev/my-app", "disabledMcpjsonServers"];

function edited(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`fixture does not contain ${from}`);
  return text.replace(from, to);
}

describe("findConflicts", () => {
  it("外部で何も変わっていなければ競合しない（どちらにも無いパスも含む）", () => {
    expect(findConflicts(claudeJson, claudeJson, [github, added, db, disabled])).toEqual([]);
  });

  it("編集していないキーが外部で変わっても競合しない", () => {
    const latest = edited(claudeJson, `"numStartups": 42`, `"numStartups": 43`);

    expect(findConflicts(claudeJson, latest, [github, db])).toEqual([]);
  });

  it("編集していない兄弟のサーバーが外部で変わっても競合しない", () => {
    const latest = edited(
      claudeJson,
      `"url": "https://events.example.com/sse"`,
      `"url": "https://events.example.com/v2/sse"`,
    );

    expect(findConflicts(claudeJson, latest, [github])).toEqual([]);
  });

  it("編集したサーバーが外部で変わったら、そのパスが競合する", () => {
    const latest = edited(claudeJson, `"Bearer ghp_FAKE"`, `"Bearer ghp_ROTATED"`);

    expect(findConflicts(claudeJson, latest, [github, db])).toEqual([github]);
  });

  it("編集したサーバーが外部で消されたら競合する", () => {
    const latest = edited(
      claudeJson,
      `"/Users/alice/dev/my-app": {\n      "allowedTools": [],\n      "mcpServers": {`,
      `"/Users/alice/dev/my-app": {\n      "allowedTools": [],\n      "mcpServersOld": {`,
    );

    expect(findConflicts(claudeJson, latest, [db])).toEqual([db]);
  });

  it("自分が足すのと同じ名前のサーバーが外部で足されたら競合する", () => {
    const latest = edited(
      claudeJson,
      `  "mcpServers": {\n`,
      `  "mcpServers": {\n    "added": { "command": "x" },\n`,
    );

    expect(findConflicts(claudeJson, latest, [added, github])).toEqual([added]);
  });

  it("エントリの中のキーの順が変わったら競合する", () => {
    const latest = edited(
      claudeJson,
      `"type": "http",\n      "url": "https://api.example.com/mcp/",`,
      `"url": "https://api.example.com/mcp/",\n      "type": "http",`,
    );

    expect(findConflicts(claudeJson, latest, [github])).toEqual([github]);
  });

  it("disabledMcpjsonServers の並びが変わったら競合する", () => {
    const base = `{"projects": {"/p": {"disabledMcpjsonServers": ["a", "b"]}}}`;
    const latest = `{"projects": {"/p": {"disabledMcpjsonServers": ["b", "a"]}}}`;
    const path = ["projects", "/p", "disabledMcpjsonServers"];

    expect(findConflicts(base, latest, [path])).toEqual([path]);
  });

  it("空白や数値の書き方が違うだけなら競合しない", () => {
    const base = `{\n  "mcpServers": {\n    "s": {\n      "command": "x",\n      "timeout": 1.50\n    }\n  }\n}\n`;
    const latest = `{"mcpServers":{"s":{"command":"x","timeout":1.5}}}`;

    expect(findConflicts(base, latest, [["mcpServers", "s"]])).toEqual([]);
  });

  it("競合したパスを渡した順に返す", () => {
    const latest = edited(
      edited(claudeJson, `"Bearer ghp_FAKE"`, `"Bearer ghp_ROTATED"`),
      `"./scripts/db-mcp.js"`,
      `"./scripts/db.js"`,
    );

    expect(findConflicts(claudeJson, latest, [db, added, github])).toEqual([db, github]);
  });

  describe("数字だけの名前", () => {
    const base = `{"mcpServers": {"b": {"command": "b"}, "1": {"command": "one"}}}`;

    it("名前が数字のサーバーも、変わったものだけが競合する", () => {
      const latest = `{"mcpServers": {"b": {"command": "b2"}, "1": {"command": "one"}}}`;

      expect(findConflicts(base, latest, [["mcpServers", "1"], ["mcpServers", "b"]])).toEqual([
        ["mcpServers", "b"],
      ]);
    });

    it("数字だけのキーの順が変わったら競合する", () => {
      const before = `{"mcpServers": {"s": {"env": {"2": "a", "1": "b"}}}}`;
      const latest = `{"mcpServers": {"s": {"env": {"1": "b", "2": "a"}}}}`;

      expect(findConflicts(before, latest, [["mcpServers", "s"]])).toEqual([["mcpServers", "s"]]);
    });
  });
});
