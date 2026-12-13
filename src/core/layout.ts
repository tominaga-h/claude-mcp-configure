/** サイドバーとサーバー一覧の幅（px）。詳細は残りの幅を使う。 */
export type PaneWidths = { sidebar: number; list: number };

export const DEFAULT_PANE_WIDTHS: PaneWidths = { sidebar: 260, list: 340 };

const SIDEBAR = { min: 200, max: 420 };
const LIST = { min: 240, max: 560 };
/**
 * 詳細のフォームとプレビューが崩れない幅。サイドバーと一覧の最小と足すと、ウィンドウの最小幅（860px）になる。
 */
const DETAIL_MIN = 420;

/**
 * それぞれの範囲に収め、詳細に DETAIL_MIN を残す。足りなければ一覧から、次にサイドバーから削る。
 * ウィンドウを狭めたときもこの結果で描くので、覚えている幅は変えない。
 */
export function clampPaneWidths(widths: PaneWidths, windowWidth: number): PaneWidths {
  const sidebar = clamp(widths.sidebar, SIDEBAR.min, SIDEBAR.max);
  const list = clamp(widths.list, LIST.min, LIST.max);
  const over = sidebar + list + DETAIL_MIN - windowWidth;
  if (over <= 0) return { sidebar, list };
  const fromList = Math.min(over, list - LIST.min);
  const fromSidebar = Math.min(over - fromList, sidebar - SIDEBAR.min);
  return { sidebar: sidebar - fromSidebar, list: list - fromList };
}

/** 保存してあった幅を読む。壊れていれば既定に戻す。 */
export function parsePaneWidths(stored: string | null): PaneWidths {
  try {
    const value: unknown = stored === null ? null : JSON.parse(stored);
    if (typeof value !== "object" || value === null) return DEFAULT_PANE_WIDTHS;
    const { sidebar, list } = value as Record<string, unknown>;
    return {
      sidebar: Number.isFinite(sidebar) ? Math.round(sidebar as number) : DEFAULT_PANE_WIDTHS.sidebar,
      list: Number.isFinite(list) ? Math.round(list as number) : DEFAULT_PANE_WIDTHS.list,
    };
  } catch {
    return DEFAULT_PANE_WIDTHS;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
