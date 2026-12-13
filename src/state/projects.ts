import type { ProjectPath } from "@/core/model";
import {
  directoryExists,
  readDesktopConfig,
  readMcpJson,
  readRegisteredProjects,
  readStash,
  writeRegisteredProjects,
} from "@/io/fs";
import { readHiddenProjects, writeHiddenProjects } from "@/io/settings";
import { save } from "./save";
import { draftStatus, projectList, useStore } from "./store";

/**
 * 登録したプロジェクトと退避先（disabled.json）と Claude Desktop の設定を読み、サイドバーの各プロジェクトの
 * `.mcp.json` とディレクトリの有無を読む（F-2）。
 */
export async function loadProjects(): Promise<void> {
  const { load } = useStore.getState();
  const [registered, stash, desktop] = await Promise.all([
    readRegisteredProjects(),
    readStash(),
    load.status === "ready" ? readDesktopConfig(load.desktopPath) : undefined,
  ]);
  useStore.setState({ registered, stash, desktop, hidden: load.status === "ready" ? readHiddenProjects(load.path) : [] });
  await loadNewProjects();
}

/** サイドバーに出ているのに、まだ `.mcp.json` を読んでいないプロジェクトを読む。 */
export async function loadNewProjects(): Promise<void> {
  const { mcpFiles } = useStore.getState();
  const fresh = projectList(useStore.getState()).filter(({ path }) => !mcpFiles.has(path));
  await Promise.all(fresh.map(({ path }) => loadProjectFiles(path)));
}

async function loadProjectFiles(project: ProjectPath): Promise<void> {
  const [mcp, exists] = await Promise.all([readMcpJson(project), directoryExists(project)]);
  useStore.setState((state) => ({
    mcpFiles: new Map(state.mcpFiles).set(project, mcp),
    dirs: new Map(state.dirs).set(project, exists),
  }));
}

/** 登録して選ぶ。登録の一覧はアプリ側に書き、~/.claude.json には書かない（F-61）。 */
export async function registerProject(path: ProjectPath): Promise<void> {
  const registered = [...useStore.getState().registered, path];
  await writeRegisteredProjects(registered);
  useStore.setState({ registered });
  setHidden(path, false);
  useStore.getState().selectScope({ kind: "project", project: path });
  await loadProjectFiles(path);
}

/** 登録を解除する（F-63）。ファイルには何もしない。サイドバーから消えたプロジェクトを選んでいたら、グローバルに戻す。 */
export async function unregisterProject(path: ProjectPath): Promise<void> {
  const registered = useStore.getState().registered.filter((other) => other !== path);
  await writeRegisteredProjects(registered);
  useStore.setState({ registered });
  leaveIfGone(path);
}

/**
 * フォルダーが無くなったプロジェクトをサイドバーから消す。fromClaudeJson なら、local のサーバー（無効にしたものを含む）を
 * ~/.claude.json と退避先から消して、すぐ保存する（保存前にバックアップを取る）。そうでなければ hideProject と同じ。
 * ほかの未保存の変更まで一緒に保存しないよう、未保存の変更があるときは呼ばない（メニューで止める）。
 * 保存できなければ（外部の変更とぶつかったなど）下書きが残り、いつもの保存と同じ画面で続けられる。
 */
export async function removeMissingProject(path: ProjectPath, { fromClaudeJson }: { fromClaudeJson: boolean }): Promise<void> {
  if (draftStatus(useStore.getState()).unsaved) throw new Error("未保存の変更があります");
  if (!fromClaudeJson) return hideProject(path);
  useStore.getState().deleteLocalServers(path);
  if (!(await save())) return;
  if (useStore.getState().registered.includes(path)) await unregisterProject(path);
  else leaveIfGone(path);
}

/**
 * サイドバーから消す。ファイルは変えない。登録したものは登録を外し、~/.claude.json に MCP 設定があって
 * 自動で出ているものは隠す（同じパスを登録し直すと、また出る）。
 */
export async function hideProject(path: ProjectPath): Promise<void> {
  setHidden(path, true);
  if (useStore.getState().registered.includes(path)) await unregisterProject(path);
  else leaveIfGone(path);
}

function setHidden(path: ProjectPath, hide: boolean): void {
  const { load, hidden } = useStore.getState();
  if (load.status !== "ready" || hidden.includes(path) === hide) return;
  const next = hide ? [...hidden, path] : hidden.filter((other) => other !== path);
  writeHiddenProjects(load.path, next);
  useStore.setState({ hidden: next });
}

/** サイドバーから消えたプロジェクトを選んでいたら、グローバルに戻す。 */
function leaveIfGone(path: ProjectPath): void {
  const state = useStore.getState();
  const listed = projectList(state).some((project) => project.path === path);
  if (!listed && state.selection.kind === "project" && state.selection.project === path) {
    state.selectScope({ kind: "global" });
  }
}
