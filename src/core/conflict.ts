import { findNodeAtLocation, parseTree, type Node } from "jsonc-parser";
import type { JsonPath } from "./location";

/**
 * 読み込み時（base）と保存直前（latest）で値が変わったパスを、渡した順に返す（S-5）。
 * 無いことも値として比べ、オブジェクトはキーの順まで比べる。空白や数値の書き方は見ない。
 */
export function findConflicts(
  baseText: string,
  latestText: string,
  paths: readonly JsonPath[],
): JsonPath[] {
  const base = parseTree(baseText);
  const latest = parseTree(latestText);
  return paths.filter((path) => !sameValue(nodeAt(base, path), nodeAt(latest, path)));
}

function nodeAt(root: Node | undefined, path: JsonPath): Node | undefined {
  return root && findNodeAtLocation(root, [...path]);
}

/** JSON.parse や getNodeValue は数字だけのキーを先頭に並べ替えるので、構文木のまま比べる。 */
function sameValue(a: Node | undefined, b: Node | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (a.type !== b.type || a.value !== b.value) return false;
  const left = a.children ?? [];
  const right = b.children ?? [];
  return left.length === right.length && left.every((child, i) => sameValue(child, right[i]));
}
