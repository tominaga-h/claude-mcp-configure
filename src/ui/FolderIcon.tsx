/** macOS の Finder のような、塗りつぶした青いフォルダ。奥の面を薄くして手前の面と分ける。 */
export function FolderIcon() {
  return (
    <svg viewBox="0 0 30 24" className="h-6 w-[30px] shrink-0 text-primary" fill="currentColor" aria-hidden>
      <path d="M1 3.5A2.5 2.5 0 0 1 3.5 1h7.2l3 3h12.8A2.5 2.5 0 0 1 29 6.5v14a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 1 20.5Z" opacity={0.6} />
      <rect x="1" y="7" width="28" height="16" rx="2.5" />
    </svg>
  );
}
