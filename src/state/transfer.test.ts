import { beforeEach, describe, expect, it } from "vitest";
import { locationKey, stashKey, USER, type LocationKey, type ServerRef } from "@/core/location";
import type { ProjectPath, ServerName } from "@/core/model";
import { groupByFile } from "@/core/save";
import { copyName } from "@/core/transfer";
import { save } from "./save";
import { draftStatus, locationLabel, namesAround, projectList, transferTargets, useStore } from "./store";
import { MOCK_CLAUDE_JSON, MOCK_STASH, mockFile, startMockApp } from "./testing";

const MY_APP = "/Users/alice/dev/my-app" as ProjectPath;
const MCP_JSON = `${MY_APP}/.mcp.json`;
const name = (text: string) => text as ServerName;
const local = locationKey({ scope: "local", project: MY_APP });
const shared = locationKey({ scope: "project", project: MY_APP });

const CLAUDE_JSON = `${JSON.stringify(
  {
    mcpServers: {
      github: { type: "http", url: "https://api.example.com/mcp/", headers: { Authorization: "Bearer x" } },
      search: { command: "search-mcp" },
    },
    projects: { [MY_APP]: { mcpServers: { db: { command: "node", args: ["db.js"] } } } },
  },
  null,
  2,
)}\n`;
const MCP = `${JSON.stringify({ mcpServers: { tickets: { command: "tickets-mcp" } } }, null, 2)}\n`;

function transfer(ref: ServerRef, to: LocationKey, keep: boolean, as: string = ref.name) {
  useStore.getState().transferServer(ref, to, name(as), { keep });
}

/** いまの下書きを保存したときに、ファイルごとに書く変更。 */
function plannedEdits() {
  const { changes, toggles } = draftStatus(useStore.getState());
  return groupByFile(changes, toggles).map(({ file, changes }) => ({
    file: file.kind === "claude-json" ? "claude-json" : file.project,
    edits: changes.flatMap(({ edits }) => edits),
  }));
}

function claudeJson() {
  return JSON.parse(mockFile(MOCK_CLAUDE_JSON)!);
}

describe("右クリックのコピー・移動（F-50）", () => {
  beforeEach(() =>
    startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MCP_JSON]: MCP, [MOCK_STASH]: `{"servers": []}` }),
  );

  it("グローバルのサーバーを local にコピーすると、local に足すだけで、グローバルは変えない", async () => {
    transfer({ location: USER, name: name("github") }, local, true);

    expect(plannedEdits()).toEqual([
      {
        file: "claude-json",
        edits: [
          {
            path: ["projects", MY_APP, "mcpServers", "github"],
            value: { type: "http", url: "https://api.example.com/mcp/", headers: { Authorization: "Bearer x" } },
            after: "db",
          },
        ],
      },
    ]);
    expect(await save()).toBe(true);
    expect(Object.keys(claudeJson().mcpServers)).toEqual(["github", "search"]);
    expect(Object.keys(claudeJson().projects[MY_APP].mcpServers)).toEqual(["db", "github"]);
  });

  it("グローバルのサーバーを .mcp.json に移動すると、~/.claude.json から消して .mcp.json に足す", async () => {
    transfer({ location: USER, name: name("search") }, shared, false);

    expect(plannedEdits()).toEqual([
      { file: "claude-json", edits: [{ path: ["mcpServers", "search"], value: undefined }] },
      { file: MY_APP, edits: [{ path: ["mcpServers", "search"], value: { command: "search-mcp" }, after: "tickets" }] },
    ]);
    expect(await save()).toBe(true);
    expect(Object.keys(claudeJson().mcpServers)).toEqual(["github"]);
    expect(JSON.parse(mockFile(MCP_JSON)!).mcpServers).toEqual({
      tickets: { command: "tickets-mcp" },
      search: { command: "search-mcp" },
    });
  });

  it(".mcp.json のサーバーを local に移動すると、.mcp.json から消して ~/.claude.json の local に足す", () => {
    transfer({ location: shared, name: name("tickets") }, local, false);

    expect(plannedEdits()).toEqual([
      {
        file: "claude-json",
        edits: [
          { path: ["projects", MY_APP, "mcpServers", "tickets"], value: { command: "tickets-mcp" }, after: "db" },
        ],
      },
      { file: MY_APP, edits: [{ path: ["mcpServers", "tickets"], value: undefined }] },
    ]);
  });

  it("名前を変えてコピーすると、行き先の同じ名前のサーバーはそのまま残る", async () => {
    transfer({ location: local, name: name("db") }, USER, true, "db-2");
    transfer({ location: USER, name: name("github") }, local, true, "db-local");
    await save();

    expect(Object.keys(claudeJson().mcpServers)).toEqual(["github", "search", "db-2"]);
    expect(Object.keys(claudeJson().projects[MY_APP].mcpServers)).toEqual(["db", "db-local"]);
  });

  it("同じ名前で移動すると、行き先のサーバーをその位置で上書きする", async () => {
    await startMockApp({
      [MOCK_CLAUDE_JSON]: JSON.stringify({
        mcpServers: { a: { command: "a" }, db: { command: "global-db" }, z: { command: "z" } },
        projects: { [MY_APP]: { mcpServers: { db: { command: "local-db" } } } },
      }),
      [MOCK_STASH]: `{"servers": []}`,
    });
    transfer({ location: local, name: name("db") }, USER, false);
    await save();

    expect(claudeJson().mcpServers).toEqual({ a: { command: "a" }, db: { command: "local-db" }, z: { command: "z" } });
    expect(Object.keys(claudeJson().mcpServers)).toEqual(["a", "db", "z"]);
    expect(claudeJson().projects[MY_APP].mcpServers).toEqual({});
  });

  it("無効のサーバーを移動すると、退避先の中で移り、~/.claude.json は変えない", async () => {
    useStore.getState().setEnabled({ location: USER, name: name("search") }, false);
    await save();
    const before = mockFile(MOCK_CLAUDE_JSON);

    transfer({ location: stashKey({ scope: "user" }), name: name("search") }, local, false);
    expect(plannedEdits()).toEqual([]);
    await save();

    expect(mockFile(MOCK_CLAUDE_JSON)).toBe(before);
    expect(JSON.parse(mockFile(MOCK_STASH)!).servers).toEqual([
      { location: { scope: "local", project: MY_APP }, name: "search", config: { command: "search-mcp" } },
    ]);
  });

  it("無効の .mcp.json のサーバーを .mcp.json にコピーすると、コピーも無効にする", async () => {
    await startMockApp({
      [MOCK_CLAUDE_JSON]: JSON.stringify({
        projects: { [MY_APP]: { mcpServers: {}, disabledMcpjsonServers: ["tickets"] } },
      }),
      [MCP_JSON]: MCP,
      [MOCK_STASH]: `{"servers": []}`,
    });
    const otherProject = "/Users/alice/dev/shared-lib" as ProjectPath;
    transfer({ location: shared, name: name("tickets") }, locationKey({ scope: "project", project: otherProject }), true);
    await save();

    expect(claudeJson().projects[otherProject].disabledMcpjsonServers).toEqual(["tickets"]);
    expect(claudeJson().projects[MY_APP].disabledMcpjsonServers).toEqual(["tickets"]);
  });
});

