# タスク一覧: MCP Configure（仮称）

計画: [plan.md](plan.md) ／ 仕様: [../SPEC.md](../SPEC.md)

共通の確認コマンド:
- テスト: `pnpm test`（Vitest）
- 型チェック・フロントのビルド: `pnpm build`
- Rust: `cargo check --manifest-path src-tauri/Cargo.toml`
- 動作確認: `MCP_CONFIGURE_CLAUDE_JSON=<コピーのパス> pnpm tauri dev`

---

## Phase 1: 土台と保存ロジック

### Task 1: Tauri v2 + React + Tailwind + shadcn/ui の雛形

**内容:** pnpm で Tauri v2（React + TypeScript + Vite）の雛形を作る。Tailwind CSS、shadcn/ui、Vitest、zustand、jsonc-parser、`@tauri-apps/plugin-fs` を入れる。fs プラグインの capabilities を `$HOME/.claude.json` とホーム配下の `.mcp.json` の読み書きに絞る。画面はモックアップの 3 カラムの枠だけ（中身は空）。

**受け入れ基準:**
- [x] `pnpm tauri dev` でウィンドウが開き、サイドバー・一覧・詳細の 3 カラムの枠が出る
- [x] フロントから `~/.claude.json` のサイズを読み取って表示できる（capabilities の確認）
- [x] `src/core/` に置いたダミーのテストが `pnpm test` で通る

**確認:**
- [x] `pnpm build` と `cargo check` が通る
- [x] 手動: ウィンドウが開き、ファイルサイズが表示される

**依存:** なし
**触るファイル:** `package.json`、`vite.config.ts`、`tailwind` 設定、`src/App.tsx`、`src-tauri/tauri.conf.json`、`src-tauri/capabilities/default.json`
**規模:** M

---

### Task 2: `~/.claude.json` を読み込んでモデルにする（core/parse）

**内容:** `.claude.json` / `.mcp.json` のテキストを受け取り、サーバーのモデル（スコープ、プロジェクトパス、名前、種類、command/args/env、url/headers、不明なキー）に変換する純粋関数を作る。`type` が無いものは stdio として扱うが、「元は `type` が無かった」ことを覚えておく（F-3）。不明なキーは値ごと保持する（F-4）。`disabledMcpjsonServers` も読む。匿名化したフィクスチャを `tests/fixtures/` に用意する（`aws-mcp` のような不明キー入り、`type` 無し、http、101 件の projects を模したもの）。

**受け入れ基準:**
- [x] user / local / `.mcp.json` のサーバーがスコープ付きで取り出せる
- [x] `type` 無しのエントリが stdio になり、元に `type` が無かったことがわかる
- [x] 不明なキーが値ごと保持され、一覧として取り出せる

**確認:**
- [x] `pnpm test` が通る

**依存:** Task 1
**触るファイル:** `src/core/model.ts`、`src/core/parse.ts`、`src/core/parse.test.ts`、`tests/fixtures/*`
**規模:** S

---

### Task 3: MCP 部分だけを差し替える保存ロジック（core/patch）

**内容:** 「最新のファイルテキスト」と「保存したいサブツリー（トップの `mcpServers`、`projects[パス].mcpServers`、`projects[パス].disabledMcpjsonServers`）」を受け取り、jsonc-parser の `modify` + `applyEdits` で新しいテキストを返す純粋関数を作る。サブツリーが空になったら、キーを空オブジェクトとして残す（キー自体は消さない）。`projects[パス]` が無ければ作る（F-64）。あわせて、読み込み時と保存直前のテキストを比べ、自分が編集したサブツリーが外部でも変わっていないかを判定する関数を作る（S-5）。

**受け入れ基準:**
- [x] 差し替え後のテキストを JSON として読むと、差し替え対象以外のキーの値とキー順が元と一致する。差し替え対象の外側のバイト列も元と一致する
- [x] `projects[パス]` が無いときは `{"mcpServers": {…}}` だけのエントリが追加される
- [x] 外部で同じサブツリーが変わったときだけ「競合あり」と判定される

