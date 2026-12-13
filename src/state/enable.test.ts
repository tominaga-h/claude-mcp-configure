import { beforeEach, describe, expect, it } from "vitest";
import { locationKey, stashKey, USER, type ServerRef } from "@/core/location";
import type { ProjectPath, ServerName } from "@/core/model";
import { hideProject, registerProject, removeMissingProject } from "./projects";
import { save } from "./save";
import { draftStatus, isDisabled, overridersOf, projectList, scopeServers, useStore } from "./store";
import { MOCK_CLAUDE_JSON, MOCK_STASH, mockFile, startMockApp } from "./testing";

const MY_APP = "/Users/alice/dev/my-app" as ProjectPath;
const MCP_JSON = `${MY_APP}/.mcp.json`;
const name = (text: string) => text as ServerName;
const local = locationKey({ scope: "local", project: MY_APP });
const shared = locationKey({ scope: "project", project: MY_APP });
const userStash = stashKey({ scope: "user" });
const localStash = stashKey({ scope: "local", project: MY_APP });

/** Claude Code が書くのと同じ 2 スペースの ~/.claude.json。 */
const CLAUDE_JSON = JSON.stringify(
  {
    numStartups: 7,
    mcpServers: {
      first: { command: "first-mcp" },
      github: { type: "http", url: "https://api.example.com/mcp/", headers: { Authorization: "Bearer x" } },
      last: { command: "last-mcp", args: ["--flag"], env: { KEY: "v" } },
    },
    projects: {
      [MY_APP]: {
        allowedTools: [],
        mcpServers: { db: { type: "stdio", command: "node", args: ["db.js"] } },
        disabledMcpjsonServers: [],
        hasTrustDialogAccepted: true,
      },
    },
    userID: "0000",
  },
  null,
  2,
);

const EMPTY_STASH = `{"servers": []}`;

function setEnabled(ref: ServerRef, enabled: boolean, as?: string) {
  useStore.getState().setEnabled(ref, enabled, as === undefined ? undefined : name(as));
}

function stashed(): unknown[] {
  return (JSON.parse(mockFile(MOCK_STASH) ?? "{}") as { servers: unknown[] }).servers;
}

describe("user / local のサーバーの無効化と有効化（F-40, F-43）", () => {
  beforeEach(() => startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MOCK_STASH]: EMPTY_STASH }));

  it("無効にして保存すると ~/.claude.json から消えて disabled.json に入り、有効に戻して保存すると元のバイトに戻る", async () => {
    setEnabled({ location: USER, name: name("github") }, false);
    setEnabled({ location: local, name: name("db") }, false);
    expect(await save()).toBe(true);

    const disabledText = mockFile(MOCK_CLAUDE_JSON)!;
    expect(Object.keys(JSON.parse(disabledText).mcpServers)).toEqual(["first", "last"]);
    expect(JSON.parse(disabledText).projects[MY_APP].mcpServers).toEqual({});
    expect(stashed()).toEqual([
      {
        location: { scope: "user" },
        name: "github",
        after: "first",
        config: { type: "http", url: "https://api.example.com/mcp/", headers: { Authorization: "Bearer x" } },
      },
      {
        location: { scope: "local", project: MY_APP },
        name: "db",
        after: null,
        config: { type: "stdio", command: "node", args: ["db.js"] },
      },
    ]);

    setEnabled({ location: userStash, name: name("github") }, true);
    setEnabled({ location: localStash, name: name("db") }, true);
    expect(await save()).toBe(true);

    expect(mockFile(MOCK_CLAUDE_JSON)).toBe(CLAUDE_JSON);
    expect(stashed()).toEqual([]);
  });

  it("保存する前に有効に戻すと、未保存の変更は残らない", () => {
    setEnabled({ location: USER, name: name("github") }, false);
    setEnabled({ location: userStash, name: name("github") }, true);

    expect(draftStatus(useStore.getState()).unsaved).toBe(false);
  });

  it("無効にしたサーバーは一覧に残って無効と分かり、選んだままになり、編集すると退避先の下書きが変わる", () => {
    useStore.getState().selectServer({ location: USER, name: name("github") });
    setEnabled({ location: USER, name: name("github") }, false);
    const ref = { location: userStash, name: name("github") };

    const state = useStore.getState();
    expect(scopeServers(state).map(({ ref }) => ref)).toContainEqual(ref);
    expect(isDisabled(state, ref)).toBe(true);
    expect(state.selectedServer).toEqual(ref);

    state.editServer(ref, {
      name: "github",
      config: { type: "http", url: "https://api.example.com/v2/" },
      unknownKeys: [],
    });
    expect(draftStatus(useStore.getState()).changed.get(userStash)).toEqual(new Set(["github"]));
  });

  it("無効にした local のサーバーは、同じ名前の user のサーバーを上書きしない", async () => {
    await startMockApp({
      [MOCK_CLAUDE_JSON]: JSON.stringify({
        mcpServers: { github: { command: "g" } },
        projects: { [MY_APP]: { mcpServers: { github: { command: "local-g" } } } },
      }),
      [MOCK_STASH]: EMPTY_STASH,
    });
    const userGithub = { location: USER, name: name("github") };
    expect(overridersOf(useStore.getState(), userGithub)).toHaveLength(1);

    setEnabled({ location: local, name: name("github") }, false);

    expect(overridersOf(useStore.getState(), userGithub)).toEqual([]);
  });

  it("local のサーバーをすべて無効にして保存しても、プロジェクトはサイドバーに残る", async () => {
    setEnabled({ location: local, name: name("db") }, false);
    await save();

    const { projectList } = await import("./store");
    expect(projectList(useStore.getState()).map(({ path }) => path)).toContain(MY_APP);
  });
});

