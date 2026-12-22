// What the window has once for all its tabs and keeps between runs: the YouTube player, the consoles' text size, the list
// of tabs with their drafts. It is saved a moment after a change, and at once when the window closes.
import type { SavedTab, UiState } from "../bridge.js";
import { api } from "./boot.js";
import { cacheKeep } from "./cache.js";
import type { FontControl } from "./consoles.js";
import { showError } from "./confirmDialogs.js";
import { samePath, words } from "./helpers.js";
import { t } from "./i18n.js";
import { activate, barOrder, current, openTab, pages } from "./tabs.js";
import { MiniPlayer } from "./youtube.js";

/** YouTube: one player for the window (src/window/youtube.ts); its link, title and recent list are kept. */
export const player = new MiniPlayer();

/** The consoles' text size: one for all tabs, kept between runs. */
const TERM_FONT_DEFAULT = 15;
let termFont = TERM_FONT_DEFAULT;
function setTermFont(px: number, save = true) {
  termFont = Math.min(32, Math.max(9, Math.round(px)));
  for (const p of pages.values()) p.consoles.setFont(termFont);
  if (save) saveSoon();
}
export const font: FontControl = { get: () => termFont, set: (px) => setTermFont(px), reset: () => setTermFont(TERM_FONT_DEFAULT) };

let saveTimer: number | undefined;
/** The last run's tabs are still coming back: the list is not whole, nothing is saved meanwhile. */
export let restoring = true;
/** Tabs of the last run that did not open: they stay in the list for the next start, until their folder has a tab. */
let unopened: SavedTab[] = [];

function uiState(): UiState {
  const list = barOrder();
  unopened = unopened.filter((s) => !s.home || !list.some((p) => samePath(p.info.home, s.home!)));
  return { termFont, yt: player.state, active: current ? list.indexOf(current) : 0, tabs: [...list.map((p) => p.saved()), ...unopened] };
}

export function saveSoon() {
  clearTimeout(saveTimer);
  if (!restoring) saveTimer = window.setTimeout(() => api.saveState(uiState()), 400);
}
export const saveNow = () => { if (!restoring) api.saveStateSync(uiState()); };

/** The cache keeps only what belongs to a tab of the window (or to one that did not open this time). */
export function dropCaches() { if (!restoring) cacheKeep(new Set([...pages.keys(), ...unopened.map((s) => s.key)])); }

export function wireWindowState() {
  player.onChange = () => saveSoon();
  window.addEventListener("beforeunload", saveNow);
}

/** The last run's tabs come back, the player and the text size with them. */
export async function restoreTabs(state: UiState) {
  player.restore(state.yt);
  if (state.termFont) setTermFont(state.termFont, false);
  api.mark("restoring tabs");
  // only the tab that was in front is shown: the others load what the person sees when they come to them
  const lost: string[] = [], front = state.tabs[state.active ?? 0]?.key;
  for (const s of state.tabs) {
    const r = await openTab({ restored: true, key: s.key }, s, true, !!current || s.key !== front).catch(words);
    if (typeof r === "string") { lost.push(`${s.title ?? s.key}: ${r}`); unopened.push(s); }
  }
  const act = current ?? [...pages.values()][0];
  if (act && act !== current) activate(act);
  if (lost.length) void showError(t("tab.notRestored"), lost.join("\n"));
}

/** Every tab of the last run is back (or could not be): from now on the list is whole and is saved. */
export function tabsAreBack() {
  restoring = false;
  dropCaches();
  saveSoon();
}
