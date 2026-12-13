import { homeDir } from "@tauri-apps/api/path";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { create } from "zustand";
import { toStashFile, type StashFile } from "@/core/appdata";
import { changedServers, diffServers } from "@/core/diff";
import { fromForm, type ServerForm } from "@/core/form";
import {
  claudeJsonServers,
  isStashKey,
  liveKey,
  locationKey,
  locationOf,
  refKey,
  sameRef,
  stashKey,
  DESKTOP,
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
import {
  DESKTOP_CONFIG_LABEL,
  fileOf,
  fileOfKey,
  sameFile,
  type ConfigFile,
  type LocationEdits,
  type McpjsonToggle,
  type SaveFile,
} from "@/core/save";
import { predecessor, putServer, withoutServer } from "@/core/transfer";
import { hasErrors, validateServer } from "@/core/validate";
import { matchesQuery, parseErrorMessage } from "@/core/view";
import { claudeJsonPath, desktopConfigPath } from "@/io/paths";

/**
 * ready の text と model は最後に読み込んだ（または保存した）ときのファイルで、下書きの比べ元になる。
 * home はホームディレクトリで、パスを `~` で見せるのと、入力された `~` を展開するのに使う。
 * desktopPath は Claude Desktop の設定ファイル（claude_desktop_config.json）のパス。
 */
export type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; path: string; desktopPath: string; home: string; text: string; model: ClaudeJsonModel };

export type Selection = { kind: "global" } | { kind: "desktop" } | { kind: "project"; project: ProjectPath };

/** 保存の進み具合。conflict のあいだは競合のダイアログを出す（S-5）。 */
export type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "conflict"; files: FileConflict[] }
  | { status: "error"; message: string };

/** 外部で変わったが読み込んでいないファイル。problem は読み取れない形になっているときの理由。 */
export type ExternalChange = { file: ConfigFile; problem?: string };

/** 競合したファイル。latestText は保存の直前に読み直したテキストで、`.mcp.json` が消えていれば null。 */
export type FileConflict = { file: ConfigFile; latestText: string | null; servers: ServerRef[] };

type FormsByName = ReadonlyMap<ServerName, ServerForm>;

/** `.mcp.json` の場所ごとの、無効にする（true）か有効に戻す（false）かの下書き。 */
type McpjsonDrafts = ReadonlyMap<LocationKey, ReadonlyMap<ServerName, boolean>>;

/** 下書き。rebaseFile で、ファイルの比べ元と一緒に差し替える。 */
export type Drafts = { working?: ReadonlyMap<LocationKey, ServerMap>; mcpjson?: McpjsonDrafts };

