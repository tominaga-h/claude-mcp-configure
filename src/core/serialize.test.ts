import { describe, expect, it } from "vitest";
import { serverToJson } from "./serialize";

describe("serverToJson", () => {
  it("stdio は type, command, args, env の順に並べ、そのあとに不明なキーを元の順で続ける", () => {
    const json = serverToJson(
      { type: "stdio", command: "npx", args: ["-y", "pkg"], env: { TOKEN: "x" } },
      [
        ["timeout", 30],
        ["alwaysAllow", ["read"]],
      ],
    );

    expect(JSON.stringify(json)).toBe(
      `{"type":"stdio","command":"npx","args":["-y","pkg"],"env":{"TOKEN":"x"},"timeout":30,"alwaysAllow":["read"]}`,
    );
  });

  it("http / sse は type, url, headers の順に並べ、そのあとに不明なキーを続ける", () => {
    const json = serverToJson(
      { type: "sse", url: "https://example.com/sse", headers: { Authorization: "Bearer x" } },
      [["oauth", { clientId: "abc" }]],
    );

    expect(JSON.stringify(json)).toBe(
      `{"type":"sse","url":"https://example.com/sse","headers":{"Authorization":"Bearer x"},"oauth":{"clientId":"abc"}}`,
    );
  });

  it("type が undefined の stdio は type キーを書かない", () => {
    expect(Object.keys(serverToJson({ type: undefined, command: "uvx" }, []))).toEqual(["command"]);
  });

  it("無い args / env / headers は書かない", () => {
    expect(serverToJson({ type: "stdio", command: "node" }, [])).toEqual({
      type: "stdio",
      command: "node",
    });
    expect(Object.keys(serverToJson({ type: "http", url: "https://example.com" }, []))).toEqual([
      "type",
      "url",
    ]);
  });

  it("空の args は書く", () => {
    expect(serverToJson({ type: undefined, command: "node", args: [] }, [])).toEqual({
      command: "node",
      args: [],
    });
  });

  it("__proto__ という名前のキーも自分のプロパティとして残る", () => {
    const env = Object.fromEntries([["__proto__", "env-value"]]);
    const headers = Object.fromEntries([["__proto__", "header-value"]]);

    const stdio = serverToJson({ type: undefined, command: "node", env }, [["__proto__", 1]]);
    const remote = serverToJson({ type: "http", url: "https://example.com", headers }, []);

    expect(Object.keys(stdio)).toEqual(["command", "env", "__proto__"]);
    expect(JSON.stringify(stdio)).toBe(
      `{"command":"node","env":{"__proto__":"env-value"},"__proto__":1}`,
    );
    expect(JSON.stringify(remote)).toBe(
      `{"type":"http","url":"https://example.com","headers":{"__proto__":"header-value"}}`,
    );
  });
});
