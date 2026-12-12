import { homeDir } from "@tauri-apps/api/path";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { create } from "zustand";
import { changedServers, diffServers } from "@/core/diff";
import { fromForm, type ServerForm } from "@/core/form";
import {
  claudeJsonServers,
  locationKey,
  locationOf,
  refKey,
  sameRef,
  USER,
  type LocationKey,
  type ServerRef,
} from "@/core/location";
import type {
  ClaudeJsonModel,
  OkServer,
  ParsedServer,
  ProjectPath,
  ServerLocation,
  ServerMap,
  ServerName,
} from "@/core/model";
import { parseClaudeJson } from "@/core/parse";
import { activeServers, overriddenBy, type ActiveServers } from "@/core/precedence";
import {
  abbreviateHome,
  disabledMcpjsonServers,
  mcpJsonPath,
  sidebarProjects,
  toMcpJsonFile,
  type McpJsonFile,
  type SidebarProject,
} from "@/core/projects";
import { fileOf, sameFile, type LocationEdits, type SaveFile } from "@/core/save";
import { hasErrors, validateServer } from "@/core/validate";
import { matchesQuery, parseErrorMessage } from "@/core/view";
import { claudeJsonPath } from "@/io/paths";

/**
 * ready の text と model は最後に読み込んだ（または保存した）ときのファイルで、下書きの比べ元になる。
 * home はホームディレクトリで、パスを `~` で見せるのと、入力された `~` を展開するのに使う。
 */
export type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; path: string; home: string; text: string; model: ClaudeJsonModel };

export type Selection = { kind: "global" } | { kind: "project"; project: ProjectPath };

/** 保存の進み具合。conflict のあいだは競合のダイアログを出す（S-5）。 */
export type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "conflict"; files: FileConflict[] }
  | { status: "error"; message: string };

/** 競合したファイル。latestText は保存の直前に読み直したテキストで、`.mcp.json` が消えていれば null。 */
export type FileConflict = { file: SaveFile; latestText: string | null; servers: ServerRef[] };

type FormsByName = ReadonlyMap<ServerName, ServerForm>;

export type State = {
  load: LoadState;
  /** 手動登録したプロジェクト（F-61）。projects.json の順。 */
  registered: readonly ProjectPath[];
  /** サイドバーのプロジェクトの `.mcp.json`。読み込んだときか保存したときの状態で、下書きの比べ元になる。 */
  mcpFiles: ReadonlyMap<ProjectPath, McpJsonFile>;
  /** プロジェクトのディレクトリがあるか。undefined は確かめられなかった（警告を出さない）。 */
  dirs: ReadonlyMap<ProjectPath, boolean | undefined>;
  /**
   * 場所ごとの下書き。保存するまでファイルには書かない（F-20）。編集した場所だけが入り、
   * 入っていない場所は読み込んだときのまま。未保存かどうかは、比べ元との差分から決める。
   */
  working: ReadonlyMap<LocationKey, ServerMap>;
  /**
   * 入力チェック（F-24）に通らず、working に入れていないフォーム。キーは working での場所と名前。
   * 通った時点で working に入り、ここからは消える。空の場所は持たない。
   */
  invalidForms: ReadonlyMap<LocationKey, FormsByName>;
  selection: Selection;
  selectedServer: ServerRef | null;
  query: string;
  /** env / headers の値を伏せずに見せているサーバー（F-70）。refKey の集合。 */
  revealed: ReadonlySet<string>;
  saveState: SaveState;
  loadClaudeJson: () => Promise<void>;
  /**
   * 保存したあとや外部の変更を取り込んだあとに、ファイルの比べ元を text にする（`.mcp.json` が無ければ null）。
   * そのファイルにある場所の下書きと入力エラーは捨て、working を渡せば、その場所の下書きにする。
   */
  rebaseFile: (file: SaveFile, text: string | null, working?: ReadonlyMap<LocationKey, ServerMap>) => void;
  /** サイドバーで選ぶ。検索語を消し、そのスコープの先頭のサーバーを選ぶ。 */
  selectScope: (selection: Selection) => void;
  selectServer: (ref: ServerRef) => void;
  setQuery: (query: string) => void;
  toggleReveal: (ref: ServerRef) => void;
  /** 入力チェックに通れば working に入れ、通らなければ invalidForms に置く。 */
  editServer: (ref: ServerRef, form: ServerForm) => void;
  /** 未保存の変更をすべて捨てる（F-21）。 */
  revert: () => void;
  /** location に足す。同じ名前があればその位置で置き換え、なければ最後に足す。最初の 1 件を選ぶ。 */
  addServers: (location: LocationKey, servers: ReadonlyArray<readonly [ServerName, OkServer]>) => void;
  /** 下書きから消す。ファイルに反映されるのは保存したとき（F-22）。 */
  deleteServer: (ref: ServerRef) => void;
};

