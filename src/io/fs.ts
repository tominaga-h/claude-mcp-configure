import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { parseRegisteredProjects, serializeRegisteredProjects } from "@/core/appdata";
import type { ProjectPath } from "@/core/model";
import { mcpJsonPath, toMcpJsonFile, type McpJsonFile } from "@/core/projects";

/** ファイルのテキスト。ファイルが無ければ null。読み取りの許可が無い場所なら例外を投げる。 */
export async function readOptionalTextFile(path: string): Promise<string | null> {
  return (await exists(path)) ? readTextFile(path) : null;
}

/**
 * プロジェクトの `.mcp.json` を読む（F-2）。capabilities はホームの下の `.mcp.json` しか許していないので、
 * ホームの外や `.` で始まるフォルダーの中は unreadable になる。そのプロジェクトでも local は扱える。
 */
export async function readMcpJson(project: ProjectPath): Promise<McpJsonFile> {
  try {
    return toMcpJsonFile(await readOptionalTextFile(mcpJsonPath(project)));
  } catch (error) {
    return { status: "unreadable", message: readErrorMessage(error) };
  }
}

/** ディレクトリがあるか。確かめる許可が無い場所なら undefined（無いと決めつけて警告を出さないため）。 */
export async function directoryExists(path: string): Promise<boolean | undefined> {
  try {
    return await exists(path);
  } catch {
    return undefined;
  }
}

/** 手動登録したプロジェクト（F-61）。読めなければ空にする。 */
export async function readRegisteredProjects(): Promise<ProjectPath[]> {
  try {
    return parseRegisteredProjects(await readOptionalTextFile(await registeredProjectsPath()));
  } catch (error) {
    console.error("projects.json を読み込めませんでした", error);
    return [];
  }
}

export async function writeRegisteredProjects(paths: readonly ProjectPath[]): Promise<void> {
  await mkdir(await appDataDir(), { recursive: true });
  await writeTextFile(await registeredProjectsPath(), serializeRegisteredProjects(paths));
}

async function registeredProjectsPath(): Promise<string> {
  return join(await appDataDir(), "projects.json");
}

function readErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("forbidden path")
    ? "アプリに読み取りが許可されていない場所です（ホームの外か、. で始まるフォルダーの中）"
    : message;
}