**確認:**
- [x] `pnpm test` が通る（438KB 相当のフィクスチャでも確かめる）

**注意:** `JSON.parse` は数字だけのキー（例: サーバー名 `"1"`）をオブジェクトの先頭に並べ替える。差し替え位置やキー順は jsonc-parser の `parseTree` から取ること（Task 2 で判明）。

**依存:** Task 2
**触るファイル:** `src/core/patch.ts`、`src/core/patch.test.ts`、`src/core/conflict.ts`、`src/core/conflict.test.ts`
**規模:** M

---

### Task 4: 安全な書き込み（atomic_write、バックアップ、パスの差し替え）

**内容:** Rust 側に `atomic_write(path, contents)` コマンドを作る（同じディレクトリの一時ファイルに書いて rename し、元のパーミッションを引き継ぐ）。TS 側に、保存前に `appDataDir()/backups/<ファイル名>.<日時>` にコピーして直近 20 世代を残す処理と、読み書き先のパスを決める処理（`MCP_CONFIGURE_CLAUDE_JSON` があればそれを使う）を作る。

**受け入れ基準:**
- [x] `0600` のファイルに書き込んだあとも `0600` のまま
- [x] 保存のたびにバックアップが増え、21 個目で最も古いものが消える
- [x] 環境変数で読み書き先を差し替えられる

**確認:**
- [x] `cargo check` と `pnpm test`（バックアップの世代管理は純粋関数にしてテストする）が通る
- [x] 手動: コピーしたファイルに書き込み、`ls -l` でパーミッションを確かめる（2026-12-13 ネイティブで保存し、コピー・disabled.json・バックアップがすべて 600 のままと確認）

**依存:** Task 1（Task 2・3 とは並行できる）
**触るファイル:** `src-tauri/src/lib.rs`、`src/io/atomicWrite.ts`、`src/io/backup.ts`、`src/io/paths.ts`、`src/io/backup.test.ts`
**規模:** M

---

### Checkpoint 1: 土台
- [x] `pnpm test` / `pnpm build` / `cargo check` がすべて通る
- [x] 差し替え対象外のバイトが一致するテストが通っている
- [x] `pnpm tauri dev` で空の 3 カラム画面が開く

---

## Phase 2: グローバルの縦一本

### Task 5: グローバルの一覧と詳細を表示する（読むだけ）

**内容:** zustand ストアを作り、起動時にファイルを読み込む。サイドバーに「グローバル」（件数バッジ付き）を出し、起動時に選択する。中央にサーバー一覧（名前、種類バッジ、要約、状態の丸）と検索欄を、右に詳細（フォームを読み取り専用で表示）と、保存先ファイル名つきの JSON プレビュー（行番号付き）を表示する。`env` / `headers` の値は伏せ字にし、目のアイコンで切り替える（F-70）。不明なキーがあれば警告を出す（F-4）。

**受け入れ基準:**
- [x] 起動直後にグローバルが選択され、トップの `mcpServers` が全件出る（SPEC §9 の 1 つ目）
- [x] 検索欄で名前・command・URL の部分一致で絞り込める
- [x] `env` の値が一覧・詳細・プレビューのすべてで伏せ字になっている

**確認:**
- [x] `pnpm build` が通る
- [x] 手動: フィクスチャのコピーを読み込んで表示を確かめる

**依存:** Task 2
**触るファイル:** `src/state/store.ts`、`src/ui/Sidebar.tsx`、`src/ui/ServerList.tsx`、`src/ui/ServerDetail.tsx`、`src/ui/JsonPreview.tsx`
**規模:** M

---

### Task 6: フォーム編集・下書き・入力チェック

**内容:** 詳細画面のフォームを編集できるようにする。種類の切り替え（stdio ⇔ http/sse）、`args` のリスト編集、`env` / `headers` のキーと値の追加・削除を作る。編集は下書きとしてストアに持ち、未保存の印を一覧とサイドバーに出す（F-20）。入力チェック（F-24）を core に純粋関数として作り、エラーはフィールドの横に出す。プレビューは下書きに追従する。

