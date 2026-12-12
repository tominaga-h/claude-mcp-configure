import type {
  ClaudeJsonModel,
  McpJsonModel,
  ParsedServer,
  ParseResult,
  ProjectEntry,
  ProjectPath,
  ServerConfig,
  ServerMap,
  ServerName,
} from "./model";

type JsonObject = Record<string, unknown>;

type Check<T> = { is: (value: unknown) => value is T; expected: string };

const aString: Check<string> = {
  is: (value): value is string => typeof value === "string",
  expected: "a string",
};

const stringArray: Check<string[]> = {
  is: (value): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === "string"),
  expected: "an array of strings",
};

const stringRecord: Check<Record<string, string>> = {
  is: (value): value is Record<string, string> =>
    isObject(value) &&
    Object.values(value).every((item) => typeof item === "string"),
  expected: "an object with string values",
};

const STDIO_KEYS: ReadonlySet<string> = new Set(["type", "command", "args", "env"]);
const REMOTE_KEYS: ReadonlySet<string> = new Set(["type", "url", "headers"]);

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(object: JsonObject, key: string): unknown {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

function read<T>(
  object: JsonObject,
  key: string,
  check: Check<T>,
  problems: string[],
): T | undefined {
  const value = field(object, key);
  if (value === undefined || check.is(value)) return value;
  problems.push(`${key} must be ${check.expected}`);
  return undefined;
}

function readRequired<T>(
  object: JsonObject,
  key: string,
  check: Check<T>,
  problems: string[],
): T | undefined {
  if (field(object, key) !== undefined) return read(object, key, check, problems);
  problems.push(`${key} is required`);
  return undefined;
}

function invalid(raw: unknown, problems: string[]): ParsedServer {
  return { status: "invalid", raw, problems };
}

function valid(
  raw: JsonObject,
  knownKeys: ReadonlySet<string>,
  config: ServerConfig,
): ParsedServer {
  const unknownKeys = Object.entries(raw).filter(([key]) => !knownKeys.has(key));
  return { status: "ok", config, unknownKeys };
}

function parseStdio(raw: JsonObject, type: "stdio" | undefined): ParsedServer {
  const problems: string[] = [];
  const command = readRequired(raw, "command", aString, problems);
  const args = read(raw, "args", stringArray, problems);
  const env = read(raw, "env", stringRecord, problems);
  if (command === undefined || problems.length > 0) return invalid(raw, problems);
  return valid(raw, STDIO_KEYS, {
    type,
    command,
    ...(args && { args }),
    ...(env && { env }),
  });
}

function parseRemote(raw: JsonObject, type: "http" | "sse"): ParsedServer {
  const problems: string[] = [];
  const url = readRequired(raw, "url", aString, problems);
  const headers = read(raw, "headers", stringRecord, problems);
  if (url === undefined || problems.length > 0) return invalid(raw, problems);
  return valid(raw, REMOTE_KEYS, { type, url, ...(headers && { headers }) });
}

/** サーバー 1 件の設定を読む。形が正しくなければ invalid と、その理由を返す。 */
export function parseServer(raw: unknown): ParsedServer {
  if (!isObject(raw)) return invalid(raw, ["entry must be an object"]);
  const type = field(raw, "type");
  if (type === undefined || type === "stdio") return parseStdio(raw, type);
  if (type === "http" || type === "sse") return parseRemote(raw, type);
  return invalid(raw, [`type must be "stdio", "http" or "sse"`]);
}

function invalidField(path: string, message: string): ParseResult<never> {
  return { ok: false, error: { kind: "invalid-field", path, message } };
}

function readServers(object: JsonObject, path: string): ParseResult<ServerMap> {
  const value = field(object, "mcpServers");
  if (value === undefined) return { ok: true, value: new Map() };
  if (!isObject(value)) return invalidField(path, "must be an object");
  const servers = new Map(
    Object.entries(value).map(([name, raw]) => [name as ServerName, parseServer(raw)]),
  );
  return { ok: true, value: servers };
}

function readDisabled(project: JsonObject, path: string): ParseResult<ServerName[]> {
  const value = field(project, "disabledMcpjsonServers");
  if (value === undefined) return { ok: true, value: [] };
  if (!Array.isArray(value)) return invalidField(path, "must be an array");
  return { ok: true, value: value.filter((name): name is ServerName => typeof name === "string") };
}

function readProjects(root: JsonObject): ParseResult<ClaudeJsonModel["projects"]> {
  const value = field(root, "projects");
  if (value === undefined) return { ok: true, value: new Map() };
  if (!isObject(value)) return invalidField("projects", "must be an object");
  const projects = new Map<ProjectPath, ProjectEntry>();
  for (const [path, project] of Object.entries(value)) {
    if (!isObject(project)) continue;
    if (!Object.hasOwn(project, "mcpServers") && !Object.hasOwn(project, "disabledMcpjsonServers")) {
      continue;
    }
    const at = `projects[${JSON.stringify(path)}]`;
    const servers = readServers(project, `${at}.mcpServers`);
    if (!servers.ok) return servers;
    const disabled = readDisabled(project, `${at}.disabledMcpjsonServers`);
    if (!disabled.ok) return disabled;
    projects.set(path as ProjectPath, {
      servers: servers.value,
      disabledMcpjsonServers: disabled.value,
    });
  }
  return { ok: true, value: projects };
}

function parseRoot(text: string): ParseResult<JsonObject> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: { kind: "invalid-json", message } };
  }
  if (!isObject(value)) return { ok: false, error: { kind: "not-an-object" } };
  return { ok: true, value };
}

export function parseClaudeJson(text: string): ParseResult<ClaudeJsonModel> {
  const root = parseRoot(text);
  if (!root.ok) return root;
  const user = readServers(root.value, "mcpServers");
  if (!user.ok) return user;
  const projects = readProjects(root.value);
  if (!projects.ok) return projects;
  return { ok: true, value: { user: user.value, projects: projects.value } };
}

export function parseMcpJson(text: string): ParseResult<McpJsonModel> {
  const root = parseRoot(text);
  if (!root.ok) return root;
  const servers = readServers(root.value, "mcpServers");
  if (!servers.ok) return servers;
  return { ok: true, value: { servers: servers.value } };
}
