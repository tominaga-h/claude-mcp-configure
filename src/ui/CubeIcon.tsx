/**
 * サーバーのアイコン。アプリのアイコンと同じ、上が明るく右が暗い立方体。色は currentColor で、
 * 面の明るさは不透明度で付ける。outline は青地の選択中の行で使う線だけの立方体。
 */
export function CubeIcon({ className, outline = false }: { className?: string; outline?: boolean }) {
  if (outline)
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinejoin="round"
        className={className}
        aria-hidden
      >
        <path d="M12 2.5 20.25 7.25v9.5L12 21.5l-8.25-4.75v-9.5Z" />
        <path d="M3.75 7.25 12 12l8.25-4.75M12 12v9.5" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12 2.5 20.25 7.25 12 12 3.75 7.25Z" opacity={0.55} />
      <path d="M3.75 7.25 12 12v9.5l-8.25-4.75Z" opacity={0.8} />
      <path d="M20.25 7.25 12 12v9.5l8.25-4.75Z" />
    </svg>
  );
}