**受け入れ基準:**
- [x] 編集するとプレビューがすぐ変わり、一覧に未保存の印が付く
- [x] SPEC F-24 の各チェックに引っかかると、該当フィールドにエラーが出る
- [x] 編集していない項目（`type` 無しなど）は下書きでも元の形のまま

**確認:**
- [x] `pnpm test`（core/validate のテスト）と `pnpm build` が通る

**注意:** 検索で一覧から外れたサーバーが、詳細には選択されたまま表示される（Task 5 の確認で判明）。絞り込みの結果に選択中のサーバーが無いときは、詳細を空にするか先頭を選ぶ。

**依存:** Task 5
**触るファイル:** `src/core/validate.ts`、`src/core/validate.test.ts`、`src/state/store.ts`、`src/ui/ServerDetail.tsx`、`src/ui/KeyValueEditor.tsx`
**規模:** M

---

### Task 7: 保存・元に戻す・終了時の確認・外部変更との競合

**内容:** 「保存」でバックアップ → 最新テキストを読み直す → 競合を判定 → 差分を適用 → atomic_write の順に実行する。競合があれば「外部の変更を取り込む／自分の変更で上書きする／キャンセル」のダイアログを出す（S-5）。「元に戻す」で下書きを捨てる（F-21）。未保存のまま終了しようとしたら確認する（F-23）。入力エラーがあれば保存ボタンを押せないようにする。

**受け入れ基準:**
- [x] グローバルのサーバーを編集して保存すると、MCP 以外のキー・値・キー順が保存前と一致する（SPEC §9）
- [x] 保存の直前に外部で `numStartups` などを書き換えても、保存後にその変更が残っている（SPEC §9）
- [ ] 未保存のまま Cmd+Q を押すと確認ダイアログが出る（ブラウザのモックでは確認済み。ネイティブでの確認は朝に行う）

**確認:**
- [x] `pnpm test` が通る
- [x] 手動: コピーに対して保存し、`jq -S` で MCP 以外の差分が無いことを確かめる

**依存:** Task 3、Task 4、Task 6
**触るファイル:** `src/state/save.ts`、`src/ui/Toolbar.tsx`、`src/ui/ConflictDialog.tsx`、`src-tauri/src/lib.rs`（終了時のイベント）
**規模:** M

---

### Task 8: 新規追加（フォームと JSON 貼り付け）と削除

**内容:** 「＋ 追加」シートを作る。フォーム入力と JSON 貼り付けのタブを用意し、貼り付けは SPEC F-11 の 3 形式を受け付ける（解釈は core の純粋関数）。複数件の取り込みと、名前の重複時の扱いも作る。削除は確認ダイアログのあと下書きから消す（F-22）。グローバル選択中は保存先がグローバルに固定される。

**受け入れ基準:**
- [x] `{"mcpServers": {…}}` 形式の JSON を貼り付けて複数のサーバーを追加できる（SPEC §9）
- [x] 設定本体だけを貼り付けたときは名前の入力を求める
- [x] 削除して保存すると、ファイルからそのエントリだけが消える

**確認:**
- [x] `pnpm test`（core/paste のテスト）と `pnpm build` が通る

**依存:** Task 7
**触るファイル:** `src/core/paste.ts`、`src/core/paste.test.ts`、`src/ui/AddServerSheet.tsx`、`src/state/store.ts`
**規模:** M

---

### Checkpoint 2: グローバルが実用になる
- [x] すべてのテストとビルドが通る
- [x] `~/.claude.json` のコピーに対して、追加・編集・削除・保存が一通りでき、MCP 以外の差分が無い（2026-12-13 ネイティブで保存し、バックアップとの diff が対象のサーバーの行だけと確認）
- [x] **作者のレビュー。** 問題なければ本物の `~/.claude.json` で使い始める（2026-12-13 作者が確認し、main へのマージを指示）