export type State = {
  load: LoadState;
  /** 手動登録したプロジェクト（F-61）。projects.json の順。 */
  registered: readonly ProjectPath[];
  /** サイドバーから隠した（~/.claude.json には残した）プロジェクト。登録したものは隠さない。 */
  hidden: readonly ProjectPath[];
  /** サイドバーのプロジェクトの `.mcp.json`。読み込んだときか保存したときの状態で、下書きの比べ元になる。 */
  mcpFiles: ReadonlyMap<ProjectPath, McpJsonFile>;
  /** Claude Desktop の設定ファイル。読み込んだときか保存したときの状態で、下書きの比べ元になる。読み込み中は undefined。 */
  desktop: McpJsonFile | undefined;
  /** 無効にした user / local のサーバーの退避先（disabled.json、F-40）。退避先の下書きの比べ元になる。 */
  stash: StashFile | { status: "loading" };
  /** プロジェクトのディレクトリがあるか。undefined は確かめられなかった（警告を出さない）。 */
  dirs: ReadonlyMap<ProjectPath, boolean | undefined>;
  /**
   * 場所ごとの下書き。保存するまでファイルには書かない（F-20）。編集した場所だけが入り、
   * 入っていない場所は読み込んだときのまま。未保存かどうかは、比べ元との差分から決める。
   * 無効にした user / local のサーバーは、退避先のキー（stashKey）の下書きに入る。
   */
  working: ReadonlyMap<LocationKey, ServerMap>;
  /**
   * `.mcp.json` のサーバーの有効・無効の下書き（F-41）。保存すると `~/.claude.json` の
   * disabledMcpjsonServers に書く。読み込んだときと同じになったものは持たない。
   */
  mcpjsonDrafts: McpjsonDrafts;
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
  /**
   * 外部で変わったが、読み込んでいないファイル（F-5）。そのファイルに下書きがあるか、読み取れない形になっている。
   * そのファイルの比べ元を新しくすると（保存・読み直し・取り込み）消える。
   */
  externalChanges: readonly ExternalChange[];
  loadClaudeJson: () => Promise<void>;
  /**
   * 保存したあとや外部の変更を取り込んだあとに、ファイルの比べ元を text にする（`.mcp.json` が無ければ null）。
   * そのファイルにある場所の下書きと入力エラーは捨て、drafts を渡せば、それをそのファイルの下書きにする。
   */
  rebaseFile: (file: SaveFile, text: string | null, drafts?: Drafts) => void;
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
  /** プロジェクトの local のサーバーを、無効にしたものも含めてすべて消す下書きにする。保存で ~/.claude.json から消える。 */
  deleteLocalServers: (project: ProjectPath) => void;
  /**
   * 有効・無効を切り替える。user / local は退避先とのあいだで移し（F-40）、`.mcp.json` は無効にするかどうかの
   * 下書きにする（F-41）。移す先では name の名前で入れ、同じ名前があれば上書きする（F-42）。
   * 有効に戻すと、無効にしたときの位置に入る。
   */
  setEnabled: (ref: ServerRef, enabled: boolean, name?: ServerName) => void;
  /**
   * ref のサーバーを、設定ファイルの場所 to に name の名前で入れる（F-50）。同じ名前があれば上書きする（F-51）。
   * keep ならコピーで、そうでなければ移動。無効のサーバーは行き先でも無効にする（user / local なら退避先に入れる）。
   * after を渡せば、そのサーバーの後ろに入れる（複製）。ファイルに反映されるのは保存したとき。
   */
  transferServer: (
    ref: ServerRef,
    to: LocationKey,
    name: ServerName,
    options: { keep: boolean; after?: ServerName },
  ) => void;
};

const EMPTY: ServerMap = new Map();

