import { beforeEach, describe, expect, it } from "vitest";
import { DESKTOP, stashKey, USER } from "@/core/location";
import type { ServerName } from "@/core/model";
import { onFileChanged } from "./external";
import { save } from "./save";
import { desktopBlocked, draftStatus, overridersOf, scopeServers, transferTargets, useStore, watchedPaths } from "./store";
import { MOCK_CLAUDE_JSON, MOCK_DESKTOP_CONFIG, MOCK_STASH, mockFile, startMockApp } from "./testing";

const name = (text: string) => text as ServerName;
const desktopStash = stashKey({ scope: "desktop" });

/** Claude Desktop が書くのと同じ形の設定。MCP でないキーも持つ。 */
const DESKTOP_JSON = `{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "server-filesystem"]
    },
    "github": { "command": "github-mcp" }
  },
  "preferences": {
    "menuBarEnabled": true
  }
}
`;

const CLAUDE_JSON = JSON.stringify(
  { numStartups: 3, mcpServers: { github: { command: "github-mcp" }, notes: { command: "notes-mcp" } } },
  null,
  2,
);

function names(): string[] {
  return scopeServers(useStore.getState()).map(({ ref }) => ref.name);
}

describe("Claude Desktop の設定（claude_desktop_config.json）", () => {
  beforeEach(() =>
    startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MOCK_DESKTOP_CONFIG]: DESKTOP_JSON, [MOCK_STASH]: `{"servers": []}` }),
  );

  it("デスクトップを選ぶと、claude_desktop_config.json の mcpServers が並ぶ", () => {
    useStore.getState().selectScope({ kind: "desktop" });
    expect(names()).toEqual(["filesystem", "github"]);
    expect(useStore.getState().selectedServer).toEqual({ location: DESKTOP, name: name("filesystem") });
  });

  it("グローバルと同じ名前でも、上書きの関係は無い（別のアプリなので）", () => {
    expect(overridersOf(useStore.getState(), { location: USER, name: name("github") })).toEqual([]);
    expect(overridersOf(useStore.getState(), { location: DESKTOP, name: name("github") })).toEqual([]);
  });

  it("編集して保存すると、編集したエントリだけが変わり、preferences などはそのまま残る。~/.claude.json は書かない", async () => {
    useStore.getState().editServer(
      { location: DESKTOP, name: name("github") },
      { name: name("github"), config: { type: undefined, command: "github-mcp", args: ["--read-only"] }, unknownKeys: [] },
    );
    expect(await save()).toBe(true);

    expect(mockFile(MOCK_DESKTOP_CONFIG)).toBe(
      DESKTOP_JSON.replace(
        `"github": { "command": "github-mcp" }`,
        `"github": {\n      "command": "github-mcp",\n      "args": [\n        "--read-only"\n      ]\n    }`,
      ),
    );
    expect(mockFile(MOCK_CLAUDE_JSON)).toBe(CLAUDE_JSON);
  });

  it("無効にすると disabled.json に退避し、有効に戻すと元の位置に戻る", async () => {
    useStore.getState().setEnabled({ location: DESKTOP, name: name("filesystem") }, false);
    expect(await save()).toBe(true);
    expect(Object.keys(JSON.parse(mockFile(MOCK_DESKTOP_CONFIG)!).mcpServers)).toEqual(["github"]);
    expect(JSON.parse(mockFile(MOCK_STASH)!).servers).toEqual([
      {
        location: { scope: "desktop" },
        name: "filesystem",
        after: null,
        config: { command: "npx", args: ["-y", "server-filesystem"] },
      },
    ]);

    useStore.getState().setEnabled({ location: desktopStash, name: name("filesystem") }, true);
    expect(await save()).toBe(true);
    expect(JSON.parse(mockFile(MOCK_DESKTOP_CONFIG)!)).toEqual(JSON.parse(DESKTOP_JSON));
    expect(Object.keys(JSON.parse(mockFile(MOCK_DESKTOP_CONFIG)!).mcpServers)).toEqual(["filesystem", "github"]);
  });

  it("グローバルのサーバーをデスクトップにコピーできる", async () => {
    const ref = { location: USER, name: name("notes") };
    expect(transferTargets(useStore.getState(), [], ref)).toContain(DESKTOP);
    useStore.getState().transferServer(ref, DESKTOP, name("notes"), { keep: true });
    expect(draftStatus(useStore.getState()).changes.map(({ location }) => location.scope)).toEqual(["desktop"]);
    expect(await save()).toBe(true);
    expect(JSON.parse(mockFile(MOCK_DESKTOP_CONFIG)!).mcpServers.notes).toEqual({ command: "notes-mcp" });
  });

  it("見張り、外部で変わったら読み直す", async () => {
    expect(watchedPaths(useStore.getState())).toContain(MOCK_DESKTOP_CONFIG);
    const changed = DESKTOP_JSON.replace(`"github": { "command": "github-mcp" }`, `"github": { "command": "gh-mcp" }`);
    window.__mockExternalEdit!(() => changed, MOCK_DESKTOP_CONFIG);
    await onFileChanged(MOCK_DESKTOP_CONFIG);
    useStore.getState().selectScope({ kind: "desktop" });
    const github = scopeServers(useStore.getState()).find(({ ref }) => ref.name === "github")!;
    expect(github.server).toMatchObject({ status: "ok", config: { command: "gh-mcp" } });
  });
});

describe("Claude Desktop の設定が無いとき", () => {
  beforeEach(async () => {
    await startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MOCK_STASH]: `{"servers": []}` });
    // ファイルが無いと読んだときと同じにする
    useStore.getState().rebaseFile({ kind: "desktop-json" }, null);
  });

  it("「ファイルがありません」として、追加もコピー・移動の行き先にもしない", () => {
    useStore.getState().selectScope({ kind: "desktop" });
    expect(names()).toEqual([]);
    expect(desktopBlocked(useStore.getState())).toBe("ファイルがありません");
    expect(transferTargets(useStore.getState(), [], { location: USER, name: name("notes") })).not.toContain(DESKTOP);
  });
});
