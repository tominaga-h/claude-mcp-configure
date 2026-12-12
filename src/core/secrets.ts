import type { ServerConfig } from "./model";
import { isRemote } from "./view";

/** `${VAR}` と `${VAR:-default}`。Claude Code は `.mcp.json` を読むときに、これを環境変数の値に置き換える。 */
const REFERENCE = /\$\{[A-Za-z_][A-Za-z0-9_]*(?::-[^}]*)?\}/;

/** 値がそのまま書かれている env / headers のキー。 */
export type LiteralSecret = { field: "env" | "headers"; key: string };

/**
 * env / headers のうち、値に環境変数の参照が無いもの（F-71）。`.mcp.json` はリポジトリにコミットされるので、
 * こうした値には警告を出す。`Bearer ${TOKEN}` のように参照を含む値は、Claude Code の説明どおりの書き方なので
 * 警告しない。空の値は漏れるものが無いので数えない。
 */
export function literalSecrets(config: ServerConfig): LiteralSecret[] {
  const [field, record] = isRemote(config) ? (["headers", config.headers] as const) : (["env", config.env] as const);
  return Object.entries(record ?? {})
    .filter(([, value]) => value.trim() !== "" && !REFERENCE.test(value))
    .map(([key]) => ({ field, key }));
}
