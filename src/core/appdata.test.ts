import { describe, expect, it } from "vitest";
import { parseRegisteredProjects, serializeRegisteredProjects } from "./appdata";
import type { ProjectPath } from "./model";

const paths = ["/Users/alice/dev/b", "/Users/alice/dev/a"] as ProjectPath[];

describe("parseRegisteredProjects", () => {
  it("書き出したテキストを読むと、同じパスが同じ順に戻る", () => {
    expect(parseRegisteredProjects(serializeRegisteredProjects(paths))).toEqual(paths);
  });

  it("ファイルが無ければ空", () => {
    expect(parseRegisteredProjects(null)).toEqual([]);
  });

  it.each([
    ["JSON として読めない", `{"projects": ["/a"`],
    ["オブジェクトでない", `["/a"]`],
    ["projects が配列でない", `{"projects": "/a"}`],
    ["projects が無い", `{}`],
  ])("%s ときは空", (_, text) => {
    expect(parseRegisteredProjects(text)).toEqual([]);
  });

  it("文字列でないものと空の文字列を捨て、重複は最初の 1 つだけ残す", () => {
    expect(parseRegisteredProjects(`{"projects": ["/a", 1, "", null, "/b", "/a"]}`)).toEqual(["/a", "/b"]);
  });
});

describe("serializeRegisteredProjects", () => {
  it("2 スペースで整形し、末尾に改行を入れる", () => {
    expect(serializeRegisteredProjects(["/a"] as ProjectPath[])).toBe(`{\n  "projects": [\n    "/a"\n  ]\n}\n`);
  });
});
