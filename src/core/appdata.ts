import type { ProjectPath } from "./model";

/**
 * `appDataDir()/projects.json` のテキストから、手動登録したパスを読む（F-61）。
 * ファイルが無い（null）、JSON として読めない、形が違うときは、読めた分だけを返す。
 * 空の文字列と文字列でないものは捨て、重複は最初の 1 つだけ残す。
 */
export function parseRegisteredProjects(text: string | null): ProjectPath[] {
  if (text === null) return [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const list = isObject(value) ? value.projects : undefined;
  if (!Array.isArray(list)) return [];
  const paths = list.filter((path): path is ProjectPath => typeof path === "string" && path !== "");
  return [...new Set(paths)];
}

export function serializeRegisteredProjects(paths: readonly ProjectPath[]): string {
  return `${JSON.stringify({ projects: paths }, null, 2)}\n`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
