import { applyEdits, findNodeAtLocation, parseTree, type Edit, type Node } from "jsonc-parser";
import type { JsonPath } from "./location";

/**
 * value が undefined なら、そのキーを消す。無いキーを足すときは、after のキーのすぐ後ろに入れる
 * （null なら先頭）。after を書かないか、after のキーが無ければ末尾に入れる。
 */
export type JsonEdit = { path: JsonPath; value: unknown | undefined; after?: string | null };

const INDENT = "  ";

/**
 * 編集を順に、その時点のテキストに当てる（S-1, S-2）。書き換えるのは編集したキーの値と、
 * その前後の区切りだけで、兄弟のエントリを含むほかのバイトはそのまま残す。
 *
 * jsonc-parser の modify は、足したり消したりした位置の行全体を整形し直すので、
 * 同じ行にある兄弟まで書き換えてしまう。そのため差分は parseTree の位置から自分で作る。
 */
export function applyJsonEdits(text: string, edits: readonly JsonEdit[]): string {
  return edits.reduce(applyJsonEdit, text);
}

function applyJsonEdit(text: string, { path, value, after }: JsonEdit): string {
  const root = parseTree(text);
  if (root?.type !== "object") throw new Error("the top level must be a JSON object");
  const edit = value === undefined ? removal(root, path) : setting(text, root, path, value, after);
  return edit ? applyEdits(text, [edit]) : text;
}

/** 親のオブジェクトが無ければ、あるところまで遡り、`{"キー": …}` で包んで末尾に足す（F-64）。 */
function setting(text: string, root: Node, path: JsonPath, value: unknown, after?: string | null): Edit {
  const parentPath = path.slice(0, -1);
  const key = path[path.length - 1];
  const parent = findNodeAtLocation(root, [...parentPath]);
  if (parent === undefined) {
    return setting(text, root, parentPath, Object.fromEntries([[key, value]]));
  }
  if (parent.type !== "object") throw new Error(`${JSON.stringify(parentPath)} is not an object`);
  const existing = findNodeAtLocation(parent, [key]);
  if (existing) {
    const content = stringify(value, lineIndent(text, existing.offset));
    return { offset: existing.offset, length: existing.length, content };
  }
  return insertion(text, parent, key, value, after);
}

/**
 * after の兄弟のあと（無ければ最後の兄弟のあと）に足す。after が null なら最初の兄弟の前に足す。
 * 兄弟が無ければ `{}` を開いて足す。removal の逆で、消したエントリを同じ位置に戻すと元のバイトに戻る。
 */
function insertion(text: string, object: Node, key: string, value: unknown, after?: string | null): Edit {
  const siblings = object.children ?? [];
  const outer = lineIndent(text, object.offset);
  if (siblings.length === 0) {
    const property = `${JSON.stringify(key)}: ${stringify(value, outer + INDENT)}`;
    return { offset: object.offset, length: object.length, content: `{\n${outer + INDENT}${property}\n${outer}}` };
  }
  if (after === null) {
    const first = siblings[0];
    const indent = lineIndent(text, first.offset);
    return { offset: first.offset, length: 0, content: `${JSON.stringify(key)}: ${stringify(value, indent)},\n${indent}` };
  }
  const previous = siblings.find((property) => after !== undefined && property.children?.[0].value === after) ?? siblings.at(-1)!;
  const indent = lineIndent(text, previous.offset);
  const property = `${JSON.stringify(key)}: ${stringify(value, indent)}`;
  return { offset: previous.offset + previous.length, length: 0, content: `,\n${indent}${property}` };
}

/** エントリと、その前後の区切りだけを取り除く。最後の 1 件なら `{}` にする。無ければ何もしない。 */
function removal(root: Node, path: JsonPath): Edit | undefined {
  const property = findNodeAtLocation(root, [...path])?.parent;
  const object = property?.parent;
  if (!property || !object?.children) return undefined;
  const siblings = object.children;
  const index = siblings.indexOf(property);
  if (siblings.length === 1) return cut(object.offset + 1, object.offset + object.length - 1);
  if (index === 0) return cut(property.offset, siblings[1].offset);
  const previous = siblings[index - 1];
  return cut(previous.offset + previous.length, property.offset + property.length);
}

function cut(start: number, end: number): Edit {
  return { offset: start, length: end - start, content: "" };
}

/** Claude Code と同じ 2 スペースで整形し、2 行目以降を indent の深さに揃える（S-3）。 */
function stringify(value: unknown, indent: string): string {
  return JSON.stringify(value, null, INDENT).replaceAll("\n", `\n${indent}`);
}

/** offset を含む行の、先頭の空白。 */
function lineIndent(text: string, offset: number): string {
  const line = text.slice(text.lastIndexOf("\n", offset - 1) + 1, offset);
  return line.slice(0, line.length - line.trimStart().length);
}