const EMPTY: ServerMap = new Map();

export const useStore = create<State>()((set) => ({
  load: { status: "loading" },
  registered: [],
  mcpFiles: new Map(),
  dirs: new Map(),
  working: new Map(),
  invalidForms: new Map(),
  selection: { kind: "global" },
  selectedServer: null,
  query: "",
  revealed: new Set(),
  saveState: { status: "idle" },

  loadClaudeJson: async () => {
    let load: LoadState;
    try {
      const [path, home] = await Promise.all([claudeJsonPath(), homeDir()]);
      const text = await readTextFile(path);
      const parsed = parseClaudeJson(text);
      load = parsed.ok
        ? { status: "ready", path, home, text, model: parsed.value }
        : { status: "error", message: parseErrorMessage(parsed.error) };
    } catch (error) {
      load = { status: "error", message: String(error) };
    }
    set((state) => {
      const next = { ...state, load, working: new Map(), invalidForms: new Map() };
      const { working, invalidForms } = next;
      return { load, working, invalidForms, selectedServer: pickSelection(visibleServers(next), state.selectedServer) };
    });
  },

  rebaseFile: (file, text, working = new Map()) =>
    set((state) => {
      let base: Pick<State, "load" | "mcpFiles">;
      if (file.kind === "mcp-json") {
        base = { load: state.load, mcpFiles: new Map(state.mcpFiles).set(file.project, toMcpJsonFile(text)) };
      } else {
        if (state.load.status !== "ready" || text === null) return {};
        const parsed = parseClaudeJson(text);
        if (!parsed.ok) return { load: { status: "error", message: parseErrorMessage(parsed.error) } };
        base = { load: { ...state.load, text, model: parsed.value }, mcpFiles: state.mcpFiles };
      }
      const elsewhere = (key: LocationKey) => !sameFile(fileOf(locationOf(key)), file);
      const next = {
        ...state,
        ...base,
        working: new Map([...state.working].filter(([key]) => elsewhere(key)).concat([...working])),
        invalidForms: new Map([...state.invalidForms].filter(([key]) => elsewhere(key))),
      };
      return {
        ...base,
        working: next.working,
        invalidForms: next.invalidForms,
        selectedServer: pickSelection(visibleServers(next), state.selectedServer),
      };
    }),

  selectScope: (selection) =>
    set((state) => {
      const next = { ...state, selection, query: "" };
      return { selection, query: "", selectedServer: pickSelection(visibleServers(next), null) };
    }),

  selectServer: (ref) => set({ selectedServer: ref }),

  /** 絞り込みで選択中のサーバーが一覧から外れたら、残ったものの先頭を選ぶ。 */
  setQuery: (query) =>
    set((state) => ({ query, selectedServer: pickSelection(visibleServers({ ...state, query }), state.selectedServer) })),

  toggleReveal: (ref) =>
    set(({ revealed }) => {
      const next = new Set(revealed);
      if (!next.delete(refKey(ref))) next.add(refKey(ref));
      return { revealed: next };
    }),

  editServer: (ref, form) =>
    set((state) => {
      const servers = serversAt(state, ref.location);
      const errors = validateServer(form.name, form.config, otherNames(servers, ref.name));
      if (hasErrors(errors)) return { invalidForms: withForm(state.invalidForms, ref, form) };
      const [name, server] = fromForm(form);
      const renamed = { location: ref.location, name };
      const next = new Map([...servers].map(([key, value]) => (key === ref.name ? [name, server] : [key, value])));
      const revealed = new Set(state.revealed);
      if (revealed.delete(refKey(ref))) revealed.add(refKey(renamed));
      return {
        working: new Map(state.working).set(ref.location, next),
        invalidForms: withForm(state.invalidForms, ref, undefined),
        selectedServer: sameRef(state.selectedServer, ref) ? renamed : state.selectedServer,
        revealed,
      };
    }),

  revert: () =>
    set((state) => {
      const next = { ...state, working: new Map(), invalidForms: new Map() };
      return {
        working: next.working,
        invalidForms: next.invalidForms,
        selectedServer: pickSelection(visibleServers(next), state.selectedServer),
        saveState: { status: "idle" },
      };
    }),

  addServers: (location, servers) =>
    set((state) => {
      if (servers.length === 0) return {};
      const next = new Map(serversAt(state, location));
      let invalidForms = state.invalidForms;
      for (const [name, server] of servers) {
        next.set(name, server);
        invalidForms = withForm(invalidForms, { location, name }, undefined);
      }
      return {
        working: new Map(state.working).set(location, next),
        invalidForms,
        selectedServer: { location, name: servers[0][0] },
        query: "",
      };
    }),

  deleteServer: (ref) =>
    set((state) => {
      const visible = visibleServers(state).map((entry) => entry.ref);
      const index = visible.findIndex((other) => sameRef(other, ref));
      const next = new Map(serversAt(state, ref.location));
      next.delete(ref.name);
      return {
        working: new Map(state.working).set(ref.location, next),
        invalidForms: withForm(state.invalidForms, ref, undefined),
        selectedServer: sameRef(state.selectedServer, ref)
          ? (visible[index + 1] ?? visible[index - 1] ?? null)
          : state.selectedServer,
      };
    }),
}));

