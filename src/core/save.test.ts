import { describe, expect, it } from "vitest";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import mcpJson from "../../tests/fixtures/mcp.json?raw";
import { diffServers } from "./diff";
import { locationKey, USER, type LocationKey } from "./location";
import type { OkServer, ParsedServer, ProjectPath, ServerLocation, ServerMap, ServerName } from "./model";
import { parseClaudeJson, parseMcpJson } from "./parse";
import { groupByFile, planSave, takeExternalChanges, type FileEdits, type McpjsonToggle } from "./save";

function userServers(text: string): ServerMap {
  const result = parseClaudeJson(text);
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.error)}`);
  return result.value.user;
}

const base = userServers(claudeJson);
const name = (text: string) => text as ServerName;
const user: ServerLocation = { scope: "user" };

/** 読み込んだ状態から下書きへの差分を、ファイルごとにまとめる。 */
function fileEdits(...drafts: [ServerLocation, ServerMap, ServerMap][]): FileEdits[] {
  return groupByFile(
    drafts.map(([location, before, after]) => ({ location, edits: diffServers(location, before, after) })),
  );
}

/** グローバルの下書きだけを保存するときの計画。 */
function planUser(baseText: string, latestText: string, working: ServerMap, options?: { overwrite?: boolean }) {
  const [file] = fileEdits([user, userServers(baseText), working]);
  return planSave(file ?? { file: { kind: "claude-json" }, changes: [] }, baseText, latestText, options);
}

function replaced(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`text does not contain ${from}`);
  return text.replace(from, to);
}

function withServer(servers: ServerMap, key: string, server: ParsedServer): ServerMap {
  return new Map(servers).set(name(key), server);
}

const eventsV2: OkServer = {
  status: "ok",
  config: { type: "sse", url: "https://events.example.com/v2" },
  unknownKeys: [],
};
const eventsUrl = `"url": "https://events.example.com/sse"`;
const eventsV2Url = `"url": "https://events.example.com/v2"`;

describe("planSave", () => {
  it("1 件だけ編集して保存すると、そのエントリの外側のバイトは 1 つも変わらない", () => {
    const plan = planUser(claudeJson, claudeJson, withServer(base, "events", eventsV2));

    expect(plan).toEqual({ status: "write", text: replaced(claudeJson, eventsUrl, eventsV2Url) });
  });

  it("読み込んだあとに外部で numStartups が変わっても、その変更を残して保存する", () => {
    const latest = replaced(claudeJson, `"numStartups": 42`, `"numStartups": 43`);

    const plan = planUser(claudeJson, latest, withServer(base, "events", eventsV2));

    expect(plan).toEqual({ status: "write", text: replaced(latest, eventsUrl, eventsV2Url) });
  });

  it("編集していないサーバーが外部で変わっても競合にせず、その変更を残す", () => {
    const latest = replaced(claudeJson, `"Bearer ghp_FAKE"`, `"Bearer ghp_ROTATED"`);

    const plan = planUser(claudeJson, latest, withServer(base, "events", eventsV2));

    expect(plan).toEqual({ status: "write", text: replaced(latest, eventsUrl, eventsV2Url) });
  });

  it("編集したサーバーが外部でも変わっていたら、書かずに競合を返す", () => {
    const latest = replaced(claudeJson, eventsUrl, `"url": "https://events.example.com/external"`);

    expect(planUser(claudeJson, latest, withServer(base, "events", eventsV2))).toEqual({
      status: "conflict",
      servers: [{ location: USER, name: "events" }],
    });
  });

  it("消したサーバーが外部で変わっていても競合になる", () => {
    const latest = replaced(claudeJson, eventsUrl, `"url": "https://events.example.com/external"`);
    const working = new Map(base);
    working.delete(name("events"));

    expect(planUser(claudeJson, latest, working)).toEqual({
      status: "conflict",
      servers: [{ location: USER, name: "events" }],
    });
  });

  it("overwrite なら、競合しても自分の変更で上書きし、ほかの外部の変更は残す", () => {
    const latest = replaced(
      replaced(claudeJson, eventsUrl, `"url": "https://events.example.com/external"`),
      `"numStartups": 42`,
      `"numStartups": 43`,
    );

    const plan = planUser(claudeJson, latest, withServer(base, "events", eventsV2), { overwrite: true });

    expect(plan).toEqual({
      status: "write",
      text: replaced(replaced(claudeJson, `"numStartups": 42`, `"numStartups": 43`), eventsUrl, eventsV2Url),
    });
  });

  it("消したサーバーだけがファイルから消える", () => {
    const working = new Map(base);
    working.delete(name("github"));

    const plan = planUser(claudeJson, claudeJson, working);

    const github = `"github": {
      "type": "http",
      "url": "https://api.example.com/mcp/",
      "headers": { "Authorization": "Bearer ghp_FAKE" }
    },
    `;
    expect(plan).toEqual({ status: "write", text: replaced(claudeJson, github, "") });
  });

  it("名前を変えると、古いエントリが消え、新しい名前が同じ位置に入る", () => {
    const working = new Map([...base].map(([key, server]) => [key === "filesystem" ? name("fs") : key, server]));

    const plan = planUser(claudeJson, claudeJson, working);

    if (plan.status !== "write") throw new Error("expected a write");
    expect(Object.keys(userServersJson(plan.text))).toEqual(["github", "fs", "docs-search", "events"]);
    expect(userServersJson(plan.text).fs).toEqual({
      command: "npx",
      args: ["-y", "@example/fs-mcp", "/Users/alice/notes"],
    });
  });

  it("下書きが読み込んだときのままなら、最新のテキストをそのまま返す", () => {
    const latest = replaced(claudeJson, `"numStartups": 42`, `"numStartups": 43`);

    expect(planUser(claudeJson, latest, base)).toEqual({ status: "write", text: latest });
  });

  it("保存の直前に読み直したテキストが JSON として読めなければ、書かずに例外を投げる", () => {
    const truncated = claudeJson.slice(0, claudeJson.length / 2);

    expect(() => planUser(claudeJson, truncated, withServer(base, "events", eventsV2))).toThrow(Error);
  });
});

describe("takeExternalChanges", () => {
  it("競合したサーバーは外部の内容にし、ほかの下書きは残す", () => {
    const externalUrl = `"url": "https://events.example.com/external"`;
    const latest = replaced(replaced(claudeJson, eventsUrl, externalUrl), `"numStartups": 42`, `"numStartups": 43`);
    const filesystem = base.get(name("filesystem")) as OkServer;
    const myFilesystem: OkServer = { ...filesystem, config: { type: undefined, command: "bunx" } };
    const working = withServer(withServer(base, "events", eventsV2), "filesystem", myFilesystem);

    const [edits] = fileEdits([user, base, working]);

    const taken = takeExternalChanges(edits, latest, [{ location: USER, name: name("events") }]);

    const latestServers = userServers(latest);
    const takenUser = taken.get(USER)!;
    expect(takenUser.get(name("events"))).toEqual(latestServers.get(name("events")));
    expect(diffServers(user, latestServers, takenUser)).toEqual([
      { path: ["mcpServers", "filesystem"], value: { command: "bunx" } },
    ]);
  });
});

function userServersJson(text: string): Record<string, unknown> {
  return (JSON.parse(text) as { mcpServers: Record<string, unknown> }).mcpServers;
}

const MY_APP = "/Users/alice/dev/my-app" as ProjectPath;
const local: ServerLocation = { scope: "local", project: MY_APP };
const project: ServerLocation = { scope: "project", project: MY_APP };
const localBase = parseClaudeJsonOrThrow(claudeJson).projects.get(MY_APP)!.servers;
const mcpBase = parseMcpJsonOrThrow(mcpJson);
const cache: OkServer = { status: "ok", config: { type: undefined, command: "redis-mcp" }, unknownKeys: [] };
const at = (location: ServerLocation, key: string) => ({ location: locationKey(location), name: name(key) });

/** ~/.claude.json の my-app の local の、最後のサーバー（db）の終わり。 */
const dbEnd = `"env": { "DATABASE_URL": "postgres://localhost/my_app_dev" }
        }`;
/** .mcp.json の最後のサーバー（tickets）の終わり。 */
const ticketsEnd = `"Authorization": "Bearer \${TICKETS_TOKEN}"
      }
    }`;

describe("ファイルごとの保存", () => {
  it("user と local の編集は ~/.claude.json 1 つにまとまり、その 2 つのエントリだけが変わる", () => {
    const files = fileEdits(
      [user, base, withServer(base, "events", eventsV2)],
      [local, localBase, withServer(localBase, "cache", cache)],
    );

    expect(files.map(({ file }) => file)).toEqual([{ kind: "claude-json" }]);
    const cacheEntry = `,\n        "cache": {\n          "command": "redis-mcp"\n        }`;
    expect(planSave(files[0], claudeJson, claudeJson)).toEqual({
      status: "write",
      text: replaced(replaced(claudeJson, eventsUrl, eventsV2Url), dbEnd, dbEnd + cacheEntry),
    });
  });

  it(".mcp.json だけを編集すると、~/.claude.json には書かず、.mcp.json の mcpServers 以外のキーも残る", () => {
    const files = fileEdits([project, mcpBase, withServer(mcpBase, "cache", cache)]);

    expect(files.map(({ file }) => file)).toEqual([{ kind: "mcp-json", project: MY_APP }]);
    const cacheEntry = `,\n    "cache": {\n      "command": "redis-mcp"\n    }`;
    expect(planSave(files[0], mcpJson, mcpJson)).toEqual({
      status: "write",
      text: replaced(mcpJson, ticketsEnd, ticketsEnd + cacheEntry),
    });
  });

  it("user と .mcp.json を編集すると、ファイルごとに分かれ、~/.claude.json が先に来る", () => {
    const files = fileEdits(
      [project, mcpBase, withServer(mcpBase, "cache", cache)],
      [user, base, withServer(base, "events", eventsV2)],
    );

    expect(files.map(({ file }) => file)).toEqual([{ kind: "claude-json" }, { kind: "mcp-json", project: MY_APP }]);
  });

  it("無い .mcp.json に足すと、mcpServers だけを持つ 2 スペースのファイルを、末尾の改行つきで作る", () => {
    const server: OkServer = { status: "ok", config: { type: undefined, command: "npx", args: ["-y", "x"] }, unknownKeys: [] };
    const [file] = fileEdits([project, new Map(), new Map([[name("name"), server]])]);

    expect(planSave(file, null, null)).toEqual({
      status: "write",
      text: `{\n  "mcpServers": {\n    "name": {\n      "command": "npx",\n      "args": [\n        "-y",\n        "x"\n      ]\n    }\n  }\n}\n`,
    });
  });

  it("読み込んだときに無かった .mcp.json が保存の前に作られていたら、その中身を残して足す", () => {
    const [file] = fileEdits([project, new Map(), new Map([[name("cache"), cache]])]);
    const created = `{\n  "mcpServers": {\n    "other": { "command": "o" }\n  }\n}\n`;

    expect(planSave(file, null, created)).toEqual({
      status: "write",
      text: `{\n  "mcpServers": {\n    "other": { "command": "o" },\n    "cache": {\n      "command": "redis-mcp"\n    }\n  }\n}\n`,
    });
  });

  it("足そうとした名前が、無かった .mcp.json に外部で作られていたら競合", () => {
    const [file] = fileEdits([project, new Map(), new Map([[name("cache"), cache]])]);
    const created = `{\n  "mcpServers": {\n    "cache": { "command": "other" }\n  }\n}\n`;

    expect(planSave(file, null, created)).toEqual({ status: "conflict", servers: [at(project, "cache")] });
  });

  it("local で編集したサーバーが外部でも変わっていたら、その場所と名前で競合を返す", () => {
    const latest = replaced(claudeJson, `"command": "node"`, `"command": "bun"`);
    const working = new Map(localBase);
    working.delete(name("db"));
    const [file] = fileEdits([user, base, withServer(base, "events", eventsV2)], [local, localBase, working]);

    expect(planSave(file, claudeJson, latest)).toEqual({ status: "conflict", servers: [at(local, "db")] });
  });

  it("projects[パス] がオブジェクトでなければ、書かずに例外を投げる（手動登録したパスで起こりうる）", () => {
    const text = `{\n  "projects": {\n    "/Users/alice/dev/odd": "not an object"\n  }\n}\n`;
    const odd: ServerLocation = { scope: "local", project: "/Users/alice/dev/odd" as ProjectPath };
    const [file] = fileEdits([odd, new Map(), new Map([[name("cache"), cache]])]);

    expect(() => planSave(file, text, text)).toThrow(Error);
  });

  it("取り込むと、競合した場所の編集は捨て、ほかの場所の下書きは最新のテキストの上に残す", () => {
    const latest = replaced(claudeJson, `"command": "node"`, `"command": "bun"`);
    const working = new Map(localBase);
    working.delete(name("db"));
    const [file] = fileEdits([user, base, withServer(base, "events", eventsV2)], [local, localBase, working]);

    const taken = takeExternalChanges(file, latest, [at(local, "db")]);

    expect([...taken.keys()]).toEqual<LocationKey[]>([USER]);
    expect(diffServers(user, userServers(latest), taken.get(USER)!)).toEqual([
      { path: ["mcpServers", "events"], value: { type: "sse", url: "https://events.example.com/v2" } },
    ]);
  });
});

function parseClaudeJsonOrThrow(text: string) {
  const result = parseClaudeJson(text);
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.error)}`);
  return result.value;
}

