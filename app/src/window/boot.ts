// What every other file of the window needs first: the api of the main process, error reports, the strings and the skins.
// The files that import this one wait until the strings and the skins are here.
import type { FocusApi } from "../bridge.js";
import { setStrings, translatePage } from "./i18n.js";
import { DEFAULT_SKIN, initSkins, wear } from "./skins.js";
import { TabStrip } from "./tabStrip.js";

/** The tab bar: two sets of tabs and "+", laid out by its own code (src/window/tabStrip.ts). */
export const tabStrip = new TabStrip(document.getElementById("tabs")!, document.getElementById("plus-group")!, document.getElementById("more-tabs")!);

export const api = (window as any).focusApi as FocusApi;
// Uncaught renderer errors go to the main log, and to Focus's crash reports (main decides whether one is sent).
window.addEventListener("error", (e) => {
  api.log(`error: ${e.message} at ${e.filename}:${e.lineno}`);
  const stack = e.error instanceof Error && e.error.stack ? e.error.stack : `${e.message}\n    at ${e.filename}:${e.lineno}:${e.colno}`;
  api.crash({ message: String(e.message ?? ""), stack: String(stack), how: "uncaught error" });
});
window.addEventListener("unhandledrejection", (e) => {
  api.log(`rejection: ${(e.reason && (e.reason.stack || e.reason.message)) || e.reason}`);
  // only real errors with a call stack: a rejected plain value says nothing about where it went wrong
  if (e.reason instanceof Error && e.reason.stack) api.crash({ message: e.reason.message, stack: e.reason.stack, how: "unhandled rejection" });
});
export const cfg = await api.getConfig();
setStrings(cfg.strings);
translatePage();
await initSkins(cfg.skins);

/** Window skin (tab bar, dialogs) = skin of the active tab. */
export function setWindowSkin(id: string) { wear(document.documentElement, id); tabStrip.refresh(); }
setWindowSkin(DEFAULT_SKIN);
