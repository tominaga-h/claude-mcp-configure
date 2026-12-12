#!/usr/bin/env bash
# 開発用: ~/.claude.json のコピーを指定してアプリを起動し、ウィンドウだけを撮影して終了する。
# 使い方: scripts/dev-screenshot.sh <claude.json のコピー> <出力 png> [起動後に待つ秒数]
# 本物の ~/.claude.json を渡すことは禁止（書き込みテストで壊さないため）。
set -euo pipefail

copy="$1"
out="$2"
settle="${3:-3}"

if [ "$(cd "$(dirname "$copy")" && pwd -P)/$(basename "$copy")" = "$(cd ~ && pwd -P)/.claude.json" ]; then
  echo "本物の ~/.claude.json は指定できません" >&2
  exit 1
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
log="$(mktemp -t mcp-configure-dev)"

# 前回の起動が残っていると、新しいアプリは起動できないのに古いウィンドウを撮ってしまう
if lsof -nP -iTCP:1420 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "ポート 1420 が使用中です（前回の開発サーバーが残っています）。止めてから実行してください:" >&2
  lsof -nP -iTCP:1420 -sTCP:LISTEN >&2
  exit 1
fi
if pgrep -f "target/debug/mcp-configure" >/dev/null 2>&1; then
  echo "mcp-configure がすでに起動しています。終了してから実行してください:" >&2
  pgrep -fl "target/debug/mcp-configure" >&2
  exit 1
fi

MCP_CONFIGURE_CLAUDE_JSON="$copy" pnpm --dir "$root" tauri dev >"$log" 2>&1 &
pid=$!
kill_tree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do
    kill_tree "$child"
  done
  kill "$1" 2>/dev/null || true
}
cleanup() {
  # pnpm → tauri → vite / アプリ本体と孫まで続くので、子孫ごと止める
  kill_tree "$pid"
}
trap cleanup EXIT

window_id() {
  swift -e 'import CoreGraphics
let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for w in l where (w["kCGWindowOwnerName"] as? String) == "mcp-configure" && (w["kCGWindowLayer"] as? Int) == 0 {
  print(w["kCGWindowNumber"]!); break
}' 2>/dev/null
}

wid=""
for _ in $(seq 1 300); do
  wid="$(window_id)"
  [ -n "$wid" ] && break
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "起動に失敗しました。ログ: $log" >&2
    tail -20 "$log" >&2
    exit 1
  fi
  sleep 1
done
[ -n "$wid" ] || { echo "ウィンドウが見つかりません。ログ: $log" >&2; exit 1; }

sleep "$settle"
screencapture -x -o -l "$wid" "$out"
echo "saved $out (log: $log)"
