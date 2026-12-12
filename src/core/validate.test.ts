import { describe, expect, it } from "vitest";
import type { FormConfig } from "./form";
import { hasErrors, validateServer } from "./validate";

const stdio: FormConfig = { type: "stdio", command: "npx", args: ["-y", "pkg"] };
const http: FormConfig = { type: "http", url: "https://api.example.com/mcp" };
const none: ReadonlySet<string> = new Set();

describe("validateServer", () => {
  it("正しい stdio と http にはエラーが無い", () => {
    expect(validateServer("fs", stdio, new Set(["github"]))).toEqual({});
    expect(validateServer("github", http, new Set(["fs"]))).toEqual({});
    expect(hasErrors(validateServer("fs", stdio, none))).toBe(false);
  });

  it("名前が空や空白だけならエラー", () => {
    expect(validateServer("", stdio, none).name).toBeDefined();
    expect(validateServer("   ", stdio, none).name).toBeDefined();
  });

  it("同じスコープのほかのサーバーと名前が重なればエラー", () => {
    const errors = validateServer("github", stdio, new Set(["github", "events"]));

    expect(errors.name).toBeDefined();
    expect(hasErrors(errors)).toBe(true);
  });

  it("大文字と小文字が違うだけの名前は別の名前として通す", () => {
    expect(validateServer("GitHub", stdio, new Set(["github"]))).toEqual({});
  });

  it("stdio は command が必須", () => {
    const errors = validateServer("fs", { type: "stdio", command: "  " }, none);

    expect(Object.keys(errors)).toEqual(["command"]);
  });

  it("type の無い stdio も command が必須", () => {
    expect(Object.keys(validateServer("fs", { type: undefined, command: "" }, none))).toEqual(["command"]);
  });

  it("http / sse は url が必須", () => {
    expect(Object.keys(validateServer("a", { type: "http", url: "" }, none))).toEqual(["url"]);
    expect(Object.keys(validateServer("a", { type: "sse", url: " " }, none))).toEqual(["url"]);
  });

  it.each([
    "api.example.com/mcp",
    "ftp://files.example.com",
    "ws://events.example.com",
    "https:api.example.com",
    "https://",
    "https://exa mple.com",
  ])("http(s) の絶対 URL でない %s はエラー", (url) => {
    expect(Object.keys(validateServer("a", { type: "http", url }, none))).toEqual(["url"]);
  });

  it.each(["http://localhost:3000/mcp", "HTTPS://API.EXAMPLE.COM/mcp?x=1"])(
    "http(s) の絶対 URL %s は通す",
    (url) => {
      expect(validateServer("a", { type: "sse", url }, none)).toEqual({});
    },
  );

  it("env のキーが空なら、その行にエラーを付ける", () => {
    const config: FormConfig = {
      type: "stdio",
      command: "npx",
      env: [
        { key: "A", value: "1" },
        { key: " ", value: "2" },
      ],
    };

    expect(validateServer("fs", config, none)).toEqual({ keys: { 1: expect.any(String) } });
  });

  it("同じキーの行が重なれば、2 つ目以降の行にエラーを付ける", () => {
    const config: FormConfig = {
      type: "http",
      url: "https://api.example.com/mcp",
      headers: [
        { key: "Authorization", value: "a" },
        { key: "X-Trace", value: "b" },
        { key: "Authorization", value: "c" },
        { key: "Authorization", value: "d" },
      ],
    };

    const errors = validateServer("github", config, none);

    expect(Object.keys(errors.keys ?? {})).toEqual(["2", "3"]);
  });

  it("値が空の行は通す", () => {
    const config: FormConfig = { type: "stdio", command: "npx", env: [{ key: "TOKEN", value: "" }] };

    expect(validateServer("fs", config, none)).toEqual({});
  });

  it("複数の問題はまとめて返す", () => {
    const config: FormConfig = { type: "http", url: "", headers: [{ key: "", value: "x" }] };

    expect(Object.keys(validateServer("", config, none)).sort()).toEqual(["keys", "name", "url"]);
  });
});