---

## Phase 3: プロジェクト

### Task 9: サイドバーのプロジェクト一覧と手動登録

**内容:** `projects[パス].mcpServers` が 1 件以上あるパスを自動で並べる。手動登録したパスを `appDataDir()/projects.json` に保存して並べる（F-61）。サイドバーの「＋」でパスを入力して登録（`~` を展開。存在しないパスは警告を出すが登録はできる）、右クリックで登録を解除する。パスは `~` に省略して表示し、辞書順に並べる。存在しないディレクトリには警告アイコンを付け、件数バッジも付ける。

**受け入れ基準:**
- [x] `mcpServers` を持つパスと手動登録したパスだけが出て、`.mcp.json` しかないパスは出ない（SPEC §9）
- [x] 登録と解除がアプリを再起動しても保たれ、`~/.claude.json` は変わらない
- [x] 存在しないパスに警告アイコンが付く

**確認:**
- [x] `pnpm test`（core/appdata のテスト）と `pnpm build` が通る

**注意:** 実ファイルでは、同じディレクトリが NFD と NFC の 2 種類のパス文字列で `projects` に別々に登録されていることがある（例: 日本語を含むパス）。キーは書き換えずに別エントリとして扱い、表示上は同じパスに見えるので区別できる印（例: 「別表記あり」）を出す。どちらに書き込むかは、MCP 設定を持つほうを優先する（Task 2 で判明）。

**依存:** Checkpoint 2
**触るファイル:** `src/core/appdata.ts`、`src/core/appdata.test.ts`、`src/ui/Sidebar.tsx`、`src/ui/RegisterProjectDialog.tsx`
**規模:** M

---

### Task 10: プロジェクトの local と `.mcp.json` を表示・編集する

**内容:** プロジェクト選択時に `<パス>/.mcp.json` も読み、local と `.mcp.json` のサーバーを 1 つの一覧に並べて、バッジで区別する。どちらも編集・削除・保存ができるようにする。`.mcp.json` の保存は Task 3・4 と同じく差分適用とアトミック書き込みで行い、`mcpServers` 以外のキーを保持する（S-10）。

**受け入れ基準:**
- [x] local と `.mcp.json` のサーバーが同じ一覧にバッジ付きで出る
- [x] `.mcp.json` のサーバーを編集して保存すると、`.mcp.json` だけが変わり、`~/.claude.json` は変わらない
- [x] local のサーバーを保存すると、そのパスの `mcpServers` だけが変わる

**確認:**
- [x] `pnpm test` と `pnpm build` が通る
- [x] 手動: テスト用のディレクトリに `.mcp.json` を置いて確かめる

**注意:** `applyJsonEdits` は、パスの途中の親がオブジェクトでないとき（例: `projects[p]` が文字列）に例外を投げる。parse はそうしたプロジェクトを読み飛ばすので、手動登録したパスで起こりうる。保存時にエラーとして表示すること（Task 3 で判明）。

**依存:** Task 9
**触るファイル:** `src/state/store.ts`、`src/state/save.ts`、`src/ui/ServerList.tsx`、`src/io/fs.ts`
**規模:** M

---

### Task 11: プロジェクトへの新規追加（保存先の選択、`.mcp.json` の作成、トークンの警告）

**内容:** プロジェクト選択中の追加シートに、保存先（`.mcp.json` / local、初期値は local）の選択を加える（F-10）。`.mcp.json` が無ければ保存時に `{"mcpServers": {…}}` と末尾の改行で作る（F-12、S-11）。`.mcp.json` のサーバーで、`env` / `headers` に `${VAR}` でない値があれば警告を出す（F-71。判定は core の純粋関数）。

**受け入れ基準:**
- [x] 保存先に `.mcp.json` と local を選べ、`.mcp.json` が無ければ作られる（SPEC §9）
- [x] `.mcp.json` に `${VAR}` でないトークンを書こうとすると警告が出る（SPEC §9）
- [x] 警告が出ていても保存はできる

