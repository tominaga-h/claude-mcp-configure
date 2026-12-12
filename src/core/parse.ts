import type {
  McpJsonModel,
  ParsedServer,
  ParseResult,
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

function parseServer(raw: unknown): ParsedServer {
  if (!isObject(raw)) return invalid(raw, ["entry must be an object"]);
  const type = field(raw, "type");
  if (type === undefined || type === "stdio") return parseStdio(raw, type);
  if (type === "http" || type === "sse") return parseRemote(raw, type);
  return invalid(raw, [`type must be "stdio", "http" or "sse"`]);
}

function readServers(object: JsonObject, path: string): ParseResult<ServerMap> {
  const value = field(object, "mcpServers");
  if (value === undefined) return { ok: true, value: new Map() };
  if (!isObject(value)) {
    return {
      ok: false,
      error: { kind: "invalid-field", path, message: "must be an object" },
    };
  }
  const servers = new Map(
    Object.entries(value).map(([name, raw]) => [name as ServerName, parseServer(raw)]),
  );
  return { ok: true, value: servers };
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

export function parseMcpJson(text: string): ParseResult<McpJsonModel> {
  const root = parseRoot(text);
  if (!root.ok) return root;
  const servers = readServers(root.value, "mcpServers");
  if (!servers.ok) return servers;
  return { ok: true, value: { servers: servers.value } };
}
