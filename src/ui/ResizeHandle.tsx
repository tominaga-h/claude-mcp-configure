import { useRef, type PointerEvent } from "react";

/**
 * 2 つの列のあいだの、幅を変えるつまみ。列の境目に 0 幅で置き、左右 4px ずつをつかめるようにする。
 * ドラッグ中は動いた量を onDrag に、離したら onCommit を呼ぶ。ダブルクリックで onReset。
 */
export function ResizeHandle({
  label,
  onDrag,
  onCommit,
  onReset,
}: {
  label: string;
  onDrag: (dx: number) => void;
  onCommit: () => void;
  onReset: () => void;
}) {
  const start = useRef<number | null>(null);

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = event.clientX;
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current !== null) onDrag(event.clientX - start.current);
  };
  const up = () => {
    if (start.current === null) return;
    start.current = null;
    onCommit();
  };

  return (
    <div className="relative z-10 w-0 shrink-0">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        title="ドラッグで幅を変更（ダブルクリックで元の幅）"
        className="absolute inset-y-0 -left-1 w-2 cursor-col-resize"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={onReset}
      />
    </div>
  );
}