export const useStore = create<State>()((set) => ({
  load: { status: "loading" },
  registered: [],
  hidden: [],
  mcpFiles: new Map(),
  desktop: undefined,
  stash: { status: "loading" },
  dirs: new Map(),
  working: new Map(),
  mcpjsonDrafts: new Map(),
  invalidForms: new Map(),
  selection: { kind: "global" },
  selectedServer: null,
  query: "",
  revealed: new Set(),
  saveState: { status: "idle" },
  externalChanges: [],

  loadClaudeJson: async () => {
    let load: LoadState;
    try {
      const [path, desktopPath, home] = await Promise.all([claudeJsonPath(), desktopConfigPath(), homeDir()]);
      const text = await readTextFile(path);
      const parsed = parseClaudeJson(text);
      load = parsed.ok
        ? { status: "ready", path, desktopPath, home, text, model: parsed.value }
        : { status: "error", message: parseErrorMessage(parsed.error) };
    } catch (error) {
      load = { status: "error", message: String(error) };
    }
    set((state) => {
      const next = { ...state, load, working: new Map(), mcpjsonDrafts: new Map(), invalidForms: new Map() };
      const { working, mcpjsonDrafts, invalidForms } = next;
      return {
        load,
        working,
        mcpjsonDrafts,
        invalidForms,
        externalChanges: [],
        selectedServer: pickSelection(visibleServers(next), state.selectedServer),
      };
    });
  },

  rebaseFile: (file, text, drafts = {}) =>
    set((state) => {
      let base: Pick<State, "load" | "mcpFiles" | "desktop" | "stash" | "mcpjsonDrafts">;
      if (file.kind === "mcp-json") {
        base = { ...state, mcpFiles: new Map(state.mcpFiles).set(file.project, toMcpJsonFile(text)) };
      } else if (file.kind === "desktop-json") {
        base = { ...state, desktop: toMcpJsonFile(text) };
      } else if (file.kind === "stash") {
        if (state.stash.status !== "loaded") return {};
        base = { ...state, stash: toStashFile(state.stash.path, text) };
      } else {
        if (state.load.status !== "ready" || text === null) return {};
        const parsed = parseClaudeJson(text);
        if (!parsed.ok) return { load: { status: "error", message: parseErrorMessage(parsed.error) } };
        // disabledMcpjsonServers は ~/.claude.json に書くので、その下書きもこのファイルのもの
        base = { ...state, load: { ...state.load, text, model: parsed.value }, mcpjsonDrafts: drafts.mcpjson ?? new Map() };
      }
      const elsewhere = (key: LocationKey) => !sameFile(fileOfKey(key), file);
      const next = {
        ...state,
        ...base,
        working: new Map([...state.working].filter(([key]) => elsewhere(key)).concat([...(drafts.working ?? [])])),
        invalidForms: new Map([...state.invalidForms].filter(([key]) => elsewhere(key))),
      };
      return {
        load: next.load,
        mcpFiles: next.mcpFiles,
        desktop: next.desktop,
        stash: next.stash,
        mcpjsonDrafts: next.mcpjsonDrafts,
        working: next.working,
        invalidForms: next.invalidForms,
        externalChanges: state.externalChanges.filter((other) => !sameFile(other.file, file)),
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
        // 無効にした `.mcp.json` のサーバーは、名前を変えても無効のまま
        mcpjsonDrafts: name === ref.name ? state.mcpjsonDrafts : followMcpjsonFlag(state, ref, renamed),
        invalidForms: withForm(state.invalidForms, ref, undefined),
        selectedServer: sameRef(state.selectedServer, ref) ? renamed : state.selectedServer,
        revealed,
      };
    }),

  revert: () =>
    set((state) => {
      const next = { ...state, working: new Map(), mcpjsonDrafts: new Map(), invalidForms: new Map() };
      return {
        working: next.working,
        mcpjsonDrafts: next.mcpjsonDrafts,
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
      return {
        working: new Map(state.working).set(ref.location, withoutServer(serversAt(state, ref.location), ref.name)),
        mcpjsonDrafts: withMcpjsonFlag(state, ref, undefined),
        invalidForms: withForm(state.invalidForms, ref, undefined),
        selectedServer: sameRef(state.selectedServer, ref)
          ? (visible[index + 1] ?? visible[index - 1] ?? null)
          : state.selectedServer,
      };
    }),

  deleteLocalServers: (project) =>
    set((state) => {
      const location = locationKey({ scope: "local", project });
      return {
        // 無効にしたサーバーは退避先にあるので、そちらも消す
        working: new Map(state.working).set(location, new Map()).set(stashKeyOf(location)!, new Map()),
        invalidForms: new Map([...state.invalidForms].filter(([key]) => key !== location)),
        selection: { kind: "project", project },
        selectedServer: null,
        query: "",
      };
    }),

  setEnabled: (ref, enabled, name = ref.name) =>
    set((state) => {
      if (locationOf(ref.location).scope === "project") {
        return { mcpjsonDrafts: withMcpjsonFlag(state, ref, !enabled) };
      }
      if (isStashKey(ref.location) !== enabled) return {};
      const to = enabled ? liveKey(ref.location) : stashKeyOf(ref.location)!;
      return moved(state, ref, { location: to, name }, { keep: false, after: enabled ? enablePosition(state, ref) : undefined });
    }),

  transferServer: (ref, to, name, { keep, after }) =>
    set((state) => {
      const disabled = isDisabled(state, ref);
      const target = { location: transferDestination(state, ref, to), name };
      const next = moved(state, ref, target, { keep, after });
      if (locationOf(to).scope !== "project") return next;
      return { ...next, mcpjsonDrafts: withMcpjsonFlag({ ...state, ...next }, target, disabled) };
    }),
}));

/**
 * ref のサーバーを場所 to にコピー・移動したときに入る場所のキー。無効の user / local のサーバーは、
 * 行き先でも無効のまま、to の退避先に入る。
 */
export function transferDestination(state: Pick<State, "load" | "mcpjsonDrafts">, ref: ServerRef, to: LocationKey): LocationKey {
  return (isDisabled(state, ref) && stashKeyOf(to)) || to;
}

/**
 * from のサーバーを to に入れた状態。同じ名前があればその位置で置き換え、無ければ after の後ろに入れる。
 * keep でなければ from から消し、入力エラーのフォームと伏せ字の切り替えも to に移す。
 * 移したサーバーが今のスコープに出ていれば、それを選ぶ。
 */
function moved(
  state: State,
  from: ServerRef,
  to: ServerRef,
  { keep, after }: { keep: boolean; after?: ServerName | null },
): Pick<State, "working" | "mcpjsonDrafts" | "invalidForms" | "revealed" | "selectedServer"> {
  const server = serversAt(state, from.location).get(from.name);
  if (server === undefined) return state;
  const working = new Map(state.working);
  let { invalidForms, mcpjsonDrafts, revealed } = state;
  if (!keep) {
    working.set(from.location, withoutServer(serversAt(state, from.location), from.name));
    mcpjsonDrafts = withMcpjsonFlag(state, from, undefined);
    const form = invalidForms.get(from.location)?.get(from.name);
    invalidForms = withForm(withForm(invalidForms, from, undefined), to, form);
    const next = new Set(revealed);
    if (next.delete(refKey(from))) next.add(refKey(to));
    revealed = next;
  } else {
    invalidForms = withForm(invalidForms, to, undefined);
  }
  working.set(to.location, putServer(serversAt({ ...state, working }, to.location), to.name, server, after));
  const next = { ...state, working, invalidForms };
  const visible = visibleServers(next);
  const follow = (keep || sameRef(state.selectedServer, from)) && visible.some(({ ref }) => sameRef(ref, to));
  return {
    working,
    mcpjsonDrafts,
    invalidForms,
    revealed,
    selectedServer: follow ? to : pickSelection(visible, state.selectedServer),
  };
}

/** user / local の場所のキーなら、その退避先のキー。`.mcp.json` は退避しないので null。 */
function stashKeyOf(key: LocationKey): LocationKey | null {
  const location = locationOf(key);
  return location.scope === "project" ? null : stashKey(location);
}

/**
 * 退避したサーバーを有効に戻すときの位置（すぐ前のサーバーの名前、先頭なら null）。退避したときに記録した位置、
 * なければ（この下書きで無効にした）元の場所での位置。どちらも無ければ undefined（末尾）。
 */
export function enablePosition(state: Files, ref: ServerRef): ServerName | null | undefined {
  const recorded = state.stash.status === "loaded" ? state.stash.stash.after.get(refKey(ref)) : undefined;
  return recorded !== undefined ? recorded : predecessor(baseServersAt(state, liveKey(ref.location)), ref.name);
}

type Files = Pick<State, "load" | "mcpFiles" | "desktop" | "stash" | "working">;

/** 場所の今のサーバー。下書きがあればそれ、なければ読み込んだもの。読み込みが済むまでは空。 */
export function serversAt(state: Files, location: LocationKey): ServerMap {
  return state.working.get(location) ?? baseServersAt(state, location);
}

function baseServersAt({ load, mcpFiles, desktop, stash }: Omit<Files, "working">, key: LocationKey): ServerMap {
  if (isStashKey(key)) return stash.status === "loaded" ? (stash.stash.servers.get(key) ?? EMPTY) : EMPTY;
  if (load.status !== "ready") return EMPTY;
  const location = locationOf(key);
  if (location.scope === "desktop") return desktop?.status === "loaded" ? desktop.servers : EMPTY;
  if (location.scope !== "project") return claudeJsonServers(load.model, location);
  const file = mcpFiles.get(location.project);
  return file?.status === "loaded" ? file.servers : EMPTY;
}

/** 一覧の 1 行。 */
export type ListedServer = { ref: ServerRef; server: ParsedServer };

/**
 * 選んだスコープにある場所。プロジェクトは local と `.mcp.json` を 1 つの一覧に並べる（§4.2）。
 * 無効にして退避した user / local のサーバーも、元の場所のすぐ後ろに並べる（F-43）。
 */
export function scopeLocations(selection: Selection): LocationKey[] {
  if (selection.kind === "global") return [USER, stashKey({ scope: "user" })];
  if (selection.kind === "desktop") return [DESKTOP, stashKey({ scope: "desktop" })];
  const { project } = selection;
  return [
    locationKey({ scope: "local", project }),
    stashKey({ scope: "local", project }),
    locationKey({ scope: "project", project }),
  ];
}

/** 選んだスコープのサーバー。入力が同じなら同じ配列を返す。 */
export const scopeServers = memoSelector(
  (state: State) => [state.selection, state.load, state.mcpFiles, state.desktop, state.stash, state.working] as const,
  ([selection, load, mcpFiles, desktop, stash, working]): ListedServer[] =>
    scopeLocations(selection).flatMap((location) =>
      [...serversAt({ load, mcpFiles, desktop, stash, working }, location)].map(([name, server]) => ({
        ref: { location, name },
        server,
      })),
    ),
);

/** 選んだスコープのサーバーのうち、検索語に合うもの。 */
function visibleServers(state: State): ListedServer[] {
  return scopeServers(state).filter(({ ref, server }) => matchesQuery(ref.name, server, state.query));
}

/** サイドバーのプロジェクト。local のサーバーを退避しているプロジェクトも出す。入力が同じなら同じ配列を返す。 */
export const projectList = memoSelector(
  (state: State) => [state.load, state.registered, state.stash, state.hidden] as const,
  ([load, registered, stash, hidden]): SidebarProject[] => {
    if (load.status !== "ready") return [];
    const stashed =
      stash.status === "loaded"
        ? [...stash.stash.servers.keys()].map(locationOf).flatMap((at) => (at.scope === "local" ? [at.project] : []))
        : [];
    const shown = sidebarProjects(load.model, registered, stashed);
    return hidden.length === 0 ? shown : shown.filter(({ path, registered }) => registered || !hidden.includes(path));
  },
);

/** プロジェクトのサーバーの数。local（無効にしたものを含む）と `.mcp.json` の合計（§4.1）。 */
export function projectServerCount(state: State, project: ProjectPath): number {
  return scopeLocations({ kind: "project", project }).reduce((sum, key) => sum + serversAt(state, key).size, 0);
}

/**
 * `.mcp.json` のうち無効にしているサーバーの名前（F-41）。読み込んだ disabledMcpjsonServers に下書きを当てたもの。
 */
function mcpjsonDisabled(
  { load, mcpjsonDrafts }: Pick<State, "load" | "mcpjsonDrafts">,
  project: ProjectPath,
): ReadonlySet<ServerName> {
  const names = new Set(load.status === "ready" ? disabledMcpjsonServers(load.model, project) : []);
  for (const [name, disabled] of mcpjsonDrafts.get(locationKey({ scope: "project", project })) ?? []) {
    if (disabled) names.add(name);
    else names.delete(name);
  }
  return names;
}

/** 無効のサーバーか。退避先にある user / local のサーバー（F-40）と、無効にした `.mcp.json` のサーバー（F-41）。 */
export function isDisabled(state: Pick<State, "load" | "mcpjsonDrafts">, ref: ServerRef): boolean {
  if (isStashKey(ref.location)) return true;
  const location = locationOf(ref.location);
  return location.scope === "project" && mcpjsonDisabled(state, location.project).has(ref.name);
}

/**
 * `.mcp.json` の ref を無効にする（true）か有効に戻す（false）かの下書きを置いた mcpjsonDrafts。undefined なら下書きを消す。
 * 読み込んだときと同じになる下書きは持たない。`.mcp.json` でなければ何もしない。
 */
function withMcpjsonFlag(
  state: Pick<State, "load" | "mcpjsonDrafts">,
  { location, name }: ServerRef,
  disabled: boolean | undefined,
): McpjsonDrafts {
  const at = locationOf(location);
  if (at.scope !== "project") return state.mcpjsonDrafts;
  const loaded = state.load.status === "ready" && disabledMcpjsonServers(state.load.model, at.project).has(name);
  const inner = new Map(state.mcpjsonDrafts.get(location));
  if (disabled === undefined || disabled === loaded) inner.delete(name);
  else inner.set(name, disabled);
  const next = new Map(state.mcpjsonDrafts);
  if (inner.size === 0) next.delete(location);
  else next.set(location, inner);
  return next;
}

/** 名前を変えた `.mcp.json` のサーバーの有効・無効を、新しい名前に移した mcpjsonDrafts。 */
function followMcpjsonFlag(state: State, from: ServerRef, to: ServerRef): McpjsonDrafts {
  if (!isDisabled(state, from)) return state.mcpjsonDrafts;
  const cleared = { ...state, mcpjsonDrafts: withMcpjsonFlag(state, from, false) };
  return withMcpjsonFlag(cleared, to, true);
}

/**
 * 上書きの判定に使う、場所ごとの効いているサーバー。対象は ~/.claude.json のすべてのプロジェクトの local と、
 * 読み込んだ `.mcp.json`、下書きにだけあるプロジェクト。下書きの名前と有効・無効で判定する。
 */
export const activeServerList = memoSelector(
  (state: State) => [state.load, state.mcpFiles, state.desktop, state.stash, state.working, state.mcpjsonDrafts] as const,
  ([load, mcpFiles, desktop, stash, working, mcpjsonDrafts]): ActiveServers[] => {
    if (load.status !== "ready") return [];
    const drafted = [...working.keys()]
      .map(locationOf)
      .flatMap((at) => (at.scope === "local" || at.scope === "project" ? [at.project] : []));
    const projects = [...load.model.projects.keys(), ...mcpFiles.keys(), ...drafted];
    return activeServers(
      (project) => mcpjsonDisabled({ load, mcpjsonDrafts }, project),
      projects,
      (at) => serversAt({ load, mcpFiles, desktop, stash, working }, locationKey(at)),
    );
  },
);

/** ref のサーバーを上書きしている場所（F-30）。無効のサーバーは効いていないので、上書きされることもない。 */
export function overridersOf(state: State, ref: ServerRef): ServerLocation[] {
  if (isDisabled(state, ref)) return [];
  return overriddenBy(locationOf(ref.location), ref.name, activeServerList(state));
}

type Ready = Extract<LoadState, { status: "ready" }>;

/** 未保存の下書きがあるファイル。入力エラーのフォームだけがあるファイルも含む。 */
export function unsavedFiles(state: State): SaveFile[] {
  const { changes, toggles, stashChanged } = draftStatus(state);
  return [
    ...changes.map(({ location }) => fileOf(location)),
    ...[...state.invalidForms.keys()].map(fileOfKey),
    ...(toggles.length > 0 ? [{ kind: "claude-json" } as const] : []),
    ...(stashChanged ? [{ kind: "stash" } as const] : []),
  ];
}

/** 外部の変更を見張るファイルのパス（F-5）。`~/.claude.json` と、読み込んだ Claude Desktop の設定と `.mcp.json`。 */
export function watchedPaths({ load, mcpFiles, desktop }: Pick<State, "load" | "mcpFiles" | "desktop">): string[] {
  if (load.status !== "ready") return [];
  const loaded = [...mcpFiles].filter(([, file]) => file.status === "loaded").map(([project]) => mcpJsonPath(project));
  return [load.path, ...(desktop?.status === "loaded" ? [load.desktopPath] : []), ...loaded];
}

/** 見張っているパスの設定ファイル。見張っていないパスなら null。 */
export function fileAtPath({ load, mcpFiles }: Pick<State, "load" | "mcpFiles">, path: string): ConfigFile | null {
  if (load.status !== "ready") return null;
  if (path === load.path) return { kind: "claude-json" };
  if (path === load.desktopPath) return { kind: "desktop-json" };
  const project = [...mcpFiles.keys()].find((other) => mcpJsonPath(other) === path);
  return project === undefined ? null : { kind: "mcp-json", project };
}

/** 保存先の設定ファイルのパス。 */
export function filePath(load: Ready, file: ConfigFile): string {
  switch (file.kind) {
    case "claude-json":
      return load.path;
    case "desktop-json":
      return load.desktopPath;
    case "mcp-json":
      return mcpJsonPath(file.project);
  }
}

/** 退避先の名前。ファイルはアプリのデータフォルダーにある。 */
export const STASH_FILE_LABEL = "disabled.json";

/** 保存先のファイルを、ホームを `~` にして見せる。Claude Desktop の設定はパスが長いので、ファイル名だけにする。 */
export function fileLabel(load: Ready, file: SaveFile): string {
  if (file.kind === "stash") return STASH_FILE_LABEL;
  if (file.kind === "desktop-json") return DESKTOP_CONFIG_LABEL;
  return abbreviateHome(filePath(load, file), load.home);
}

/** `.mcp.json` に書けない理由（読み込めていない、ディレクトリが無い）。書ければ null。無ければ保存で作る。 */
export function mcpJsonBlocked({ mcpFiles, dirs }: Pick<State, "mcpFiles" | "dirs">, project: ProjectPath): string | null {
  const file = mcpFiles.get(project);
  if (file === undefined) return "読み込み中です";
  if (file.status === "unreadable") return `読み込めませんでした（${file.message}）`;
  if (file.status === "absent" && dirs.get(project) === false) return "ディレクトリが見つかりません";
  return null;
}

/**
 * Claude Desktop の設定ファイルに書けない理由（読み込めていない、ファイルが無い）。書ければ null。
 * ファイルが無いときは Claude Desktop が入っていないことが多く、フォルダーごと無くて書けないので、作らない。
 */
export function desktopBlocked({ desktop }: Pick<State, "desktop">): string | null {
  if (desktop === undefined) return "読み込み中です";
  if (desktop.status === "absent") return "ファイルがありません";
  if (desktop.status === "unreadable") return `読み込めませんでした（${desktop.message}）`;
  return null;
}

/**
 * コピー・移動の行き先（F-50）。グローバルと、Claude Desktop（書けるときだけ）と、サイドバーの各プロジェクトの
 * local と `.mcp.json`（書けるものだけ）。サーバーがいまある場所（無効のサーバーなら、有効に戻したときの場所）は除く。
 */
export function transferTargets(
  state: Pick<State, "mcpFiles" | "dirs" | "desktop">,
  projects: readonly SidebarProject[],
  ref: ServerRef,
): LocationKey[] {
  const own = liveKey(ref.location);
  return [
    USER,
    ...(desktopBlocked(state) === null ? [DESKTOP] : []),
    ...projects.flatMap(({ path }) => [
      locationKey({ scope: "local", project: path }),
      ...(mcpJsonBlocked(state, path) === null ? [locationKey({ scope: "project", project: path })] : []),
    ]),
  ].filter((key) => key !== own);
}

/**
 * 場所を見せる名前。「グローバル」「~/dev/app の local」「~/dev/app の .mcp.json」。退避先は「グローバル（無効）」。
 * サイドバーに NFC と NFD の 2 つの表記で並ぶプロジェクトは、同じ文字に見えるので「~/dev/app（別表記）の local」と添える。
 */
export function locationLabel(load: Ready, key: LocationKey, projects: readonly SidebarProject[]): string {
  if (isStashKey(key)) return `${locationLabel(load, liveKey(key), projects)}（無効）`;
  const location = locationOf(key);
  if (location.scope === "user") return "グローバル";
  if (location.scope === "desktop") return "デスクトップ（Claude Desktop）";
  const project = abbreviateHome(location.project, load.home);
  const altSpelling = projects.find(({ path }) => path === location.project)?.altSpelling;
  const of = altSpelling ? `${project}（別表記）の` : `${project} の`;
  return `${of} ${location.scope === "local" ? "local" : ".mcp.json"}`;
}

/**
 * 有効・無効を切り替えると ref のサーバーが移る先。user / local / desktop は退避先とのあいだで移る。
 * `.mcp.json` のサーバーは移らない（null）。
 */
export function toggleDestination(ref: ServerRef, enabled: boolean): LocationKey | null {
  return enabled ? liveKey(ref.location) : stashKeyOf(ref.location);
}

/**
 * key の場所と、それと対になる場所（user / local と、その退避先）にあるサーバーの名前。複製の名前を、
 * 有効に戻したときにも重ならないように決めるのに使う。
 */
export function namesAround(state: Files, key: LocationKey): Set<string> {
  const keys = [liveKey(key), stashKeyOf(key)].filter((at): at is LocationKey => at !== null);
  return new Set(keys.flatMap((at) => [...serversAt(state, at).keys()]));
}

/** 有効・無効を切り替えられない理由。切り替えられれば null。 */
export function toggleBlocked(state: Pick<State, "stash">, ref: ServerRef, server: ParsedServer): string | null {
  if (server.status === "invalid") return "設定を読み取れないサーバーは切り替えられません";
  if (locationOf(ref.location).scope === "project") return null;
  if (state.stash.status === "loading") return `${STASH_FILE_LABEL} を読み込み中です`;
  if (state.stash.status === "unreadable") return `${STASH_FILE_LABEL} を読み込めませんでした（${state.stash.message}）`;
  return null;
}

export function otherNames(servers: ServerMap, name: ServerName | null): Set<string> {
  const names = new Set<string>(servers.keys());
  if (name !== null) names.delete(name);
  return names;
}

export type DraftStatus = {
  /** 保存で設定ファイルに当てる編集。編集のある場所だけ。 */
  changes: readonly LocationEdits[];
  /** 保存で `~/.claude.json` の disabledMcpjsonServers に当てる切り替え。 */
  toggles: readonly McpjsonToggle[];
  /** 退避先（disabled.json）を書き直すか。 */
  stashChanged: boolean;
  /** 書き込む値が変わるサーバーと、有効・無効を切り替えたサーバー（未保存の印を付ける）。場所ごと。 */
  changed: ReadonlyMap<LocationKey, ReadonlySet<ServerName>>;
  /** 保存していない変更（入力チェックに通っていない入力を含む）がある場所。 */
  unsavedLocations: ReadonlySet<LocationKey>;
  unsaved: boolean;
  /** 入力エラーがあり、保存できないか。 */
  blocked: boolean;
};

/** 下書きの状態。入力が同じなら同じオブジェクトを返すので、そのまま useStore のセレクターに使える。 */
export const draftStatus = memoSelector(
  (state: State) =>
    [state.load, state.mcpFiles, state.desktop, state.stash, state.working, state.mcpjsonDrafts, state.invalidForms] as const,
  ([load, mcpFiles, desktop, stash, working, mcpjsonDrafts, invalidForms]): DraftStatus => {
    const edited = [...working]
      .map(([key, servers]) => ({
        key,
        edits: diffServers(locationOf(key), baseServersAt({ load, mcpFiles, desktop, stash }, key), servers),
      }))
      .filter(({ edits }) => edits.length > 0);
    const changes = edited
      .filter(({ key }) => !isStashKey(key))
      .map(({ key, edits }) => ({ location: locationOf(key), edits }));
    const toggles = [...mcpjsonDrafts].flatMap(([key, flags]) => {
      const location = locationOf(key);
      if (location.scope !== "project" || load.status !== "ready") return [];
      const loaded = disabledMcpjsonServers(load.model, location.project);
      return [...flags]
        .filter(([name, disabled]) => loaded.has(name) !== disabled)
        .map(([name, disabled]) => ({ project: location.project, name, disabled }));
    });
    const changed = new Map<LocationKey, Set<ServerName>>(edited.map(({ key, edits }) => [key, changedServers(edits)]));
    for (const { project, name } of toggles) {
      const key = locationKey({ scope: "project", project });
      changed.set(key, new Set(changed.get(key)).add(name));
    }
    const unsavedLocations = new Set([...changed.keys(), ...invalidForms.keys()]);
    return {
      changes,
      toggles,
      stashChanged: edited.some(({ key }) => isStashKey(key)),
      changed,
      unsavedLocations,
      unsaved: unsavedLocations.size > 0,
      blocked: invalidForms.size > 0,
    };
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
