import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { locationKey, USER } from "@/core/location";
import type { ProjectPath, ServerName } from "@/core/model";
import { watchFiles } from "@/io/watch";
import { onFileChanged, reloadFile } from "./external";
import { save } from "./save";
import { draftStatus, serversAt, useStore } from "./store";
import { MOCK_CLAUDE_JSON, mockFile, startMockApp } from "./testing";

const MY_APP = "/Users/alice/dev/my-app" as ProjectPath;
const MCP_JSON = `${MY_APP}/.mcp.json`;
const CLAUDE = { kind: "claude-json" } as const;
const name = (text: string) => text as ServerName;
const shared = locationKey({ scope: "project", project: MY_APP });

const CLAUDE_JSON = `${JSON.stringify(
  {
    mcpServers: { github: { command: "github-mcp" }, search: { command: "search-mcp" } },
    projects: { [MY_APP]: { mcpServers: {} } },
  },
  null,
  2,
)}\n`;
const MCP = `${JSON.stringify({ mcpServers: { tickets: { command: "tickets-mcp" } } }, null, 2)}\n`;

/** ほかのプログラムが ~/.claude.json のグローバルに added を足す。 */
function addExternally(path = MOCK_CLAUDE_JSON) {
  window.__mockExternalEdit!((text) => {
    const json = JSON.parse(text);
    json.mcpServers.added = { command: "added-mcp" };
    return JSON.stringify(json, null, 2);
  }, path);
}

function userServers() {
  return [...serversAt(useStore.getState(), USER).keys()];
}

describe("外部の変更（F-5）", () => {
  beforeEach(() => startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MCP_JSON]: MCP }));

  it("編集していなければ、黙って読み直して画面に出す", async () => {
    addExternally();
    await onFileChanged(MOCK_CLAUDE_JSON);

    expect(userServers()).toEqual(["github", "search", "added"]);
    expect(useStore.getState().externalChanges).toEqual([]);
    expect(draftStatus(useStore.getState()).unsaved).toBe(false);
  });

  it("編集中なら読み直さずに知らせ、下書きは残す。再読み込みすると下書きを捨てて読み直す", async () => {
    useStore.getState().deleteServer({ location: USER, name: name("search") });
    addExternally();
    await onFileChanged(MOCK_CLAUDE_JSON);

    const state = useStore.getState();
    expect(state.externalChanges).toEqual([{ file: CLAUDE }]);
    expect(userServers()).toEqual(["github"]);
    expect(draftStatus(state).unsaved).toBe(true);

    await reloadFile(CLAUDE);
    expect(userServers()).toEqual(["github", "search", "added"]);
    expect(draftStatus(useStore.getState()).unsaved).toBe(false);
    expect(useStore.getState().externalChanges).toEqual([]);
  });

  it("知らせたあとに保存すると、外部の変更の上に下書きを当て、知らせは消える", async () => {
    useStore.getState().deleteServer({ location: USER, name: name("search") });
    addExternally();
    await onFileChanged(MOCK_CLAUDE_JSON);

    expect(await save()).toBe(true);
    expect(Object.keys(JSON.parse(mockFile(MOCK_CLAUDE_JSON)!).mcpServers)).toEqual(["github", "added"]);
    expect(useStore.getState().externalChanges).toEqual([]);
  });

  it("自分の保存では知らせも読み直しもしない", async () => {
    useStore.getState().deleteServer({ location: USER, name: name("search") });
    await save();
    const before = useStore.getState().load;
    await onFileChanged(MOCK_CLAUDE_JSON);

    expect(useStore.getState().externalChanges).toEqual([]);
    expect(useStore.getState().load).toBe(before);
  });

  it("ほかのファイルの下書きは、読み直しを止めず、読み直しても残る", async () => {
    useStore.getState().deleteServer({ location: shared, name: name("tickets") });
    addExternally();
    await onFileChanged(MOCK_CLAUDE_JSON);

    expect(userServers()).toEqual(["github", "search", "added"]);
    expect(useStore.getState().externalChanges).toEqual([]);
    expect(draftStatus(useStore.getState()).unsavedLocations).toEqual(new Set([shared]));
    expect(serversAt(useStore.getState(), shared).has(name("tickets"))).toBe(false);
  });

  it(".mcp.json のサーバーの有効・無効の下書きは、~/.claude.json の下書きとして扱う", async () => {
    useStore.getState().setEnabled({ location: shared, name: name("tickets") }, false);
    addExternally();
    await onFileChanged(MOCK_CLAUDE_JSON);

    expect(useStore.getState().externalChanges).toEqual([{ file: CLAUDE }]);
  });

  it(".mcp.json が外部で変わっても、編集していなければ読み直す", async () => {
    window.__mockExternalEdit!(() => `{"mcpServers": {"tickets": {"command": "tickets-v2"}}}`, MCP_JSON);
    await onFileChanged(MCP_JSON);

    const tickets = serversAt(useStore.getState(), shared).get(name("tickets"));
    expect(tickets).toMatchObject({ status: "ok", config: { command: "tickets-v2" } });
  });

  it("読み取れない形になったら、編集していなくても読み込まず、理由を添えて知らせる", async () => {
    window.__mockExternalEdit!(() => `{"mcpServers": `);
    await onFileChanged(MOCK_CLAUDE_JSON);

    const state = useStore.getState();
    expect(state.load.status).toBe("ready");
    expect(userServers()).toEqual(["github", "search"]);
    expect(state.externalChanges).toMatchObject([{ file: CLAUDE, problem: expect.stringMatching(/JSON/) }]);
  });
});

describe("watchFiles", () => {
  beforeEach(() => startMockApp({ [MOCK_CLAUDE_JSON]: CLAUDE_JSON, [MCP_JSON]: MCP }));
  afterEach(() => vi.useRealTimers());

  it("続けて来た変更は、最後の変更から少し待って 1 回だけ、変わったファイルのパスで知らせる", async () => {
    const changed: string[] = [];
    const stop = await watchFiles([MOCK_CLAUDE_JSON, MCP_JSON], (path) => changed.push(path), 300);
    vi.useFakeTimers();

    addExternally();
    await vi.advanceTimersByTimeAsync(200);
    addExternally();
    addExternally();
    await vi.advanceTimersByTimeAsync(299);
    expect(changed).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(changed).toEqual([MOCK_CLAUDE_JSON]);

    stop();
    addExternally();
    await vi.advanceTimersByTimeAsync(1000);
    expect(changed).toEqual([MOCK_CLAUDE_JSON]);
  });

  it("見張りから知らせが来ると、画面が読み直される", async () => {
    const stop = await watchFiles([MOCK_CLAUDE_JSON], (path) => void onFileChanged(path), 10);
    addExternally();

    await vi.waitFor(() => expect(userServers()).toContain("added"));
    stop();
  });
});
