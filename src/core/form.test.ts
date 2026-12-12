import { describe, expect, it } from "vitest";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import { changeKind, fromForm, toForm, type FormConfig, type ServerForm } from "./form";
import type { OkServer, ServerName } from "./model";
import { parseClaudeJson } from "./parse";
import { serverToJson } from "./serialize";

function fixtureServer(name: string): OkServer {
  const result = parseClaudeJson(claudeJson);
  if (!result.ok) throw new Error("fixture does not parse");
  const server = result.value.user.get(name as ServerName);
  if (server?.status !== "ok") throw new Error(`no readable server named ${name}`);
  return server;
}

/** フォームを通して working に入れたとき、ファイルに書かれる値。 */
function written(form: ServerForm): unknown {
  const [, server] = fromForm(form);
  return serverToJson(server.config, server.unknownKeys);
}

function edit(name: string, change: (form: ServerForm) => ServerForm): unknown {
  return written(change(toForm(name as ServerName, fixtureServer(name))));
}

describe("フォームの往復", () => {
  it.each(["github", "filesystem", "docs-search", "events"])(
    "%s は触らずに戻すと、ファイルに書かれる値が変わらない",
    (name) => {
      const server = fixtureServer(name);

      expect(edit(name, (form) => form)).toEqual(serverToJson(server.config, server.unknownKeys));
    },
  );

  it("type の無いエントリの command を変えても type は足さず、ほかの項目もそのまま", () => {
    const value = edit("filesystem", (form) => ({
      ...form,
      config: { ...form.config, command: "bunx" } as FormConfig,
    }));

    expect(value).toEqual({ command: "bunx", args: ["-y", "@example/fs-mcp", "/Users/alice/notes"] });
    expect(Object.keys(value as object)).toEqual(["command", "args"]);
  });

  it("env の行は順を保ち、同じキーの行は後ろが勝つ", () => {
    const value = edit("docs-search", (form) => ({
      ...form,
      config: {
        type: undefined,
        command: "uvx",
        env: [
          { key: "B", value: "1" },
          { key: "A", value: "2" },
          { key: "B", value: "3" },
        ],
      },
    }));

    expect(value).toMatchObject({ env: { B: "3", A: "2" } });
    expect(Object.keys((value as { env: object }).env)).toEqual(["B", "A"]);
  });

  it("名前を変えると、新しい名前で working に入る", () => {
    const [name] = fromForm({ ...toForm("events" as ServerName, fixtureServer("events")), name: "events-v2" });

    expect(name).toBe("events-v2");
  });

  it("行をすべて消した env は空のオブジェクトとして書く", () => {
    const value = edit("docs-search", (form) => ({
      ...form,
      config: { ...form.config, env: [] } as FormConfig,
    }));

    expect(value).toMatchObject({ env: {} });
  });
});

describe("changeKind", () => {
  const stdio: FormConfig = { type: undefined, command: "npx", args: ["a"], env: [{ key: "K", value: "v" }] };
  const http: FormConfig = { type: "http", url: "https://a.example.com", headers: [{ key: "H", value: "v" }] };

  it("stdio から http にすると、url を空から始める", () => {
    expect(changeKind(stdio, "http")).toEqual({ type: "http", url: "" });
  });

  it("http から stdio にすると、command を空から始め、type を書く", () => {
    expect(changeKind(http, "stdio")).toEqual({ type: "stdio", command: "" });
  });

  it("http と sse のあいだでは url と headers を引き継ぐ", () => {
    expect(changeKind(http, "sse")).toEqual({ ...http, type: "sse" });
  });

  it("同じ種類を選び直しても、type の無い形のまま変えない", () => {
    expect(changeKind(stdio, "stdio")).toBe(stdio);
  });

  it("種類を変えても、フォームで扱わないキーは残る", () => {
    const form = toForm("docs-search" as ServerName, fixtureServer("docs-search"));
    const value = written({ ...form, config: { ...changeKind(form.config, "http"), url: "https://x.example.com" } as FormConfig });

    expect(value).toEqual({
      type: "http",
      url: "https://x.example.com",
      SomeTool: { type: "http", url: "https://tools.example.com/mcp" },
    });
  });
});
