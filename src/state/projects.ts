import type { ProjectPath } from "@/core/model";
import { directoryExists, readMcpJson, readRegisteredProjects, readStash, writeRegisteredProjects } from "@/io/fs";
import { projectList, useStore } from "./store";

/**
 * 登録したプロジェクトと退避先（disabled.json）を読み、サイドバーの各プロジェクトの `.mcp.json` と
 * ディレクトリの有無を読む（F-2）。
 */
export async function loadProjects(): Promise<void> {
  const [registered, stash] = await Promise.all([readRegisteredProjects(), readStash()]);
  useStore.setState({ registered, stash });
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
  useStore.getState().selectScope({ kind: "project", project: path });
  await loadProjectFiles(path);
}

/** 登録を解除する（F-63）。ファイルには何もしない。サイドバーから消えたプロジェクトを選んでいたら、グローバルに戻す。 */
export async function unregisterProject(path: ProjectPath): Promise<void> {
  const registered = useStore.getState().registered.filter((other) => other !== path);
  await writeRegisteredProjects(registered);
  useStore.setState({ registered });
  const state = useStore.getState();
  const listed = projectList(state).some((project) => project.path === path);
  if (!listed && state.selection.kind === "project" && state.selection.project === path) {
    state.selectScope({ kind: "global" });
  }
}
