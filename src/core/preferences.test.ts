import { describe, expect, it } from "vitest";
import { DEFAULT_SIDEBAR_TRANSPARENCY, parseSidebarTransparency, sidebarFillPercent } from "./preferences";

describe("parseSidebarTransparency", () => {
  it("保存した値をそのまま読む", () => {
    expect(parseSidebarTransparency("40")).toBe(40);
    expect(parseSidebarTransparency("0")).toBe(0);
  });

  it("保存していなければ、macOS 標準の半透明にする", () => {
    expect(parseSidebarTransparency(null)).toBe(DEFAULT_SIDEBAR_TRANSPARENCY);
    expect(DEFAULT_SIDEBAR_TRANSPARENCY).toBe(100);
  });

  it("数でない値は既定に戻す", () => {
    expect(parseSidebarTransparency("")).toBe(100);
    expect(parseSidebarTransparency("abc")).toBe(100);
    expect(parseSidebarTransparency("NaN")).toBe(100);
  });

  it("範囲の外は 0〜100 に寄せ、整数にする", () => {
    expect(parseSidebarTransparency("150")).toBe(100);
    expect(parseSidebarTransparency("-5")).toBe(0);
    expect(parseSidebarTransparency("33.6")).toBe(34);
  });
});

describe("sidebarFillPercent", () => {
  it("透明度が高いほど、重ねる色を薄くする", () => {
    expect(sidebarFillPercent(parseSidebarTransparency("100"))).toBe(0);
    expect(sidebarFillPercent(parseSidebarTransparency("0"))).toBe(100);
    expect(sidebarFillPercent(parseSidebarTransparency("70"))).toBe(30);
  });
});
