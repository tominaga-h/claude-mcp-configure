/**
 * サイドバーの透明度（%）。100 は macOS 標準の半透明（vibrancy）そのままで、0 は透けない。
 * vibrancy より透けさせる手段は無いので、100 が上限になる。
 */
export type SidebarTransparency = number & { readonly __brand: "SidebarTransparency" };

export const DEFAULT_SIDEBAR_TRANSPARENCY = 100 as SidebarTransparency;

/** 保存してあった値を読む。無い・数でない値は既定に、範囲の外は端に寄せる。 */
export function parseSidebarTransparency(stored: string | null): SidebarTransparency {
  const value = stored === null || stored.trim() === "" ? Number.NaN : Number(stored);
  if (!Number.isFinite(value)) return DEFAULT_SIDEBAR_TRANSPARENCY;
  return Math.round(Math.min(100, Math.max(0, value))) as SidebarTransparency;
}

/** vibrancy の上に重ねるサイドバーの色の濃さ（%）。透明度の裏返し。 */
export function sidebarFillPercent(transparency: SidebarTransparency): number {
  return 100 - transparency;
}
