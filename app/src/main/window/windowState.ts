// What survives a restart (userData/state.json): the open tabs, their order and drafts, the window's place, the folders
// opened lately. The window asks for it at its start.
import { app, BrowserWindow, ipcMain, screen } from "electron";
import * as fs from "fs";
import * as path from "path";
import { readTabState, type TabState, tabStateFile } from "../chat/chatState";
import { projectKey } from "../core/folders";
import { log, mark } from "../core/log";
import { keepCopy, readJson, writeSafe } from "../core/safeFile";
import { tr } from "../core/strings";
import { fetchDue, shownTab } from "../git/gitFetch";
import { freeName } from "../members/memberNames";
import { pullMissingAccounts } from "../projects/projectAccounts";
import { isTabFolder, newHome } from "../tabs/tabFolders";
import { titleOf } from "../tabs/tabTitle";
import { tabs } from "../tabs/tabs";

/** A tab in state.json: its folder and what the strip needs; the rest is in the folder itself (.duo/state.json). The
 *  fields after `verdict` are of tabs kept without a folder of their own (homeOfSaved); duo: `project` is a tab's folder. */
interface SavedTab {
  key: string; home?: string; title?: string; skin?: string; draft?: string;
  verdict?: unknown; // the last review_verdict (the window owns its format)
  project?: string; sessionId?: string; repo?: string; branch?: string; parent?: string; duo?: boolean; free?: boolean; topic?: string;
  review?: boolean; reviewBranch?: string; reviewRef?: string; reviewBase?: string;
}
interface WinBounds { x: number; y: number; width: number; height: number; maximized?: boolean }
interface UiState {
  active?: number; tabs: SavedTab[]; recent?: string[]; filesW?: number; termFont?: number; window?: WinBounds;
  /** YouTube mini-player: frame shown, last link and its title. */
  yt?: { on: boolean; url?: string; title?: string };
}

const stateFile = () => path.join(app.getPath("userData"), "state.json");
export let uiState: UiState | undefined; // last state from the renderer
export const savedTabs = new Map<string, SavedTab>(); // tab key -> what main keeps of it (outlives closed tabs at quit)
export let recent: string[] = [];
export let closedAt = 0; // when Focus last wrote its state before this start: about when it was closed
let winBounds: WinBounds | undefined; // the window's place and size (normal bounds + maximized), kept between runs

/** Saved window place, if it is still on one of the screens (a monitor may be gone since). */
export function savedWindowBounds(): WinBounds | undefined {
  const b = loadState()?.window;
  if (!b || !(b.width > 200 && b.height > 150)) return undefined;
  const visible = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    const w = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
    const h = Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y);
    return w >= 120 && h >= 80;
  });
  return visible ? b : undefined;
}

export function trackWindowBounds(w: BrowserWindow) {
  const take = () => { if (!w.isDestroyed() && !w.isMinimized()) winBounds = { ...w.getNormalBounds(), maximized: w.isMaximized() }; };
  for (const ev of ["resize", "move", "maximize", "unmaximize", "close"] as const) w.on(ev as any, take);
  take();
}

export function loadState(keep = false): UiState | undefined {
  const r = readJson<UiState>(stateFile(), (v) => Array.isArray(v?.tabs));
  if (keep && r.value && !r.copy) keepCopy(stateFile());
  return r.value;
}

export function addRecent(project: string) {
  recent = [project, ...recent.filter((p) => projectKey(p) !== projectKey(project))].slice(0, 12);
}

/** Write the renderer's state (the strip's order, drafts) plus what main knows of each tab. */
export function writeState() {
  for (const t of tabs.values()) savedTabs.set(t.id, { key: t.id, home: t.home, title: titleOf(t), skin: t.skin });
  const s: UiState = { ...(uiState ?? { tabs: [] }), recent, window: winBounds };
  s.tabs = s.tabs.map((t) => ({ ...t, ...savedTabs.get(t.key) }));
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    writeSafe(stateFile(), JSON.stringify(s, null, 2));
  } catch (e) { log(`state save failed: ${e}`); }
}

