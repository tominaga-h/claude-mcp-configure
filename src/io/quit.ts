import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** Rust 側に未保存の変更があるかを知らせる。あれば、閉じるボタンと Cmd+Q で quit-requested が届く（F-23）。 */
export function setUnsaved(value: boolean): Promise<void> {
  return invoke("set_unsaved", { value });
}

export function onQuitRequested(handler: () => void): Promise<UnlistenFn> {
  return listen("quit-requested", handler);
}

/** 確認なしでアプリを終了する。 */
export function quitApp(): Promise<void> {
  return invoke("quit");
}