describe("行き先（F-50）", () => {
  beforeEach(() => startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MCP_JSON]: MCP }));

  it("グローバルと、各プロジェクトの local と .mcp.json。サーバーのある場所は除く", () => {
    const state = useStore.getState();
    const projects = projectList(state);
    const targets = transferTargets(state, projects, { location: USER, name: name("github") });

    expect(targets).not.toContain(USER);
    expect(targets).toContain(local);
    expect(targets).toContain(shared);
    expect(transferTargets(state, projects, { location: local, name: name("db") })).toContain(USER);
    expect(transferTargets(state, projects, { location: local, name: name("db") })).not.toContain(local);
  });

  it("読み込めなかった .mcp.json は行き先にしない", () => {
    const state = useStore.getState();
    const unreadable = [...state.mcpFiles].find(([, file]) => file.status === "unreadable");
    expect(unreadable).toBeDefined();
    const [project] = unreadable!;

    const targets = transferTargets(state, projectList(state), { location: USER, name: name("github") });
    expect(targets).toContain(locationKey({ scope: "local", project }));
    expect(targets).not.toContain(locationKey({ scope: "project", project }));
  });

  it("NFC と NFD の 2 つの表記で並ぶプロジェクトは、名前に表記を添えて見分けられるようにする", async () => {
    const nfc = "/Users/alice/dev/プロジェクト".normalize("NFC") as ProjectPath;
    const nfd = nfc.normalize("NFD") as ProjectPath;
    await startMockApp({
      [MOCK_CLAUDE_JSON]: JSON.stringify({
        projects: { [nfc]: { mcpServers: { a: { command: "a" } } }, [nfd]: { mcpServers: { b: { command: "b" } } } },
      }),
    });
    const state = useStore.getState();
    const { load } = state;
    if (load.status !== "ready") throw new Error("not loaded");
    const label = (key: LocationKey) => locationLabel(load, key, projectList(state));

    expect(label(locationKey({ scope: "local", project: nfc }))).toBe("~/dev/プロジェクト（NFC）の local");
    expect(label(locationKey({ scope: "project", project: nfd }))).toBe(
      `~/dev/${"プロジェクト".normalize("NFD")}（NFD）の .mcp.json`,
    );
    expect(label(stashKey({ scope: "local", project: nfd }))).toBe(
      `~/dev/${"プロジェクト".normalize("NFD")}（NFD）の local（無効）`,
    );
    expect(label(local)).toBe("~/dev/my-app の local");
  });
});

describe("複製", () => {
  beforeEach(() => startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MOCK_STASH]: `{"servers": []}` }));

  it("<名前>-copy の名前で元のすぐ後ろに足し、重なれば数を増やす。複製したものを選ぶ", async () => {
    const github = { location: USER, name: name("github") };
    const duplicate = () => {
      const state = useStore.getState();
      const copy = copyName(github.name, namesAround(state, USER));
      state.transferServer(github, USER, copy, { keep: true, after: github.name });
      return copy;
    };

    expect(duplicate()).toBe("github-copy");
    expect(useStore.getState().selectedServer).toEqual({ location: USER, name: "github-copy" });
    expect(duplicate()).toBe("github-copy-2");
    await save();

    expect(Object.keys(claudeJson().mcpServers)).toEqual(["github", "github-copy-2", "github-copy", "search"]);
    expect(claudeJson().mcpServers["github-copy"]).toEqual(claudeJson().mcpServers.github);
  });

  it("無効にしたサーバーの名前とも重ならないようにする", () => {
    useStore.getState().setEnabled({ location: USER, name: name("search") }, false);
    useStore.getState().transferServer(
      { location: USER, name: name("github") },
      USER,
      name("search-copy"),
      { keep: true },
    );

    expect(copyName(name("search"), namesAround(useStore.getState(), stashKey({ scope: "user" })))).toBe(
      "search-copy-2",
    );
  });
});
