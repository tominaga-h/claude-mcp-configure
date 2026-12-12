# 実装計画: MCP Configure（仮称）

元になる仕様: [../SPEC.md](../SPEC.md)
タスク一覧: [todo.md](todo.md)

## 概要

Tauri v2 + React + TypeScript で、`~/.claude.json` と各プロジェクトの `.mcp.json` の MCP 設定を一覧・編集するアプリを作る。MVP は macOS 専用。

一番危ないのは「保存で `~/.claude.json` の MCP 以外を壊す」ことなので、保存ロジックを最初に作ってテストで固め、そのあとグローバル → プロジェクト → 有効/無効・コピー/移動 → 仕上げの順に、縦に切って積み上げる。

## 設計上の判断

- **ロジックと UI を分ける。** `src/core/` は Tauri にも React にも依存しない純粋な TS とする（読み込み・差し替え・検証・優先順位の計算・貼り付けの解釈）。ファイル操作は `src/io/` にまとめ、インターフェース越しに呼ぶ。core はメモリ上のテキストだけで Vitest からテストできる
- **保存はテキストの差分適用で行う。** jsonc-parser の `parseTree` で得た位置から、編集したサーバー 1 件（`["mcpServers", 名前]` など）や `disabledMcpjsonServers` だけを差し替える編集を作り、保存直前に読み直した最新テキストへ `applyEdits` する。ファイル全体を `JSON.stringify` で書き直すことはしない。`modify` は同じ行の兄弟まで整形し直すので使わない（Task 3 で測定）
- **アトミック書き込みだけは Rust の小さなコマンドにする。** fs プラグインでは「一時ファイルに書いて rename し、元のパーミッション（`0600`）を引き継ぐ」処理を確実に書けないため、`atomic_write(path, contents)` を Rust 側に 1 つだけ用意する（20〜30 行程度）。SPEC の「Rust は雛形のみ」からの唯一の例外
- **編集中の状態は zustand で持つ。** 「最後に読み込んだ状態」と「未保存の下書き」を分けて持ち、差分から保存対象のサブツリーと未保存の印を求める
- **開発中は本物の `~/.claude.json` に書かない。** 環境変数 `MCP_CONFIGURE_CLAUDE_JSON` で読み書き先を差し替えられるようにし、Checkpoint 2 までは `~/.claude.json` のコピーで動かす

## ディレクトリ構成（予定）

```
src/
  core/      純粋な TS（model, parse, patch, validate, paste, precedence, secrets, appdata）
  io/        Tauri 依存（paths, fs, atomicWrite 呼び出し, backup, watch）
  state/     zustand ストア（読み込み済みの状態・下書き・保存）
  ui/        React コンポーネント（Sidebar, ServerList, ServerDetail, dialogs）
  components/ui/  shadcn/ui の部品
src-tauri/   Tauri（atomic_write コマンド、window-vibrancy、capabilities）
tests/fixtures/  匿名化した .claude.json / .mcp.json のサンプル
```

## タスク一覧

### Phase 1: 土台と保存ロジック
- [x] Task 1: Tauri v2 + React + Tailwind + shadcn/ui の雛形
- [x] Task 2: `~/.claude.json` を読み込んでモデルにする（core/parse）
- [x] Task 3: MCP 部分だけを差し替える保存ロジック（core/patch）
- [x] Task 4: 安全な書き込み（atomic_write、バックアップ、パスの差し替え）

### Checkpoint 1: 土台
- [ ] `pnpm test` が通る。特に「MCP 以外が 1 バイトも変わらない」テストが通る
- [ ] `pnpm tauri dev` で空の 3 カラム画面が開く

### Phase 2: グローバルの縦一本
- [ ] Task 5: グローバルの一覧と詳細を表示する（読むだけ）
- [ ] Task 6: フォーム編集・下書き・入力チェック
- [ ] Task 7: 保存・元に戻す・終了時の確認・外部変更との競合
- [ ] Task 8: 新規追加（フォームと JSON 貼り付け）と削除

### Checkpoint 2: グローバルが実用になる
- [ ] `~/.claude.json` のコピーに対して、追加・編集・削除・保存ができ、MCP 以外が変わらない
- [ ] ここで作者がレビューし、問題なければ本物の `~/.claude.json` で使い始める

### Phase 3: プロジェクト
- [ ] Task 9: サイドバーのプロジェクト一覧と手動登録
- [ ] Task 10: プロジェクトの local と `.mcp.json` を表示・編集する
- [ ] Task 11: プロジェクトへの新規追加（保存先の選択、`.mcp.json` の作成、トークンの警告）
- [ ] Task 12: 上書き関係の表示

### Checkpoint 3: 3 スコープすべて編集できる
- [ ] SPEC §9 のうち、プロジェクト関連の受け入れ基準を満たす

### Phase 4: 有効/無効・コピー/移動・外部変更
- [ ] Task 13: 有効/無効の切り替え
- [ ] Task 14: 右クリックのコピー・移動・複製
- [ ] Task 15: 外部変更の監視と自動再読み込み

### Phase 5: 仕上げ
- [ ] Task 16: 見た目の仕上げ（半透明サイドバー、macOS 風の調整、ダークモード、アイコン）

### Checkpoint 4: 完成
- [ ] SPEC §9 の受け入れ基準をすべて満たす
- [ ] `pnpm tauri build` で .app ができ、起動からグローバル一覧の表示まで 1 秒以内

## 並列化できるところ

- Task 2 と Task 4 は互いに依存しない
- Phase 4 の Task 13 / 14 / 15 は、Task 10 のあとなら別々に進められる（ただし `state/` を共有するので、同時に書く場合は担当ファイルを分ける）

## リスクと対策

| リスク | 影響 | 対策 |
|---|---|---|
| 保存で `~/.claude.json` の MCP 以外を壊す | 高 | jsonc-parser によるテキスト差分のみで保存し、「差し替え対象外のバイトが一致する」ことをテストで固定する（Task 3）。保存のたびにバックアップを取る（Task 4）。Checkpoint 2 まではコピーで動かす |
| Claude Code の書き込みと保存がぶつかり、どちらかの変更が消える | 高 | 保存直前に読み直して差分を当てる。自分が編集したサブツリーが外部でも変わっていたら確認する（Task 7） |
| rename でパーミッションが `0644` に変わる | 中 | Rust の atomic_write で元のパーミッションを引き継ぐ（Task 4） |
| fs プラグインの許可範囲が広すぎる／狭すぎる | 中 | capabilities を `$HOME/.claude.json` とホーム配下の `.mcp.json` に絞り、Task 1 で読み書きできることを確かめる |
| shadcn/ui の見た目が Web っぽくなる | 低 | Task 16 で色・角丸・フォント・余白を macOS に寄せる。機能を優先し、見た目は最後に詰める |
| 同じディレクトリが NFD / NFC の別キーで `projects` に重複している（実ファイルで確認済み） | 中 | キーは正規化せず別エントリとして扱い、サイドバーで「別表記あり」を示す（Task 9）。上書き関係の判定では両方を同じパスとして扱う（Task 12） |
| 1 万行を超える JSON の読み込みが遅い | 低 | 実ファイル（約 430KB）の parse は 8.1 ms（Task 2 で計測）。Checkpoint 4 で起動全体を測る |

## 未決事項

- アプリ名（Task 1 の時点では仮称 `mcp-configure` / 識別子 `dev.local.mcp-configure` で進め、あとで変える）