**確認:**
- [x] `pnpm test`（core/secrets のテスト）と `pnpm build` が通る

**注意:** 新規の `.mcp.json` は `"{}\n"` を元に `applyJsonEdits` で `["mcpServers", 名前]` を足せば、2 スペース整形と末尾の改行が付いた形になる（Task 3 で確認）。

**依存:** Task 10
**触るファイル:** `src/core/secrets.ts`、`src/core/secrets.test.ts`、`src/ui/AddServerSheet.tsx`、`src/state/save.ts`
**規模:** S

---

### Task 12: 上書き関係の表示

**内容:** 優先順位（local ＞ project ＞ user）から、各サーバーが上書きされているかを求める純粋関数を作る。対象は、サイドバーに出ているプロジェクトと、`~/.claude.json` の全 `projects` の local。詳細画面に通知（グローバルのサーバーでは、上書きしているプロジェクトをすべて列挙）を、一覧の行に小さな印を出す（F-30、F-31）。

**受け入れ基準:**
- [x] 同名サーバーが local と user にあると、user 側の詳細に上書きの通知が出る（SPEC §9）
- [x] 一覧の行に上書きの印が出る
- [x] 無効化したサーバーは上書きの判定に含めない

**確認:**
- [x] `pnpm test`（core/precedence のテスト）と `pnpm build` が通る

**依存:** Task 10
**触るファイル:** `src/core/precedence.ts`、`src/core/precedence.test.ts`、`src/ui/ServerDetail.tsx`、`src/ui/ServerList.tsx`
**規模:** S

---

### Checkpoint 3: 3 スコープすべて編集できる
- [x] すべてのテストとビルドが通る
- [x] SPEC §9 のうちプロジェクト関連（サイドバー、保存先の選択、上書きの通知、トークンの警告）を満たす（`tasks/acceptance.md`）
- [x] 作者のレビュー

---

## Phase 4: 有効/無効・コピー/移動・外部変更

### Task 13: 有効/無効の切り替え

**内容:** user / local のサーバーを無効にすると、保存時に `~/.claude.json` から取り除き、`appDataDir()/disabled.json` に退避する。有効に戻すと元の場所に書き戻す（F-40）。`.mcp.json` のサーバーは `projects[パス].disabledMcpjsonServers` に名前を足し引きする（F-41）。有効に戻す先に同名があれば、上書き・名前を変える・キャンセルを選ばせる（F-42）。無効のサーバーも一覧に灰色で出し、編集内容は退避先に保存する（F-43）。

**受け入れ基準:**
- [x] user / local のサーバーを無効にすると `~/.claude.json` から消えて `disabled.json` に入り、有効に戻すと同じ内容で戻る（SPEC §9）
- [x] `.mcp.json` のサーバーを無効にすると `disabledMcpjsonServers` に名前が入り、`.mcp.json` は変わらない（SPEC §9）
- [x] 戻す先に同名があるとき、選択肢が出る

**確認:**
- [x] `pnpm test` と `pnpm build` が通る

**依存:** Checkpoint 3
**触るファイル:** `src/core/appdata.ts`、`src/state/store.ts`、`src/state/save.ts`、`src/ui/ServerDetail.tsx`、`src/ui/NameConflictDialog.tsx`
**規模:** M

---

### Task 14: 右クリックのコピー・移動・複製

**内容:** 一覧の行に shadcn/ui の ContextMenu を付け、「…にコピー」「…に移動」「複製」「削除」を出す。行き先は、グローバルと、サイドバーに出ている各プロジェクトの local / `.mcp.json`。同名があれば、上書き・名前を変える・キャンセルを選ばせる（F-51。Task 13 のダイアログを使い回す）。

