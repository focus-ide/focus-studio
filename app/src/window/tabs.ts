// The tabs of the window: which are open and which one is shown, opening and closing them, their order in the bar, and the
// buttons of the shown tab's page at the bar's right.
import type { CreateOpts, SavedTab } from "../bridge.js";
import type { TabInfo } from "../tabTypes.js";
import { api, setWindowSkin, tabStrip } from "./boot.js";
import { cacheTake } from "./cache.js";
import { showEmpty } from "./emptyScreen.js";
import { showError } from "./confirmDialogs.js";
import { t } from "./i18n.js";
import { moreTabs } from "./moreTabs.js";
import { setsMenu } from "./setsMenu.js";
import { DEFAULT_SKIN, initSkins, onTabSkins } from "./skins.js";
import { TabPage, draftKey } from "./tabPage.js";
import { dropCaches, player, restoring, saveSoon } from "./windowState.js";

export const pages = new Map<string, TabPage>();
// "tab-ready" can come before create-tab's answer (the project's server already runs, so the tab is ready at once):
// kept here until the tab's page exists, else the tab would wait in "starting" forever, never connected.
export const earlyReady = new Map<string, TabInfo>();
export let current: TabPage | undefined;

export function activate(t: TabPage) {
  const prev = current;
  current = t;
  t.tabEl.classList.remove("fresh");
  // Another project's skin: a short cross-fade; same skin: instant as before.
  const fade = !!prev && prev !== t && pages.has(prev.info.id) && prev.skin !== t.skin;
  for (const p of pages.values()) p.show(p === t, fade && p === t, fade && p === prev);
  setWindowSkin(t.skin);
  t.looked();
  drawSwap();
}

export function removeTab(t: TabPage) {
  pages.delete(t.info.id);
  api.notifySeen(t.info.id); // its notification would lead nowhere
  if (current === t) {
    const next = [...pages.values()].pop();
    if (next) activate(next); else { current = undefined; drawSwap(); setWindowSkin(DEFAULT_SKIN); player.show(null); player.cover(undefined); }
  }
  void showEmpty();
  dropCaches();
  saveSoon();
}

/** background: open_chat, or the last run's tabs - an error is returned, not shown; keep: the shown tab stays in front. */
export async function openTab(opts: CreateOpts, restore?: Partial<SavedTab>, background = false, keep = background): Promise<TabPage | string | undefined> {
  const info = await api.createTab(opts);
  if (!info) return undefined;
  if ("error" in info && info.error || !("id" in info)) {
    const why = String((info as { error?: string }).error ?? "?");
    if (background) return why;
    void showError(why);
    return undefined;
  }
  const t = new TabPage(info as TabInfo);
  const draft = restore ? undefined : cacheTake(draftKey(t.info.home));
  if (restore) t.restore(restore); else if (typeof draft === "string") t.restore({ draft });
  if (restore?.right) tabStrip.setRight(t.tabEl);
  pages.set(t.info.id, t);
  if (!keep || (!current && !restoring)) activate(t);
  else if (!restoring) t.tabEl.classList.add("fresh");
  t.start();
  const early = earlyReady.get(t.info.id);
  if (early) { earlyReady.delete(t.info.id); t.tabReady(early); }
  void showEmpty();
  saveSoon();
  return t;
}

// ---------- tab bar ----------

/** The buttons of the shown tab's page: the sets of frames, and the chat to the other side. */
const setsBtn = document.getElementById("sets")!, swapBtn = document.getElementById("swap")!;
export function drawSwap() {
  setsBtn.hidden = swapBtn.hidden = !current;
  if (current) swapBtn.title = t(current.frames.chatLeft ? "frames.chatRight" : "frames.chatLeft");
}

/** Tabs as the bar shows them: the left set, then the right one. */
export function barOrder(): TabPage[] {
  const all = [...pages.values()];
  return tabStrip.order()
    .map((n) => all.find((p) => p.tabEl === n)).filter((p): p is TabPage => !!p);
}

export function wireTabBar() {
  moreTabs(document.getElementById("more-tabs")!, tabStrip, (el) => [...pages.values()].find((p) => p.tabEl === el), activate);
  setsMenu(setsBtn, () => current?.frames);
  swapBtn.addEventListener("click", () => current?.frames.swap());
  // A tab dragged to a new place: the pages follow the bar's order (saved state, switching by keys, the next tab after
  // a close); a move between the sets is saved even when the order stays.
  tabStrip.onReorder = () => {
    const keyOf = new Map([...pages].map(([k, p]) => [p, k] as const));
    const order = barOrder();
    if (order.length === pages.size) {
      pages.clear();
      for (const p of order) pages.set(keyOf.get(p)!, p);
    }
    saveSoon();
  };
}

/** The skins of the tabs follow the window's size, the person's choice and the files on disk. */
export function wireSkins() {
  // A new window size: every page gets its blurred picture for that size (once the resizing has settled).
  let backdropTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(backdropTimer);
    backdropTimer = window.setTimeout(() => { for (const p of pages.values()) p.refreshBackdrop(); }, 250);
  });
  // A tab's skin was changed: it follows at once.
  onTabSkins((map) => { for (const [id, s] of Object.entries(map)) pages.get(id)?.setSkin(s); });
  // A user skin changed on disk: reload the skins and wear them again, no restart.
  api.onSkinsChanged((list) => void initSkins(list).then(() => {
    for (const p of pages.values()) p.refreshSkin();
    setWindowSkin(current?.skin ?? DEFAULT_SKIN);
  }));
}
