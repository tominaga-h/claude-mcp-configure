import type { OkServer, ServerConfig, ServerName } from "./model";
import type { ServerKind } from "./view";

export type KeyValueRow = { readonly key: string; readonly value: string };

/**
 * フォームで編集中の設定。env / headers は、入力途中の空のキーや重複したキーも持てるよう行の並びにする。
 * 無いもの（undefined）と空（[]）を分けて持ち、触っていない項目はファイルと同じ形で書き戻す。
 */
export type FormConfig = StdioFormConfig | RemoteFormConfig;

export type StdioFormConfig = {
  type: "stdio" | undefined;
  command: string;
  args?: readonly string[];
  env?: readonly KeyValueRow[];
};

export type RemoteFormConfig = { type: "http" | "sse"; url: string; headers?: readonly KeyValueRow[] };

export function isRemoteForm(config: FormConfig): config is RemoteFormConfig {
  return config.type === "http" || config.type === "sse";
}

export type ServerForm = {
  name: string;
  config: FormConfig;
  unknownKeys: OkServer["unknownKeys"];
};

export function toForm(name: ServerName, { config, unknownKeys }: OkServer): ServerForm {
  return { name, config: toFormConfig(config), unknownKeys };
}

export function toFormConfig(config: ServerConfig): FormConfig {
  switch (config.type) {
    case "http":
    case "sse":
      return { type: config.type, url: config.url, headers: toRows(config.headers) };
    case "stdio":
    case undefined:
      return { type: config.type, command: config.command, args: config.args, env: toRows(config.env) };
  }
}

/** 入力チェックを通ったフォームを、working に入れる形にする。同じキーの行は後ろが勝つ。 */
export function fromForm({ name, config, unknownKeys }: ServerForm): [ServerName, OkServer] {
  return [name as ServerName, { status: "ok", config: fromFormConfig(config), unknownKeys }];
}

export function fromFormConfig(config: FormConfig): ServerConfig {
  switch (config.type) {
    case "http":
    case "sse": {
      const headers = toRecord(config.headers);
      return { type: config.type, url: config.url, ...(headers && { headers }) };
    }
    case "stdio":
    case undefined: {
      const args = config.args && [...config.args];
      const env = toRecord(config.env);
      return { type: config.type, command: config.command, ...(args && { args }), ...(env && { env }) };
    }
  }
}

/**
 * 種類を変える。stdio と http / sse をまたぐときは、新しい種類の必須項目を空から始める。
 * http と sse のあいだでは url と headers を引き継ぐ。
 */
export function changeKind(config: FormConfig, kind: ServerKind): FormConfig {
  if (kind === "stdio") {
    return isRemoteForm(config) ? { type: "stdio", command: "" } : config;
  }
  return isRemoteForm(config) ? { ...config, type: kind } : { type: kind, url: "" };
}

function toRows(record: Record<string, string> | undefined): KeyValueRow[] | undefined {
  return record && Object.entries(record).map(([key, value]) => ({ key, value }));
}

function toRecord(rows: readonly KeyValueRow[] | undefined): Record<string, string> | undefined {
  return rows && Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}
