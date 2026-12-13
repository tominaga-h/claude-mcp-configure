# CLAUDE.md

Claude Code と Claude Desktop の MCP サーバー設定を、スコープごとに一覧・編集する Tauri v2 アプリ。MVP は macOS（Apple Silicon）専用。

- 仕様: [SPEC.md](SPEC.md)（要件の正本。F-*/S-*/N-* の番号で参照する）
- 計画とタスク: [tasks/plan.md](tasks/plan.md)、[tasks/todo.md](tasks/todo.md)、[tasks/acceptance.md](tasks/acceptance.md)

## コマンド

| コマンド | 用途 |
|---|---|
| `pnpm test` | Vitest（`src/**/*.test.ts`） |
| `pnpm build` | `tsc` の型チェックとフロントのビルド |
| `cargo check --manifest-path src-tauri/Cargo.toml` | Rust 側のチェック |
| `MCP_CONFIGURE_CLAUDE_JSON=<コピーのパス> pnpm tauri dev` | コピーを相手に動作確認する |
| `scripts/dev-screenshot.sh <コピー> <出力.png> [待つ秒数]` | コピーで起動してウィンドウだけ撮影し、終了する |

パッケージ管理は pnpm。npm / yarn は使わない。

## 絶対に守ること

- **本物の `~/.claude.json` と `claude_desktop_config.json` に書き込まない。** 動作確認は必ず `MCP_CONFIGURE_CLAUDE_JSON` でコピーを指定して行う。指定中はアプリのデータフォルダーも Claude Desktop の設定も本物と別になる（`MCP_CONFIGURE_DESKTOP_CONFIG` で個別に指定もできる）
- **保存でファイル全体を書き直さない。** `JSON.parse` → `JSON.stringify` は禁止。jsonc-parser の `parseTree` で得た位置から、編集したエントリだけを差し替えるテキスト編集を作り `applyEdits` で当てる（S-2）。`modify` は同じ行の兄弟まで整形し直すので使わない
- **保存直前に読み直す。** 最新のテキストに対して差分を当て、外部の変更を消さない。自分の編集と重なったときは利用者に選ばせる（S-1、S-5）
- **書き込みは Rust の `atomic_write` を通す。** 一時ファイル → rename でパーミッションを引き継ぐ。書き込み先は `files::check_writable` で許可したパスに限る
- **`env` / `headers` の値をログ・エラーメッセージ・テスト出力に出さない**（N-4）
- フォームで扱わないキーや、元に無かった `type` キーは保存時に足したり落としたりしない（F-3、F-4）

## 構成

```
src/
  core/        純粋な TS。Tauri・React に依存しない（parse, patch, save, validate, paste, precedence, secrets など）
  io/          Tauri 依存のファイル操作（paths, fs, atomicWrite 呼び出し, backup, watch）
  state/       zustand ストア。読み込み済みの状態と未保存の下書きを分けて持つ
  ui/          React コンポーネント
  components/ui/  shadcn/ui の部品
  dev/         ブラウザで開いたときのモック
src-tauri/     atomic_write、メニュー（バックアップ・設定・終了確認）、capabilities
tests/fixtures/  匿名化した .claude.json / .mcp.json
```

- ロジックは `src/core/` に置き、メモリ上のテキストだけで Vitest からテストする。UI に直接書かない
- Rust は最小限にとどめる。TS で書けないもの（アトミック書き込み、メニュー、ウィンドウ）だけ
- OS 依存の処理（パス、ホームディレクトリ、ウィンドウの見た目）は 1 か所にまとめる。将来 Windows / Linux に広げるため
- fs プラグインの capabilities は必要なパスだけに絞る

## 書き方

- コード中のコメント・UI の文言・ドキュメントは日本語
- コミットメッセージは Conventional Commits の形式で、本文は日本語（例: `feat: 〜できるようにする`、`docs: 〜を更新する`）
- 振る舞いを変えたら、対応するテストを `src/core/*.test.ts` か `src/state/*.test.ts` に足す
- 仕様に関わる変更をしたら SPEC.md と tasks/ の該当箇所も直す
