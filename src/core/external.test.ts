import { describe, expect, it } from "vitest";
import { externalAction } from "./external";
import type { ProjectPath } from "./model";

const CLAUDE = { kind: "claude-json" } as const;
const MCP = { kind: "mcp-json", project: "/Users/alice/dev/app" as ProjectPath } as const;
const BASE = `{"mcpServers": {"a": {"command": "a"}}}`;
const CHANGED = `{"mcpServers": {"a": {"command": "a"}, "b": {"command": "b"}}}`;

describe("externalAction（F-5）", () => {
  it("中身が比べ元と同じなら何もしない。下書きがあっても（自分の保存のあとも、これに当たる）", () => {
    expect(externalAction(CLAUDE, BASE, BASE, false)).toEqual({ kind: "ignore" });
    expect(externalAction(CLAUDE, BASE, BASE, true)).toEqual({ kind: "ignore" });
    expect(externalAction(MCP, null, null, false)).toEqual({ kind: "ignore" });
  });

  it("中身が変わり、そのファイルに下書きが無ければ、読み直す", () => {
    expect(externalAction(CLAUDE, BASE, CHANGED, false)).toEqual({ kind: "reload" });
    expect(externalAction(MCP, BASE, CHANGED, false)).toEqual({ kind: "reload" });
  });

  it("中身が変わり、そのファイルに下書きがあれば、読み直さずに知らせる", () => {
    expect(externalAction(CLAUDE, BASE, CHANGED, true)).toEqual({ kind: "notify" });
    expect(externalAction(MCP, BASE, CHANGED, true)).toEqual({ kind: "notify" });
  });

  it(".mcp.json が作られたり消されたりしたら、下書きが無ければ読み直す", () => {
    expect(externalAction(MCP, null, CHANGED, false)).toEqual({ kind: "reload" });
    expect(externalAction(MCP, BASE, null, false)).toEqual({ kind: "reload" });
  });

  it("読み取れない形に変わったら、下書きが無くても読み込まずに、理由を添えて知らせる", () => {
    const broken = externalAction(CLAUDE, BASE, `{"mcpServers": `, false);
    expect(broken.kind).toBe("notify");
    expect(broken.kind === "notify" && broken.problem).toMatch(/JSON として読めません/);
    expect(externalAction(MCP, BASE, `[]`, false)).toMatchObject({ kind: "notify", problem: expect.any(String) });
  });

  it("比べ元を読み込めていなかったファイルは、読み取れる形になったら読み直す", () => {
    expect(externalAction(MCP, undefined, CHANGED, false)).toEqual({ kind: "reload" });
  });
});
