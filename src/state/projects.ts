import type { ProjectPath } from "@/core/model";
import { directoryExists, readMcpJson, readRegisteredProjects, writeRegisteredProjects } from "@/io/fs";
import { projectList, useStore } from "./store";

/** 登録したプロジェクトを読み、サイドバーの各プロジェクトの `.mcp.json` とディレクトリの有無を読む（F-2）。 */
export async function loadProjects(): Promise<void> {
  useStore.setState({ registered: await readRegisteredProjects() });
  await Promise.all(projectList(useStore.getState()).map(({ path }) => loadProjectFiles(path)));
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
