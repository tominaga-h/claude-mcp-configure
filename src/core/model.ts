/** `projects` のキー。ファイルに書かれたとおりの文字列で、正規化しない。 */
export type ProjectPath = string & { readonly __brand: "ProjectPath" };
export type ServerName = string & { readonly __brand: "ServerName" };

/**
 * user と local は `~/.claude.json`、project は `<project>/.mcp.json`、desktop は Claude Desktop の
 * `claude_desktop_config.json` に書かれる。
 */
export type ServerLocation =
  | { scope: "user" }
  | { scope: "local"; project: ProjectPath }
  | { scope: "project"; project: ProjectPath }
  | { scope: "desktop" };

/** `~/.claude.json` に書かれる場所。 */
export type ClaudeJsonLocation = Extract<ServerLocation, { scope: "user" | "local" }>;

/** 無効にすると、エントリをアプリの退避先に移す場所（F-40）。`.mcp.json` だけは名前のリストで無効にする。 */
export type StashableLocation = Exclude<ServerLocation, { scope: "project" }>;

export type StdioConfig = {
  /** undefined はファイルに `type` キーが無かったことを表す（F-3）。 */
  type: "stdio" | undefined;
  command: string;
  args?: string[];
  env?: Record<string, string>;
};

export type RemoteConfig = {
  type: "http" | "sse";
  url: string;
  headers?: Record<string, string>;
};

export type ServerConfig = StdioConfig | RemoteConfig;

export type ParsedServer =
  | {
      status: "ok";
      config: ServerConfig;
      /** フォームで扱わないキー。ファイル上の順に並ぶ（F-4）。 */
      unknownKeys: ReadonlyArray<readonly [string, unknown]>;
    }
  | { status: "invalid"; raw: unknown; problems: string[] };

export type OkServer = Extract<ParsedServer, { status: "ok" }>;

export type ServerMap = ReadonlyMap<ServerName, ParsedServer>;

export type ProjectEntry = {
  servers: ServerMap;
  disabledMcpjsonServers: ServerName[];
};

export type ClaudeJsonModel = {
  user: ServerMap;
  projects: ReadonlyMap<ProjectPath, ProjectEntry>;
};

export type McpJsonModel = { servers: ServerMap };

export type ParseError =
  | { kind: "invalid-json"; message: string }
  | { kind: "not-an-object" }
  | { kind: "invalid-field"; path: string; message: string };

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ParseError };
