import { describe, expect, it } from "vitest";
import mcpJson from "../../tests/fixtures/mcp.json?raw";
import { defaultDecision, parsePastedServers, resolvePaste, uniqueName, type PasteDecision, type PastedServer } from "./paste";

function servers(text: string): PastedServer[] {
  const result = parsePastedServers(text);
  if (!result.ok) throw new Error(result.message);
  return result.servers;
}

const existing: ReadonlySet<string> = new Set(["github", "filesystem"]);

describe("parsePastedServers", () => {
  it("{\"名前\": {…}} の形は、名前ごとに取り出す", () => {
    const result = parsePastedServers(`{
      "linear": { "type": "http", "url": "https://mcp.linear.app/mcp" },
      "fs": { "command": "npx", "args": ["-y", "fs-mcp"] }
    }`);

    expect(result).toEqual({
      ok: true,
      needsName: false,
      servers: [
        {
          name: "linear",
          status: "ok",
          server: { status: "ok", config: { type: "http", url: "https://mcp.linear.app/mcp" }, unknownKeys: [] },
        },
        {
          name: "fs",
          status: "ok",
          server: { status: "ok", config: { type: undefined, command: "npx", args: ["-y", "fs-mcp"] }, unknownKeys: [] },
        },
      ],
    });
  });

  it("{\"mcpServers\": {…}} の形は、mcpServers の中だけを取り出す", () => {
    expect(servers(mcpJson).map(({ name, status }) => [name, status])).toEqual([
      ["browser", "ok"],
      ["tickets", "ok"],
    ]);
  });

  it("設定本体だけなら、名前の入力が要る 1 件にする", () => {
    const result = parsePastedServers(`{"command": "uvx", "args": ["docs-mcp"], "env": {"REGION": "us"}}`);

    expect(result).toEqual({
      ok: true,
      needsName: true,
      servers: [
        {
          name: "",
          status: "ok",
          server: {
            status: "ok",
            config: { type: undefined, command: "uvx", args: ["docs-mcp"], env: { REGION: "us" } },
            unknownKeys: [],
          },
        },
      ],
    });
  });

  it("url と type だけの設定本体も、名前の入力が要る", () => {
    const result = parsePastedServers(`{"type": "sse", "url": "https://events.example.com/sse"}`);

    expect(result.ok && result.needsName).toBe(true);
  });

  it("フォームで扱わないキーは値ごと残す", () => {
    const [server] = servers(`{"aws": {"command": "uvx", "AquaVoice": {"x": 1}}}`);

    expect(server.status === "ok" && server.server.unknownKeys).toEqual([["AquaVoice", { x: 1 }]]);
  });

  it("形が正しくないサーバーは、理由を付けて追加しないものにする", () => {
    const [broken, fine] = servers(`{"broken": {"command": 42}, "fine": {"command": "npx"}}`);

    expect(broken.status).toBe("invalid");
    expect(broken.status === "invalid" && broken.problems.length).toBeGreaterThan(0);
    expect(fine.status).toBe("ok");
  });

  it("入力チェックに通らない設定も、追加しないものにする", () => {
    const [ftp, emptyKey] = servers(`{
      "ftp": {"type": "http", "url": "ftp://files.example.com"},
      "emptyKey": {"command": "npx", "env": {"": "x"}}
    }`);

    expect(ftp.status).toBe("invalid");
    expect(emptyKey.status).toBe("invalid");
  });

  it.each([
    ["JSON でないもの", `{"a": `],
    ["配列", `[{"command": "npx"}]`],
    ["文字列", `"npx"`],
    ["空のオブジェクト", `{}`],
    ["空の mcpServers", `{"mcpServers": {}}`],
  ])("%s は受け付けない", (_, text) => {
    expect(parsePastedServers(text).ok).toBe(false);
  });
});

describe("resolvePaste", () => {
  const pasted = servers(`{
    "linear": { "type": "http", "url": "https://mcp.linear.app/mcp" },
    "github": { "type": "http", "url": "https://api.githubcopilot.com/mcp/" },
    "broken": { "command": 42 }
  }`);
  const defaults = pasted.map((server) => defaultDecision(server, existing));

  it("最初は、名前の重ならないものだけを追加する", () => {
    expect(defaults.map(({ action }) => action)).toEqual(["add", "skip", "skip"]);
    expect(resolvePaste(pasted, defaults, existing).add.map(([name]) => name)).toEqual(["linear"]);
  });

  it("上書きを選ぶと、同じ名前で追加する", () => {
    const decisions: PasteDecision[] = [defaults[0], { action: "overwrite", name: "github" }, defaults[2]];

    expect(resolvePaste(pasted, decisions, existing)).toEqual({
      add: [
        ["linear", (pasted[0] as Extract<PastedServer, { status: "ok" }>).server],
        ["github", (pasted[1] as Extract<PastedServer, { status: "ok" }>).server],
      ],
      errors: {},
    });
  });

  it("名前を変えて追加できる", () => {
    const decisions: PasteDecision[] = [defaults[0], { action: "add", name: "github-copilot" }, defaults[2]];

    expect(resolvePaste(pasted, decisions, existing).add.map(([name]) => name)).toEqual(["linear", "github-copilot"]);
  });

  it("既存の名前のまま追加しようとすると、その行にエラーを出して何も追加しない", () => {
    const decisions: PasteDecision[] = [defaults[0], { action: "add", name: "github" }, defaults[2]];

    const result = resolvePaste(pasted, decisions, existing);

    expect(result.add).toEqual([]);
    expect(Object.keys(result.errors)).toEqual(["1"]);
  });

  it("貼り付けたもの同士で名前が重なれば、後ろの行にエラーを出す", () => {
    const decisions: PasteDecision[] = [defaults[0], { action: "add", name: "linear" }, defaults[2]];

    expect(Object.keys(resolvePaste(pasted, decisions, existing).errors)).toEqual(["1"]);
  });

  it("名前が空なら、その行にエラーを出す", () => {
    const bare = servers(`{"command": "npx"}`);

    expect(Object.keys(resolvePaste(bare, [{ action: "add", name: " " }], existing).errors)).toEqual(["0"]);
    expect(resolvePaste(bare, [{ action: "add", name: "fresh" }], existing).add.map(([name]) => name)).toEqual([
      "fresh",
    ]);
  });

  it("読み取れなかったものは、追加を選んでも追加しない", () => {
    const decisions: PasteDecision[] = [defaults[0], defaults[1], { action: "add", name: "broken" }];

    expect(resolvePaste(pasted, decisions, existing).add.map(([name]) => name)).toEqual(["linear"]);
  });
});

describe("uniqueName", () => {
  it("重ならない最小の番号を付ける", () => {
    expect(uniqueName("github", new Set(["github"]))).toBe("github-2");
    expect(uniqueName("github", new Set(["github", "github-2", "github-3"]))).toBe("github-4");
  });
});