function parseMcpJsonOrThrow(text: string): ServerMap {
  const result = parseMcpJson(text);
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.error)}`);
  return result.value.servers;
}

describe(".mcp.json のサーバーの有効・無効（disabledMcpjsonServers）", () => {
  const disabledPath = `"disabledMcpjsonServers": ["browser"]`;
  const toggle = (project: string, key: string, disabled: boolean): McpjsonToggle => ({
    project: project as ProjectPath,
    name: name(key),
    disabled,
  });
  const plan = (latest: string, ...toggles: McpjsonToggle[]) => {
    const files = groupByFile([], toggles);
    expect(files.map(({ file }) => file)).toEqual([{ kind: "claude-json" }]);
    return planSave(files[0], claudeJson, latest);
  };

  it("切り替えだけなら ~/.claude.json にだけ書き、.mcp.json は保存の対象にならない", () => {
    expect(groupByFile([], [toggle(MY_APP, "tickets", true)]).map(({ file }) => file)).toEqual([
      { kind: "claude-json" },
    ]);
  });

  it("無効にすると、そのプロジェクトのリストの末尾に名前が入り、ほかのバイトは変わらない", () => {
    expect(plan(claudeJson, toggle(MY_APP, "tickets", true))).toEqual({
      status: "write",
      text: replaced(claudeJson, disabledPath, `"disabledMcpjsonServers": [\n        "browser",\n        "tickets"\n      ]`),
    });
  });

  it("有効に戻すと、リストから名前が消える", () => {
    expect(plan(claudeJson, toggle(MY_APP, "browser", false))).toEqual({
      status: "write",
      text: replaced(claudeJson, disabledPath, `"disabledMcpjsonServers": []`),
    });
  });

  it("すでに無効の名前を無効にしても、無効でない名前を有効にしても、何も書き換えない", () => {
    expect(plan(claudeJson, toggle(MY_APP, "browser", true), toggle(MY_APP, "tickets", false))).toEqual({
      status: "write",
      text: claudeJson,
    });
  });

  it("読み込んだあとに外部でリストが変わっていても競合にせず、外部で足された名前を残す", () => {
    const latest = replaced(claudeJson, disabledPath, `"disabledMcpjsonServers": ["browser", "external"]`);

    expect(plan(latest, toggle(MY_APP, "tickets", true), toggle(MY_APP, "browser", false))).toEqual({
      status: "write",
      text: replaced(latest, `["browser", "external"]`, `[\n        "external",\n        "tickets"\n      ]`),
    });
  });

  it("projects に無いパスには、disabledMcpjsonServers だけを持つエントリを作る", () => {
    const result = plan(claudeJson, toggle("/Users/alice/dev/new", "x", true));

    if (result.status !== "write") throw new Error("expected a write");
    expect(JSON.parse(result.text).projects["/Users/alice/dev/new"]).toEqual({ disabledMcpjsonServers: ["x"] });
  });

  it("同じディレクトリが NFD と NFC の 2 つのキーで入っていれば、有効に戻すとどちらのリストからも消す", () => {
    const NFC = "/Users/alice/dev/プロジェクト".normalize("NFC");
    const NFD = NFC.normalize("NFD");
    const text = JSON.stringify({ projects: { [NFD]: { disabledMcpjsonServers: ["a"] }, [NFC]: { disabledMcpjsonServers: ["a", "b"] } } });
    const [file] = groupByFile([], [toggle(NFC, "a", false)]);

    const result = planSave(file, text, text);

    if (result.status !== "write") throw new Error("expected a write");
    expect(JSON.parse(result.text).projects).toEqual({
      [NFD]: { disabledMcpjsonServers: [] },
      [NFC]: { disabledMcpjsonServers: ["b"] },
    });
  });
});
