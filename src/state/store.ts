import { readTextFile } from "@tauri-apps/plugin-fs";
import { create } from "zustand";
import type { ClaudeJsonModel, ProjectPath, ServerMap, ServerName } from "@/core/model";
import { parseClaudeJson } from "@/core/parse";
import { parseErrorMessage } from "@/core/view";
import { claudeJsonPath } from "@/io/paths";

export type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; path: string; text: string; model: ClaudeJsonModel };

export type Selection = { kind: "global" } | { kind: "project"; project: ProjectPath };

type State = {
  load: LoadState;
  selection: Selection;
  selectedServer: ServerName | null;
  query: string;
  /** env / headers の値を伏せずに見せているサーバー（F-70）。 */
  revealed: ReadonlySet<ServerName>;
  loadClaudeJson: () => Promise<void>;
  selectServer: (name: ServerName) => void;
  setQuery: (query: string) => void;
  toggleReveal: (name: ServerName) => void;
};

const EMPTY: ServerMap = new Map();

export const useStore = create<State>()((set) => ({
  load: { status: "loading" },
  selection: { kind: "global" },
  selectedServer: null,
  query: "",
  revealed: new Set(),

  loadClaudeJson: async () => {
    let path: string;
    let text: string;
    try {
      path = await claudeJsonPath();
      text = await readTextFile(path);
    } catch (error) {
      set({ load: { status: "error", message: String(error) } });
      return;
    }
    const parsed = parseClaudeJson(text);
    if (!parsed.ok) {
      set({ load: { status: "error", message: parseErrorMessage(parsed.error) } });
      return;
    }
    const model = parsed.value;
    set({
      load: { status: "ready", path, text, model },
      selectedServer: model.user.keys().next().value ?? null,
    });
  },

  selectServer: (name) => set({ selectedServer: name }),

  setQuery: (query) => set({ query }),

  toggleReveal: (name) =>
    set(({ revealed }) => {
      const next = new Set(revealed);
      if (!next.delete(name)) next.add(name);
      return { revealed: next };
    }),
}));

/** 選択中のスコープのサーバー。読み込みが済むまでは空。 */
export function selectedServers({ load, selection }: State): ServerMap {
  if (load.status !== "ready") return EMPTY;
  if (selection.kind === "global") return load.model.user;
  return load.model.projects.get(selection.project)?.servers ?? EMPTY;
}