**受け入れ基準:**
- [x] グローバルのサーバーをプロジェクトの local にコピーでき、同名があれば選択肢が出る（SPEC §9）
- [x] 移動すると、移動元から消えて移動先に入る（どちらも保存時に反映）
- [x] 複製すると「<名前>-copy」のような重複しない名前で追加される

**確認:**
- [x] `pnpm build` が通る
- [x] 手動: コピー・移動・複製を一通り行い、保存後のファイルを確かめる

**依存:** Task 13
**触るファイル:** `src/ui/ServerList.tsx`、`src/ui/ServerContextMenu.tsx`、`src/state/store.ts`
**規模:** S

---

### Task 15: 外部変更の監視と自動再読み込み

**内容:** fs プラグインの `watch` で `~/.claude.json` と、表示中のプロジェクトの `.mcp.json` を監視する。未保存の編集がなければ自動で読み直し、あれば「ファイルが外部で変更されました」と通知する（F-5）。自分の保存による変更は通知しない。Claude Code が頻繁に書くので、短時間にまとめて来るイベントはまとめて 1 回にする。

**受け入れ基準:**
- [x] 編集していない状態で外部からファイルを変えると、画面が自動で更新される
- [x] 編集中に外部から変えると通知が出て、下書きは消えない
- [x] 自分の保存では通知が出ない

**確認:**
- [x] `pnpm build` が通る
- [x] 手動: 別のターミナルからコピーを書き換えて確かめる（2026-12-13 ネイティブでコピーにサーバーを足し、自動で読み直されるのを確認）

**依存:** Task 10（Task 13・14 と並行できる）
**触るファイル:** `src/io/watch.ts`、`src/state/store.ts`、`src/ui/ExternalChangeBanner.tsx`
**規模:** S

---

## Phase 5: 仕上げ

### Task 16: 見た目の仕上げ（半透明サイドバー、macOS 風の調整、ダークモード、アイコン）

**内容:** `window-vibrancy` でサイドバーを半透明にする。shadcn/ui の色・角丸・余白・フォント（システムフォント）をモックアップに寄せる。ライト／ダークを OS に追従させる。[design/app-icon.webp](../design/app-icon.webp) からアイコン一式を生成する（`pnpm tauri icon`）。メニューに「バックアップフォルダを Finder で開く」を加える（S-21）。

**受け入れ基準:**
- [x] 見た目がモックアップ（[design/mockup-main.webp](../design/mockup-main.webp)）と並べて大きく違わない
- [x] OS をダークモードにすると追従する（ブラウザで確認。ネイティブの半透明サイドバーと信号機の位置は朝に確認）
- [x] Dock とアプリ一覧に MCP のアイコンが出る（.app 内の icon.icns が新しいアイコンと一致。表示は朝に確認）

**確認:**
- [x] `pnpm tauri build` で .app ができる
- [x] 手動: モックアップと並べて見比べる（2026-12-13 feat/visual-parity でモックアップの形に揃え、作者が確認。選択行は macOS の青）

**注意:** サイドバーで「別表記あり」バッジが付いた行はパスが `~/dev…` まで切り詰められ、2 行の区別がつかない（Task 12 の確認で判明）。バッジがあるときもパスの末尾が読めるようにする。右クリックの「コピー先…」「移動先…」でも同じ表記の行が 2 つ並ぶので、別表記の項目には印を付けて区別する（Task 14 の確認で判明）。

**依存:** Checkpoint 3（Phase 4 と並行できる）
**触るファイル:** `src-tauri/src/lib.rs`、`src-tauri/icons/*`、`src/index.css`、`tailwind` 設定、`src/ui/*`
**規模:** M

---

### Checkpoint 4: 完成
- [x] SPEC §9 の受け入れ基準をすべて満たす（`tasks/acceptance.md`）
- [ ] `pnpm tauri build` でできた .app で、起動からグローバル一覧の表示まで 1 秒以内（N-1）（2026-12-13 測定: 0.80〜1.16 秒で境目。未達として残す。`tasks/acceptance.md`）
- [x] 作者の最終レビュー（2026-12-13）
