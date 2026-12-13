import type { PointerEvent } from "react";

/**
 * 2 つの列のあいだの、幅を変えるつまみ。列の境目に 0 幅で置き、左右 4px ずつをつかめるようにする。
 * ドラッグ中は押した位置から動いた量を onDrag に、離したら onCommit を呼ぶ。
 *
 * 動きはウィンドウで受ける。つまみは幅に合わせて動くので、つまみの上だけで受けると取りこぼす。
 * ダブルクリックでのリセットは置かない。WebKit は動かしたあとでもクリックを出すので、
 * 続けて 2 回ドラッグするとダブルクリックになり、幅が戻ってしまう。
 */
export function ResizeHandle({
  label,
  onDrag,
  onCommit,
}: {
  label: string;
  onDrag: (dx: number) => void;
  onCommit: () => void;
}) {
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // 押したまま動かすと文字の選択になるので止める
    event.preventDefault();
    const startX = event.clientX;
    const root = document.documentElement;
    root.classList.add("resizing");

    const move = (moved: globalThis.PointerEvent) => onDrag(moved.clientX - startX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      root.classList.remove("resizing");
      onCommit();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  return (
    <div className="relative z-10 w-0 shrink-0">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        title="ドラッグで幅を変更"
        className="absolute inset-y-0 -left-1 w-2 cursor-col-resize"
        onPointerDown={down}
      />
    </div>
  );
}
