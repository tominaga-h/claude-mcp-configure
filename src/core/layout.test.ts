import { describe, expect, it } from "vitest";
import { clampPaneWidths, DEFAULT_PANE_WIDTHS, parsePaneWidths } from "./layout";

describe("clampPaneWidths", () => {
  it("広いウィンドウでは、範囲の中の幅をそのまま使う", () => {
    expect(clampPaneWidths({ sidebar: 320, list: 400 }, 1600)).toEqual({ sidebar: 320, list: 400 });
  });

  it("狭すぎる・広すぎる幅は範囲に収める", () => {
    expect(clampPaneWidths({ sidebar: 50, list: 9999 }, 3000)).toEqual({ sidebar: 200, list: 560 });
  });

  it("詳細の幅が足りなければ、先に一覧を、次にサイドバーを削る", () => {
    // 400 + 500 + 300 = 1200 なので 1000 では 200 足りず、一覧から削る
    expect(clampPaneWidths({ sidebar: 400, list: 500 }, 1000)).toEqual({ sidebar: 400, list: 300 });
    // 900 では 300 足りない。一覧は 240 までの 260 しか削れないので、残りをサイドバーから削る
    expect(clampPaneWidths({ sidebar: 400, list: 500 }, 900)).toEqual({ sidebar: 360, list: 240 });
  });

  it("どちらも最小まで削っても足りなければ、最小のままにする", () => {
    expect(clampPaneWidths({ sidebar: 300, list: 300 }, 600)).toEqual({ sidebar: 200, list: 240 });
  });

  it("既定の幅は、最小のウィンドウ（860px）でも削られない", () => {
    expect(clampPaneWidths(DEFAULT_PANE_WIDTHS, 860)).toEqual(DEFAULT_PANE_WIDTHS);
  });
});

describe("parsePaneWidths", () => {
  it("保存した幅を読む", () => {
    expect(parsePaneWidths('{"sidebar":300,"list":350.4}')).toEqual({ sidebar: 300, list: 350 });
  });

  it("無い・壊れた値は既定に戻す", () => {
    expect(parsePaneWidths(null)).toEqual(DEFAULT_PANE_WIDTHS);
    expect(parsePaneWidths("{")).toEqual(DEFAULT_PANE_WIDTHS);
    expect(parsePaneWidths("[]")).toEqual(DEFAULT_PANE_WIDTHS);
    expect(parsePaneWidths('{"sidebar":"wide"}')).toEqual(DEFAULT_PANE_WIDTHS);
  });
});
