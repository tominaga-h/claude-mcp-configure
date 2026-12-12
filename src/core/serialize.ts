import type { ServerConfig } from "./model";

type Entry = readonly [string, unknown];

/**
 * ファイルに書くときのエントリの値。キーは種類ごとに決まった順に並べ、無いものは書かない。
 * `__proto__` のようなキーも残るように、オブジェクトは Object.fromEntries で作る。
 */
export function serverToJson(
  config: ServerConfig,
  unknownKeys: ReadonlyArray<Entry>,
): Record<string, unknown> {
  const known = knownEntries(config).filter(([, value]) => value !== undefined);
  return Object.fromEntries([...known, ...unknownKeys]);
}

function knownEntries(config: ServerConfig): Entry[] {
  switch (config.type) {
    case "http":
    case "sse":
      return [
        ["type", config.type],
        ["url", config.url],
        ["headers", config.headers],
      ];
    case "stdio":
    case undefined:
      return [
        ["type", config.type],
        ["command", config.command],
        ["args", config.args],
        ["env", config.env],
      ];
  }
}
