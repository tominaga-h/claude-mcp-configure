import { describe, expect, it } from "vitest";
import type { ServerConfig } from "./model";
import { literalSecrets } from "./secrets";

const stdio = (env: Record<string, string>): ServerConfig => ({ type: undefined, command: "npx", env });
const http = (headers: Record<string, string>): ServerConfig => ({ type: "http", url: "https://x.example.com", headers });

describe("literalSecrets", () => {
  it("env に値がそのまま書かれていれば、そのキーを返す", () => {
    expect(literalSecrets(stdio({ GITHUB_TOKEN: "ghp_FAKE", REGION: "us-east-1" }))).toEqual([
      { field: "env", key: "GITHUB_TOKEN" },
      { field: "env", key: "REGION" },
    ]);
  });

  it("headers も同じように見る", () => {
    expect(literalSecrets(http({ Authorization: "Bearer ghp_FAKE" }))).toEqual([
      { field: "headers", key: "Authorization" },
    ]);
  });

  it.each([
    ["${GITHUB_TOKEN}"],
    ["${GITHUB_TOKEN:-}"],
    ["${API_BASE:-https://api.example.com}"],
    ["Bearer ${GITHUB_TOKEN}"],
  ])("%s は環境変数の参照なので警告しない", (value) => {
    expect(literalSecrets(stdio({ KEY: value }))).toEqual([]);
    expect(literalSecrets(http({ KEY: value }))).toEqual([]);
  });

  it.each([["$GITHUB_TOKEN"], ["${}"], ["${1TOKEN}"], ["{GITHUB_TOKEN}"]])(
    "%s は参照の形になっていないので警告する",
    (value) => {
      expect(literalSecrets(stdio({ KEY: value }))).toEqual([{ field: "env", key: "KEY" }]);
    },
  );

  it("空の値と、env / headers が無いものは警告しない", () => {
    expect(literalSecrets(stdio({ EMPTY: "" }))).toEqual([]);
    expect(literalSecrets({ type: undefined, command: "npx" })).toEqual([]);
    expect(literalSecrets({ type: "sse", url: "https://x.example.com" })).toEqual([]);
  });
});