describe("有効に戻す先に同じ名前があるとき（F-42）", () => {
  beforeEach(() =>
    startMockApp({
      [MOCK_CLAUDE_JSON]: CLAUDE_JSON,
      [MOCK_STASH]: JSON.stringify({
        servers: [{ location: { scope: "user" }, name: "github", after: "first", config: { command: "old-github" } }],
      }),
    }),
  );

  it("上書きすると、元からあるサーバーの位置で置き換わる", async () => {
    setEnabled({ location: userStash, name: name("github") }, true, "github");
    await save();

    const servers = JSON.parse(mockFile(MOCK_CLAUDE_JSON)!).mcpServers;
    expect(Object.keys(servers)).toEqual(["first", "github", "last"]);
    expect(servers.github).toEqual({ command: "old-github" });
    expect(stashed()).toEqual([]);
  });

  it("名前を変えると、両方が残る", async () => {
    setEnabled({ location: userStash, name: name("github") }, true, "github-2");
    await save();

    const servers = JSON.parse(mockFile(MOCK_CLAUDE_JSON)!).mcpServers;
    expect(Object.keys(servers)).toEqual(["first", "github-2", "github", "last"]);
    expect(servers["github-2"]).toEqual({ command: "old-github" });
  });
});

describe(".mcp.json のサーバーの無効化（F-41）", () => {
  beforeEach(() => startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MOCK_STASH]: EMPTY_STASH }));

  it("無効にして保存すると disabledMcpjsonServers に名前が入り、.mcp.json は 1 バイトも変わらない。戻すと元に戻る", async () => {
    const mcpBefore = mockFile(MCP_JSON);
    const tickets = { location: shared, name: name("tickets") };

    setEnabled(tickets, false);
    expect(isDisabled(useStore.getState(), tickets)).toBe(true);
    expect(await save()).toBe(true);

    expect(JSON.parse(mockFile(MOCK_CLAUDE_JSON)!).projects[MY_APP].disabledMcpjsonServers).toEqual(["tickets"]);
    expect(mockFile(MCP_JSON)).toBe(mcpBefore);
    expect(stashed()).toEqual([]);

    setEnabled(tickets, true);
    expect(await save()).toBe(true);

    expect(mockFile(MOCK_CLAUDE_JSON)).toBe(CLAUDE_JSON);
    expect(mockFile(MCP_JSON)).toBe(mcpBefore);
  });
});

