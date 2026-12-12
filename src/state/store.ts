import { homeDir } from "@tauri-apps/api/path";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { create } from "zustand";
import { changedServers, diffServers } from "@/core/diff";
import { fromForm, type ServerForm } from "@/core/form";
import type { ClaudeJsonModel, OkServer, ProjectPath, ServerMap, ServerName } from "@/core/model";
import { parseClaudeJson } from "@/core/parse";
import type { JsonEdit } from "@/core/patch";
import { sidebarProjects, type McpJsonFile, type SidebarProject } from "@/core/projects";
import { hasErrors, validateServer } from "@/core/validate";
import { filterServers, parseErrorMessage } from "@/core/view";
import { claudeJsonPath } from "@/io/paths";

/**
 * ready の text と model は最後に読み込んだ（または保存した）ときのファイルで、下書きの比べ元になる。
 * home はホームディレクトリで、パスを `~` で見せるのと、入力された `~` を展開するのに使う。
 */
export type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; path: string; home: string; text: string; model: ClaudeJsonModel };

/** ~/.claude.json のパスとホーム。 */
export type ClaudeJsonLocation = { path: string; home: string };

export type Selection = { kind: "global" } | { kind: "project"; project: ProjectPath };

/** 保存の進み具合。conflict のあいだは競合のダイアログを出す（S-5）。 */
export type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "conflict"; names: ServerName[]; latestText: string }
  | { status: "error"; message: string };

export type State = {
  load: LoadState;
  /** 手動登録したプロジェクト（F-61）。projects.json の順。 */
  registered: readonly ProjectPath[];
  /** サイドバーのプロジェクトの `.mcp.json`。まだ読んでいないプロジェクトは入っていない。 */
  mcpFiles: ReadonlyMap<ProjectPath, McpJsonFile>;
  /** プロジェクトのディレクトリがあるか。undefined は確かめられなかった（警告を出さない）。 */
  dirs: ReadonlyMap<ProjectPath, boolean | undefined>;
  /** グローバルのサーバーの下書き。保存するまでファイルには書かない（F-20）。 */
  working: ServerMap;
  /**
   * 入力チェック（F-24）に通らず、working に入れていないフォーム。キーは working での名前。
   * 通った時点で working に入り、ここからは消える。
   */
  invalidForms: ReadonlyMap<ServerName, ServerForm>;
  selection: Selection;
  selectedServer: ServerName | null;
  query: string;
  /** env / headers の値を伏せずに見せているサーバー（F-70）。 */
  revealed: ReadonlySet<ServerName>;
  saveState: SaveState;
  loadClaudeJson: () => Promise<void>;
  /**
   * 読み込んだ（または保存した）テキストを比べ元にし、下書きをそこから作り直す。
   * working を渡せば、下書きはそれにする。
   */
  setLoaded: (file: ClaudeJsonLocation, text: string, working?: ServerMap) => void;
  /** サイドバーで選ぶ。検索語を消し、そのスコープの先頭のサーバーを選ぶ。 */
  selectScope: (selection: Selection) => void;
  selectServer: (name: ServerName) => void;
  setQuery: (query: string) => void;
  toggleReveal: (name: ServerName) => void;
  /** 入力チェックに通れば working に入れ、通らなければ invalidForms に置く。 */
  editServer: (name: ServerName, form: ServerForm) => void;
  /** 未保存の変更をすべて捨てる（F-21）。 */
  revert: () => void;
  /** 同じ名前があればその位置で置き換え、なければ最後に足す。最初の 1 件を選ぶ。 */
  addServers: (servers: ReadonlyArray<readonly [ServerName, OkServer]>) => void;
  /** 下書きから消す。ファイルに反映されるのは保存したとき（F-22）。 */
  deleteServer: (name: ServerName) => void;
};

const EMPTY: ServerMap = new Map();

