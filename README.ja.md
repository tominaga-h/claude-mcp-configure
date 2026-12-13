# MCP Configure

[English](README.md) | 日本語

Claude Code と Claude Desktop の MCP サーバー設定を、スコープごとに一覧・編集できるデスクトップアプリです。

`~/.claude.json` には MCP 設定のほかにキャッシュや統計、プロジェクトごとの履歴が大量に入っていて、`mcpServers` を探して手で書き換えるのは面倒で事故も起きやすくなります。MCP Configure は MCP 設定以外を隠し、MCP サーバーだけを 1 つのウィンドウに表示します。

![メイン画面のモックアップ](design/mockup-main.webp)

## できること

- スコープごとに MCP サーバーを一覧表示する
  - グローバル（user）: `~/.claude.json` のトップレベル `mcpServers`
  - プロジェクト（local・個人）: `~/.claude.json` の `projects["<パス>"].mcpServers`
  - プロジェクト（共有）: `<プロジェクト>/.mcp.json`
  - デスクトップ: `~/Library/Application Support/Claude/claude_desktop_config.json`
- サーバーを追加・編集・複製・削除する。フォームのほか、JSON の貼り付け（`{"name": {...}}`、`{"mcpServers": {...}}`、設定本体だけ）でも追加できる
- 設定を消さずに有効/無効を切り替える
- 右クリックメニューからサーバーを別のスコープにコピー・移動する
- 同名のサーバーが優先度の高いスコープ（local ＞ project ＞ user）にあると、上書きされていることを表示する
- `env` と `headers` の値を伏せ字で表示し、`.mcp.json` に秘密情報をそのまま書こうとすると警告する
- `.mcp.json` しかないプロジェクトもパスを入力して登録できる

## ファイルを壊さないための仕組み

- 保存の直前にファイルを読み直し、MCP の部分のうち編集したサーバーのエントリだけを差し替えます。`~/.claude.json` のそれ以外のキー・値・キー順・空白は 1 バイトも変わりません。
- Claude Code がアプリの外でファイルを書き換えても、その変更は消しません。外で変更されたら自動で読み直します。編集中のサーバーと同じ部分が変わっていたら、どちらを残すかを選べます。
- ファイルはアトミックに置き換えます。一時ファイルに書いてから rename し、元のパーミッション（`0600`）を引き継ぎます。
- 保存のたびに、書き込む前のファイルをバックアップとしてアプリの `backups/` フォルダーにコピーします。ファイルごとに直近 20 世代を残します。

無効にした user / local のサーバーと登録したプロジェクトは、アプリのデータフォルダー（macOS では `~/Library/Application Support/dev.local.mcp-configure/`）に保存します。

## 動作環境

- macOS（Apple Silicon と Intel）。Windows と Linux にはまだ対応していません
- [Node.js](https://nodejs.org/) と [pnpm](https://pnpm.io/)
- [Rust](https://www.rust-lang.org/tools/install) と [Tauri v2 の前提条件](https://v2.tauri.app/start/prerequisites/)

## ダウンロード

[Releases](https://github.com/tominaga-h/claude-mcp-configure/releases) に、Apple Silicon の Mac 向け（`aarch64`）と Intel の Mac 向け（`x64`）の 2 つの DMG を置いています。コード署名と公証をしていないので、初めて開くときに macOS に止められます。`/Applications` にコピーしたあと、次のコマンドで隔離の印を外してください。

```bash
xattr -dr com.apple.quarantine /Applications/mcp-configure.app
```

## 使い方

```bash
pnpm install
```

```bash
pnpm tauri dev
```

アプリをビルドするときは次を実行します。

```bash
pnpm tauri build
```

コード署名と公証はしていません。

### `~/.claude.json` のコピーで動かす

開発中は本物の設定に書き込まないよう、コピーを指定してください。

```bash
cp ~/.claude.json /tmp/claude.json
```

```bash
MCP_CONFIGURE_CLAUDE_JSON=/tmp/claude.json pnpm tauri dev
```

この環境変数を指定している間は、アプリのデータフォルダーも本物とは別になります。Claude Desktop の設定はコピーと同じフォルダーにあるものを読みますが、`MCP_CONFIGURE_DESKTOP_CONFIG` で別のファイルを指定することもできます。

## 開発

| コマンド | 内容 |
|---|---|
| `pnpm test` | 単体テスト（Vitest） |
| `pnpm build` | 型チェックとフロントエンドのビルド |
| `cargo check --manifest-path src-tauri/Cargo.toml` | Rust 側のチェック |

技術スタック: Tauri v2、React、TypeScript、Tailwind CSS、shadcn/ui、zustand、jsonc-parser

詳しい仕様は [SPEC.md](SPEC.md) にあります。

## ライセンス

[MIT](LICENSE)