describe("フォルダーが無くなったプロジェクトの MCP 設定をまとめて消す", () => {
  beforeEach(() => startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MOCK_STASH]: EMPTY_STASH }));

  it("無効にしたものも含めて消す下書きになり、保存すると local の mcpServers が空になり、ほかは変わらない", async () => {
    setEnabled({ location: local, name: name("db") }, false);
    expect(await save()).toBe(true);

    useStore.getState().deleteLocalServers(MY_APP);
    expect(useStore.getState().selection).toEqual({ kind: "project", project: MY_APP });
    expect(draftStatus(useStore.getState()).unsaved).toBe(true);
    expect(await save()).toBe(true);

    const saved = JSON.parse(mockFile(MOCK_CLAUDE_JSON)!);
    expect(saved.projects[MY_APP].mcpServers).toEqual({});
    expect(saved.projects[MY_APP].hasTrustDialogAccepted).toBe(true);
    expect(Object.keys(saved.mcpServers)).toEqual(["first", "github", "last"]);
    expect(stashed()).toEqual([]);
  });

  it("保存する前なら「元に戻す」で取り消せる", () => {
    useStore.getState().deleteLocalServers(MY_APP);
    useStore.getState().revert();

    expect(draftStatus(useStore.getState()).unsavedLocations.size).toBe(0);
  });
});

describe("フォルダーが無くなったプロジェクトをサイドバーから消す", () => {
  beforeEach(() => startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MOCK_STASH]: EMPTY_STASH }));
  const listed = () => projectList(useStore.getState()).map((project) => project.path);

  it("~/.claude.json からも消すと、すぐ保存されてサイドバーから消え、グローバルに戻る", async () => {
    useStore.getState().selectScope({ kind: "project", project: MY_APP });
    await removeMissingProject(MY_APP, { fromClaudeJson: true });

    expect(JSON.parse(mockFile(MOCK_CLAUDE_JSON)!).projects[MY_APP].mcpServers).toEqual({});
    expect(listed()).not.toContain(MY_APP);
    expect(useStore.getState().selection).toEqual({ kind: "global" });
    expect(draftStatus(useStore.getState()).unsaved).toBe(false);
  });

  it("消さないなら、~/.claude.json は 1 バイトも変えずにサイドバーから隠し、読み直しても隠れたまま", async () => {
    await removeMissingProject(MY_APP, { fromClaudeJson: false });

    expect(mockFile(MOCK_CLAUDE_JSON)).toBe(CLAUDE_JSON);
    expect(listed()).not.toContain(MY_APP);

    await startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MOCK_STASH]: EMPTY_STASH }, { keepStorage: true });
    expect(listed()).not.toContain(MY_APP);
  });

  it("未保存の変更があるときは何もしない（ほかの下書きまで保存しない）", async () => {
    setEnabled({ location: USER, name: name("github") }, false);

    await expect(removeMissingProject(MY_APP, { fromClaudeJson: true })).rejects.toThrow("未保存の変更があります");
    expect(mockFile(MOCK_CLAUDE_JSON)).toBe(CLAUDE_JSON);
  });
});

describe("サイドバーから削除（ファイルは変えない）", () => {
  beforeEach(() => startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MOCK_STASH]: EMPTY_STASH }));
  const listed = () => projectList(useStore.getState()).map((project) => project.path);

  it("~/.claude.json に MCP 設定があって自動で出ているプロジェクトも、隠せる。登録し直すとまた出る", async () => {
    await hideProject(MY_APP);
    expect(listed()).not.toContain(MY_APP);
    expect(mockFile(MOCK_CLAUDE_JSON)).toBe(CLAUDE_JSON);

    await registerProject(MY_APP);
    expect(listed()).toContain(MY_APP);
  });

  it("登録したプロジェクトは、登録を外して消す", async () => {
    const other = "/Users/alice/dev/other" as ProjectPath;
    await registerProject(other);
    await hideProject(other);

    expect(listed()).not.toContain(other);
    expect(useStore.getState().registered).not.toContain(other);
  });
});