type Files = Pick<State, "load" | "mcpFiles" | "working">;

/** 場所の今のサーバー。下書きがあればそれ、なければ読み込んだもの。読み込みが済むまでは空。 */
export function serversAt(state: Files, location: LocationKey): ServerMap {
  return state.working.get(location) ?? baseServersAt(state, location);
}

function baseServersAt({ load, mcpFiles }: Omit<Files, "working">, key: LocationKey): ServerMap {
  if (load.status !== "ready") return EMPTY;
  const location = locationOf(key);
  if (location.scope !== "project") return claudeJsonServers(load.model, location);
  const file = mcpFiles.get(location.project);
  return file?.status === "loaded" ? file.servers : EMPTY;
}

/** 一覧の 1 行。 */
export type ListedServer = { ref: ServerRef; server: ParsedServer };

/** 選んだスコープにある場所。プロジェクトは local と `.mcp.json` を 1 つの一覧に並べる（§4.2）。 */
export function scopeLocations(selection: Selection): LocationKey[] {
  if (selection.kind === "global") return [USER];
  const { project } = selection;
  return [locationKey({ scope: "local", project }), locationKey({ scope: "project", project })];
}

/** 選んだスコープのサーバー。入力が同じなら同じ配列を返す。 */
export const scopeServers = memoSelector(
  (state: State) => [state.selection, state.load, state.mcpFiles, state.working] as const,
  ([selection, load, mcpFiles, working]): ListedServer[] =>
    scopeLocations(selection).flatMap((location) =>
      [...serversAt({ load, mcpFiles, working }, location)].map(([name, server]) => ({
        ref: { location, name },
        server,
      })),
    ),
);

/** 選んだスコープのサーバーのうち、検索語に合うもの。 */
function visibleServers(state: State): ListedServer[] {
  return scopeServers(state).filter(({ ref, server }) => matchesQuery(ref.name, server, state.query));
}

/** サイドバーのプロジェクト。入力が同じなら同じ配列を返す。 */
export const projectList = memoSelector(
  (state: State) => [state.load, state.registered] as const,
  ([load, registered]): SidebarProject[] => (load.status === "ready" ? sidebarProjects(load.model, registered) : []),
);

/** プロジェクトのサーバーの数。local と `.mcp.json` の合計（§4.1）。 */
export function projectServerCount(state: State, project: ProjectPath): number {
  return scopeLocations({ kind: "project", project }).reduce((sum, key) => sum + serversAt(state, key).size, 0);
}

