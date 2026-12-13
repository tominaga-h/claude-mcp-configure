import { describe, expect, it } from "vitest";
import { claudeJsonServers } from "./location";
import type { ClaudeJsonModel, ProjectPath, ServerLocation, ServerMap, ServerName } from "./model";
import { parseClaudeJson, parseMcpJson } from "./parse";
import { activeServers, overriddenBy } from "./precedence";
import { disabledMcpjsonServers } from "./projects";

const name = (text: string) => text as ServerName;
const path = (text: string) => text as ProjectPath;
const NFC = "/Users/alice/dev/プロジェクト".normalize("NFC");
const NFD = NFC.normalize("NFD");
const user: ServerLocation = { scope: "user" };
const local = (project: string): ServerLocation => ({ scope: "local", project: path(project) });
const shared = (project: string): ServerLocation => ({ scope: "project", project: path(project) });

/** 名前だけのサーバーを並べた `{"mcpServers": …}`。 */
function servers(...names: string[]) {
  return { mcpServers: Object.fromEntries(names.map((key) => [key, { command: key }])) };
}

/**
 * claude は ~/.claude.json の中身、mcp はプロジェクトごとの .mcp.json の中身。
 * 上書きを判定する場所は、両方に出てくるプロジェクト。
 */
function active(claude: object, mcp: Record<string, object> = {}) {
  const parsed = parseClaudeJson(JSON.stringify(claude));
  if (!parsed.ok) throw new Error("parse failed");
  const model: ClaudeJsonModel = parsed.value;
  const mcpServers = new Map(
    Object.entries(mcp).map(([project, json]) => {
      const result = parseMcpJson(JSON.stringify(json));
      if (!result.ok) throw new Error("parse failed");
      return [project, result.value.servers] as const;
    }),
  );
  const serversAt = (location: ServerLocation): ServerMap =>
    location.scope === "project"
      ? (mcpServers.get(location.project) ?? new Map())
      : location.scope === "desktop"
        ? new Map()
        : claudeJsonServers(model, location);
  return activeServers(
    (project) => disabledMcpjsonServers(model, project),
    [...model.projects.keys(), ...mcpServers.keys()] as ProjectPath[],
    serversAt,
  );
}

describe("overriddenBy", () => {
  const app = "/Users/alice/dev/app";
  const all = active(
    { ...servers("x", "only-user"), projects: { [app]: servers("x") } },
    { [app]: servers("x", "only-shared") },
  );

  it("user のサーバーは、同じ名前の local と .mcp.json に上書きされる", () => {
    expect(overriddenBy(user, name("x"), all)).toEqual([local(app), shared(app)]);
  });

  it(".mcp.json のサーバーは、同じプロジェクトの local にだけ上書きされる", () => {
    expect(overriddenBy(shared(app), name("x"), all)).toEqual([local(app)]);
  });

  it("local のサーバーは上書きされない", () => {
    expect(overriddenBy(local(app), name("x"), all)).toEqual([]);
  });

  it("ほかのスコープに同じ名前が無ければ、上書きされない", () => {
    expect(overriddenBy(user, name("only-user"), all)).toEqual([]);
    expect(overriddenBy(shared(app), name("only-shared"), all)).toEqual([]);
  });

  it("user のサーバーを上書きしているプロジェクトを、パスの順にすべて返す", () => {
    const many = active(
      { ...servers("x"), projects: { "/b": servers("x"), "/a": servers("y"), "/c": servers("x") } },
      { "/a": servers("x") },
    );

    expect(overriddenBy(user, name("x"), many)).toEqual([shared("/a"), local("/b"), local("/c")]);
  });

  it("別のプロジェクトの local は、.mcp.json のサーバーを上書きしない", () => {
    const other = active({ projects: { "/a": servers("x") } }, { "/b": servers("x") });

    expect(overriddenBy(shared("/b"), name("x"), other)).toEqual([]);
  });

  it("NFD と NFC で書き方が違うだけのパスは、同じプロジェクトとして比べる", () => {
    const variants = active({ projects: { [NFC]: servers("x") } }, { [NFD]: servers("x") });

    expect(overriddenBy(shared(NFD), name("x"), variants)).toEqual([local(NFC)]);
  });

  it("無効にした .mcp.json のサーバーは、上書きの判定に含めない", () => {
    const disabled = active(
      { ...servers("x"), projects: { [app]: { disabledMcpjsonServers: ["x"] } } },
      { [app]: servers("x") },
    );

    expect(overriddenBy(user, name("x"), disabled)).toEqual([]);
  });

  it("無効にしたのが NFD と NFC のもう一方のキーでも、含めない", () => {
    const disabled = active(
      { ...servers("x"), projects: { [NFC]: { disabledMcpjsonServers: ["x"] } } },
      { [NFD]: servers("x") },
    );

    expect(overriddenBy(user, name("x"), disabled)).toEqual([]);
  });
});
