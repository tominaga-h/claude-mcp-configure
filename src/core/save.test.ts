import { describe, expect, it } from "vitest";
import claudeJson from "../../tests/fixtures/claude.json?raw";
import { diffServers } from "./diff";
import type { OkServer, ParsedServer, ServerMap, ServerName } from "./model";
import { parseClaudeJson } from "./parse";
import { planSave, takeExternalChanges } from "./save";

function userServers(text: string): ServerMap {
  const result = parseClaudeJson(text);
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.error)}`);
  return result.value.user;
}

const base = userServers(claudeJson);
const name = (text: string) => text as ServerName;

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
    const plan = planSave(claudeJson, claudeJson, withServer(base, "events", eventsV2));

    expect(plan).toEqual({ status: "write", text: replaced(claudeJson, eventsUrl, eventsV2Url) });
  });

  it("読み込んだあとに外部で numStartups が変わっても、その変更を残して保存する", () => {
    const latest = replaced(claudeJson, `"numStartups": 42`, `"numStartups": 43`);

    const plan = planSave(claudeJson, latest, withServer(base, "events", eventsV2));

    expect(plan).toEqual({ status: "write", text: replaced(latest, eventsUrl, eventsV2Url) });
  });

  it("編集していないサーバーが外部で変わっても競合にせず、その変更を残す", () => {
    const latest = replaced(claudeJson, `"Bearer ghp_FAKE"`, `"Bearer ghp_ROTATED"`);

    const plan = planSave(claudeJson, latest, withServer(base, "events", eventsV2));

    expect(plan).toEqual({ status: "write", text: replaced(latest, eventsUrl, eventsV2Url) });
  });

  it("編集したサーバーが外部でも変わっていたら、書かずに競合を返す", () => {
    const latest = replaced(claudeJson, eventsUrl, `"url": "https://events.example.com/external"`);

    expect(planSave(claudeJson, latest, withServer(base, "events", eventsV2))).toEqual({
      status: "conflict",
      names: ["events"],
    });
  });

  it("消したサーバーが外部で変わっていても競合になる", () => {
    const latest = replaced(claudeJson, eventsUrl, `"url": "https://events.example.com/external"`);
    const working = new Map(base);
    working.delete(name("events"));

    expect(planSave(claudeJson, latest, working)).toEqual({ status: "conflict", names: ["events"] });
  });

  it("overwrite なら、競合しても自分の変更で上書きし、ほかの外部の変更は残す", () => {
    const latest = replaced(
      replaced(claudeJson, eventsUrl, `"url": "https://events.example.com/external"`),
      `"numStartups": 42`,
      `"numStartups": 43`,
    );

    const plan = planSave(claudeJson, latest, withServer(base, "events", eventsV2), { overwrite: true });

    expect(plan).toEqual({
      status: "write",
      text: replaced(replaced(claudeJson, `"numStartups": 42`, `"numStartups": 43`), eventsUrl, eventsV2Url),
    });
  });

  it("消したサーバーだけがファイルから消える", () => {
    const working = new Map(base);
    working.delete(name("github"));

    const plan = planSave(claudeJson, claudeJson, working);

    const github = `"github": {
      "type": "http",
      "url": "https://api.example.com/mcp/",
      "headers": { "Authorization": "Bearer ghp_FAKE" }
    },
    `;
    expect(plan).toEqual({ status: "write", text: replaced(claudeJson, github, "") });
  });

  it("名前を変えると、古いエントリが消えて新しい名前が最後に入る", () => {
    const working = new Map([...base].map(([key, server]) => [key === "events" ? name("stream") : key, server]));

    const plan = planSave(claudeJson, claudeJson, working);

    if (plan.status !== "write") throw new Error("expected a write");
    expect(Object.keys(userServersJson(plan.text))).toEqual(["github", "filesystem", "docs-search", "stream"]);
    expect(userServersJson(plan.text).stream).toEqual({ type: "sse", url: "https://events.example.com/sse" });
  });

  it("下書きが読み込んだときのままなら、最新のテキストをそのまま返す", () => {
    const latest = replaced(claudeJson, `"numStartups": 42`, `"numStartups": 43`);

    expect(planSave(claudeJson, latest, base)).toEqual({ status: "write", text: latest });
  });

  it("保存の直前に読み直したテキストが JSON として読めなければ、書かずに例外を投げる", () => {
    const truncated = claudeJson.slice(0, claudeJson.length / 2);

    expect(() => planSave(claudeJson, truncated, withServer(base, "events", eventsV2))).toThrow(Error);
  });
});

describe("takeExternalChanges", () => {
  it("競合したサーバーは外部の内容にし、ほかの下書きは残す", () => {
    const externalUrl = `"url": "https://events.example.com/external"`;
    const latest = replaced(replaced(claudeJson, eventsUrl, externalUrl), `"numStartups": 42`, `"numStartups": 43`);
    const filesystem = base.get(name("filesystem")) as OkServer;
    const myFilesystem: OkServer = { ...filesystem, config: { type: undefined, command: "bunx" } };
    const working = withServer(withServer(base, "events", eventsV2), "filesystem", myFilesystem);

    const taken = takeExternalChanges(claudeJson, latest, working, [name("events")]);

    const latestServers = userServers(latest);
    expect(taken.get(name("events"))).toEqual(latestServers.get(name("events")));
    expect(diffServers({ scope: "user" }, latestServers, taken)).toEqual([
      { path: ["mcpServers", "filesystem"], value: { command: "bunx" } },
    ]);
  });
});

function userServersJson(text: string): Record<string, unknown> {
  return (JSON.parse(text) as { mcpServers: Record<string, unknown> }).mcpServers;
}