/** 無効のサーバーか。いまは `.mcp.json` のサーバーを disabledMcpjsonServers で無効にしたものだけ（F-41）。 */
export function isDisabled({ load }: State, ref: ServerRef): boolean {
  const location = locationOf(ref.location);
  if (load.status !== "ready" || location.scope !== "project") return false;
  return disabledMcpjsonServers(load.model, location.project).has(ref.name);
}

/**
 * 上書きの判定に使う、場所ごとの効いているサーバー。対象は ~/.claude.json のすべてのプロジェクトの local と、
 * 読み込んだ `.mcp.json`、下書きにだけあるプロジェクト。下書きの名前で判定する。
 */
export const activeServerList = memoSelector(
  (state: State) => [state.load, state.mcpFiles, state.working] as const,
  ([load, mcpFiles, working]): ActiveServers[] => {
    if (load.status !== "ready") return [];
    const drafted = [...working.keys()].map(locationOf).flatMap((at) => (at.scope === "user" ? [] : [at.project]));
    const projects = [...load.model.projects.keys(), ...mcpFiles.keys(), ...drafted];
    return activeServers(load.model, projects, (at) => serversAt({ load, mcpFiles, working }, locationKey(at)));
  },
);

/** ref のサーバーを上書きしている場所（F-30）。無効のサーバーは効いていないので、上書きされることもない。 */
export function overridersOf(state: State, ref: ServerRef): ServerLocation[] {
  if (isDisabled(state, ref)) return [];
  return overriddenBy(locationOf(ref.location), ref.name, activeServerList(state));
}

type Ready = Extract<LoadState, { status: "ready" }>;

/** 保存先のファイルのパス。 */
export function filePath(load: Ready, file: SaveFile): string {
  return file.kind === "claude-json" ? load.path : mcpJsonPath(file.project);
}

/** 保存先のファイルを、ホームを `~` にして見せる。 */
export function fileLabel(load: Ready, file: SaveFile): string {
  return abbreviateHome(filePath(load, file), load.home);
}

export function otherNames(servers: ServerMap, name: ServerName | null): Set<string> {
  const names = new Set<string>(servers.keys());
  if (name !== null) names.delete(name);
  return names;
}

export type DraftStatus = {
  /** 保存で当てる編集。編集のある場所だけ。 */
  changes: readonly LocationEdits[];
  /** 書き込む値が変わるサーバー（未保存の印を付ける）。場所ごと。 */
  changed: ReadonlyMap<LocationKey, ReadonlySet<ServerName>>;
  /** 保存していない変更（入力チェックに通っていない入力を含む）がある場所。 */
  unsavedLocations: ReadonlySet<LocationKey>;
  unsaved: boolean;
  /** 入力エラーがあり、保存できないか。 */
  blocked: boolean;
};

/** 下書きの状態。入力が同じなら同じオブジェクトを返すので、そのまま useStore のセレクターに使える。 */
export const draftStatus = memoSelector(
  (state: State) => [state.load, state.mcpFiles, state.working, state.invalidForms] as const,
  ([load, mcpFiles, working, invalidForms]): DraftStatus => {
    const changes = [...working]
      .map(([key, servers]) => ({
        location: locationOf(key),
        edits: diffServers(locationOf(key), baseServersAt({ load, mcpFiles }, key), servers),
      }))
      .filter(({ edits }) => edits.length > 0);
    const changed = new Map(changes.map(({ location, edits }) => [locationKey(location), changedServers(edits)]));
    const unsavedLocations = new Set([...changed.keys(), ...invalidForms.keys()]);
    return { changes, changed, unsavedLocations, unsaved: unsavedLocations.size > 0, blocked: invalidForms.size > 0 };
  },
);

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

function pickSelection(visible: readonly ListedServer[], preferred: ServerRef | null): ServerRef | null {
  return visible.find(({ ref }) => sameRef(ref, preferred))?.ref ?? visible[0]?.ref ?? null;
}

/** form が undefined なら消す。場所のフォームが無くなれば、場所ごと消す。 */
function withForm(
  forms: State["invalidForms"],
  { location, name }: ServerRef,
  form: ServerForm | undefined,
): State["invalidForms"] {
  const inner = new Map(forms.get(location));
  if (form === undefined && !inner.delete(name)) return forms;
  if (form !== undefined) inner.set(name, form);
  const next = new Map(forms);
  if (inner.size === 0) next.delete(location);
  else next.set(location, inner);
  return next;
}