/** The own folder of a tab of the last run. One kept without such a folder gets a new one: a Claude alone in it, with its
 *  conversation, its tools looking where the tab worked. */
export function homeOfSaved(s: SavedTab): string {
  if (s.home) return fs.existsSync(s.home) ? s.home : newHome();
  if (s.duo && s.project && isTabFolder(s.project)) return path.resolve(s.project);
  const dir = newHome(), at = s.project && fs.existsSync(s.project) ? path.resolve(s.project) : undefined;
  const repo = s.repo ?? (!s.free && !s.duo && at && fs.existsSync(path.join(at, ".git")) ? at : undefined);
  const st: TabState = {
    // its conversation goes on, but it was held in the terminal, not in the chat
    msgs: s.sessionId ? [{ n: 1, from: "focus", text: tr("main.oldTalk"), at: Date.now(), quiet: true }] : [],
    ...(repo ? { layout: { v: 1, by: { git: "focus" } } } : s.topic ? { title: s.topic } : {}),
    members: [{ id: "m1", kind: "claude", name: freeName([]), tint: 0, ...(s.sessionId ? { session: s.sessionId } : {}) }],
    place: repo ? { repo, project: at ?? repo, ...(s.branch ? { branch: s.branch, parent: s.parent }
      : s.review ? { review: true, reviewBranch: s.reviewBranch, reviewRef: s.reviewRef, reviewBase: s.reviewBase } : {}) }
      : !s.free && !s.duo && at ? { project: at } : {},
  };
  fs.writeFileSync(tabStateFile(dir), JSON.stringify(st));
  log(`tab ${s.key}: its own folder is ${dir}`);
  return dir;
}

/** project: a folder given on the command line, opened alone instead of the saved tabs. */
export function registerWindowStateIpc(project: string | undefined) {
  // Start-up: --project opens just that folder; otherwise the saved tabs come back; with none the window shows its start screen.
  const saved = loadState(true);
  recent = saved?.recent ?? [];
  try { closedAt = fs.statSync(stateFile()).mtimeMs; } catch { /* the first start */ }
  ipcMain.handle("startup", async () => {
    mark("startup request");
    log("startup");
    if (tabs.size) { // the page was loaded again: the tabs are open, their AIs at work
      const s = uiState ?? { tabs: [] }, order = new Map(s.tabs.map((t, i) => [t.key, i]));
      const open = [...tabs.values()].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
      const list = open.map((t) => ({ ...s.tabs.find((x) => x.key === t.id), key: t.id, home: t.home, title: titleOf(t), skin: t.skin }));
      for (const t of list) savedTabs.set(t.key, t);
      return { state: { ...s, tabs: list, active: Math.max(0, open.findIndex((t) => t.id === shownTab)) } };
    }
    if (project && fs.existsSync(project)) return { project };
    if (saved) {
      // tabs kept by a Focus before the common tab: their list as it was stays next to it
      if (saved.tabs.some((t) => t.key && !t.home)) try { fs.copyFileSync(stateFile(), path.join(app.getPath("userData"), "state.old-tabs.json")); } catch { /* no copy */ }
      const here = saved.tabs.filter((t) => t.key && (t.home ? fs.existsSync(t.home) : t.duo ? !!t.project && isTabFolder(t.project) : t.free || fs.existsSync(t.repo ?? t.project ?? "")));
      for (const t of here) savedTabs.set(t.key, t);
      const repos = here.flatMap((t) => (t.home ? readTabState(t.home)?.place?.repo : t.repo ?? t.project) ?? []);
      setTimeout(() => void pullMissingAccounts(repos), 3000);
      return { state: { ...saved, tabs: here.map((t) => ({ ...t, title: t.title || t.topic || "" })) } };
    }
    return {}; // nothing saved yet
  });
  ipcMain.on("save-state", (_e, s: UiState) => { uiState = s; writeState(); });
  ipcMain.on("save-state-sync", (e, s: UiState) => { uiState = s; writeState(); e.returnValue = true; });
  const fetchTimer = setInterval(fetchDue, 15_000);
  app.on("before-quit", () => { clearInterval(fetchTimer); if (uiState) writeState(); });
}