export const useStore = create<State>()((set, get) => ({
  load: { status: "loading" },
  registered: [],
  mcpFiles: new Map(),
  dirs: new Map(),
  working: EMPTY,
  invalidForms: new Map(),
  selection: { kind: "global" },
  selectedServer: null,
  query: "",
  revealed: new Set(),
  saveState: { status: "idle" },

  loadClaudeJson: async () => {
    let file: ClaudeJsonLocation;
    let text: string;
    try {
      const [path, home] = await Promise.all([claudeJsonPath(), homeDir()]);
      file = { path, home };
      text = await readTextFile(path);
    } catch (error) {
      set({ load: { status: "error", message: String(error) } });
      return;
    }
    get().setLoaded(file, text);
  },

  setLoaded: ({ path, home }, text, working) =>
    set((state) => {
      const parsed = parseClaudeJson(text);
      if (!parsed.ok) return { load: { status: "error", message: parseErrorMessage(parsed.error) } };
      const model = parsed.value;
      const next = working ?? model.user;
      return {
        load: { status: "ready", path, home, text, model },
        working: next,
        invalidForms: new Map(),
        selectedServer: pickSelection(next, state.query, state.selectedServer),
      };
    }),

  selectScope: (selection) =>
    set((state) => ({
      selection,
      query: "",
      selectedServer: pickSelection(selectedServers({ ...state, selection }), "", null),
    })),

  selectServer: (name) => set({ selectedServer: name }),

  /** 絞り込みで選択中のサーバーが一覧から外れたら、残ったものの先頭を選ぶ。 */
  setQuery: (query) =>
    set((state) => ({
      query,
      selectedServer: pickSelection(selectedServers(state), query, state.selectedServer),
    })),

  toggleReveal: (name) =>
    set(({ revealed }) => {
      const next = new Set(revealed);
      if (!next.delete(name)) next.add(name);
      return { revealed: next };
    }),

  editServer: (name, form) =>
    set((state) => {
      const errors = validateServer(form.name, form.config, otherNames(state.working, name));
      if (hasErrors(errors)) return { invalidForms: new Map(state.invalidForms).set(name, form) };
      const [newName, server] = fromForm(form);
      const working = new Map(
        [...state.working].map(([key, value]) => (key === name ? [newName, server] : [key, value])),
      );
      return {
        working,
        invalidForms: without(state.invalidForms, name),
        selectedServer: state.selectedServer === name ? newName : state.selectedServer,
        revealed: new Set([...state.revealed].map((key) => (key === name ? newName : key))),
      };
    }),

  revert: () =>
    set((state) => {
      if (state.load.status !== "ready") return {};
      const working = state.load.model.user;
      return {
        working,
        invalidForms: new Map(),
        selectedServer: pickSelection(working, state.query, state.selectedServer),
        saveState: { status: "idle" },
      };
    }),

  addServers: (servers) =>
    set((state) => {
      if (servers.length === 0) return {};
      const working = new Map(state.working);
      let invalidForms = state.invalidForms;
      for (const [name, server] of servers) {
        working.set(name, server);
        invalidForms = without(invalidForms, name);
      }
      return { working, invalidForms, selectedServer: servers[0][0], query: "" };
    }),

  deleteServer: (name) =>
    set((state) => {
      const visible = filterServers(state.working, state.query).map(([key]) => key);
      const index = visible.indexOf(name);
      const working = new Map(state.working);
      working.delete(name);
      return {
        working,
        invalidForms: without(state.invalidForms, name),
        selectedServer:
          state.selectedServer === name ? (visible[index + 1] ?? visible[index - 1] ?? null) : state.selectedServer,
      };
    }),
}));

/** 選択中のスコープのサーバー。グローバルは下書き。読み込みが済むまでは空。 */
export function selectedServers({ load, selection, working }: State): ServerMap {
  if (load.status !== "ready") return EMPTY;
  if (selection.kind === "global") return working;
  return load.model.projects.get(selection.project)?.servers ?? EMPTY;
}

/** サイドバーのプロジェクト。入力が同じなら同じ配列を返す。 */
export const projectList = memoSelector(
  (state: State) => [state.load, state.registered] as const,
  ([load, registered]): SidebarProject[] => (load.status === "ready" ? sidebarProjects(load.model, registered) : []),
);

/** プロジェクトのサーバーの数。local と `.mcp.json` の合計（§4.1）。 */
export function projectServerCount({ load, mcpFiles }: State, project: ProjectPath): number {
  const local = load.status === "ready" ? (load.model.projects.get(project)?.servers.size ?? 0) : 0;
  const mcp = mcpFiles.get(project);
  return local + (mcp?.status === "loaded" ? mcp.servers.size : 0);
}

export function otherNames(servers: ServerMap, name: ServerName | null): Set<string> {
  const names = new Set<string>(servers.keys());
  if (name !== null) names.delete(name);
  return names;
}

export type DraftStatus = {
  /** 保存で ~/.claude.json に当てる編集。 */
  edits: readonly JsonEdit[];
  /** 書き込む値が変わるサーバー（未保存の印を付ける）。 */
  changed: ReadonlySet<ServerName>;
  /** 保存していない変更（入力チェックに通っていない入力を含む）があるか。 */
  unsaved: boolean;
  /** 入力エラーがあり、保存できないか。 */
  blocked: boolean;
};

type DraftInputs = readonly [ServerMap, ServerMap, State["invalidForms"]];

let lastDraft: { inputs: DraftInputs; status: DraftStatus } | undefined;

/** 下書きの状態。入力が同じなら同じオブジェクトを返すので、そのまま useStore のセレクターに使える。 */
export function draftStatus({ load, working, invalidForms }: State): DraftStatus {
  const inputs: DraftInputs = [load.status === "ready" ? load.model.user : EMPTY, working, invalidForms];
  if (lastDraft?.inputs.every((input, i) => input === inputs[i])) return lastDraft.status;
  const edits = diffServers({ scope: "user" }, inputs[0], working);
  const blocked = invalidForms.size > 0;
  const status = { edits, changed: changedServers(edits), unsaved: edits.length > 0 || blocked, blocked };
  lastDraft = { inputs, status };
  return status;
}

/**
 * 入力が前回と同じ（===）なら前回の結果を返すセレクター。zustand のセレクターは
 * 毎回新しい配列やオブジェクトを返すと描画が止まらなくなるので、計算した値はこれで包む。
 */
function memoSelector<Inputs extends readonly unknown[], Result>(
  inputsOf: (state: State) => Inputs,
  compute: (inputs: NoInfer<Inputs>) => Result,
): (state: State) => Result {
  let last: { inputs: Inputs; result: Result } | undefined;
  return (state) => {
    const inputs = inputsOf(state);
    if (last?.inputs.every((input, i) => input === inputs[i])) return last.result;
    last = { inputs, result: compute(inputs) };
    return last.result;
  };
}

function pickSelection(servers: ServerMap, query: string, preferred: ServerName | null): ServerName | null {
  const visible = filterServers(servers, query).map(([name]) => name);
  return preferred !== null && visible.includes(preferred) ? preferred : (visible[0] ?? null);
}

function without<V>(map: ReadonlyMap<ServerName, V>, name: ServerName): ReadonlyMap<ServerName, V> {
  if (!map.has(name)) return map;
  const next = new Map(map);
  next.delete(name);
  return next;
}
