// Background fetch: origin's line of the tree and the "pushed" marks stay fresh without a fetch by hand.
import { ipcMain } from "electron";
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import * as A from "../projects/accounts";
import { type Tab, tabs } from "../tabs/tabs";
import * as G from "./git";
import { gitPause, repoOf } from "./gitPause";

const FETCH_ACTIVE_MS = 60_000;      // the shown tab's repository
const FETCH_BACKGROUND_MS = 300_000; // repositories of the other tabs
const FETCH_TIMEOUT_MS = 60_000;
const lastFetch = new Map<string, number>(); // repository key -> when its last fetch started
const fetching = new Set<string>();          // repository keys with a fetch running
export let shownTab: string | undefined;            // the tab the window shows (renderer says so)

/** Fetch origin of a repository if it is due; tabs of the repository are told when origin's refs moved. */
async function fetchRepo(repo: string, every: number) {
  const key = projectKey(repo);
  if (fetching.has(key) || gitPause.has(key) || Date.now() - (lastFetch.get(key) ?? 0) < every) return;
  fetching.add(key);
  lastFetch.set(key, Date.now());
  try {
    if (!(await G.hasOrigin(repo))) return;
    const r = await G.fetchOrigin(repo, A.noPrompt, FETCH_TIMEOUT_MS);
    if ("error" in r) { log(`background fetch ${repo}: ${r.error}`); return; }
    if (r.moved) refreshPanels(tabIdsOfRepo(key));
  } catch (e) { log(`background fetch ${repo}: ${e}`); }
  finally { fetching.delete(key); }
}

const tabIdsOfRepo = (key: string) => [...tabs.values()].filter((t) => projectKey(repoOf(t)) === key).map((t) => t.id);
/** Git panels of these tabs re-read git (hidden tabs too). */
export const refreshPanels = (ids: string[]) => { if (ids.length) win?.webContents.send("panels-refresh", ids); };

const repoRefs = new Map<string, string>(); // repository key -> its branch and origin refs as last seen after Claude's git
// Repository key -> pending check and the tabs whose Claude asked for it (hooks come in bursts).
const gitSoon = new Map<string, { timer: ReturnType<typeof setTimeout>; ids: Set<string> }>();

/**
 * Claude ran a shell command or ended its turn in a tab: that tab's panel updates now; if the repository's refs moved
 * (commit, push, branch...), the other tabs of the repository too (they share refs).
 */
export function afterClaudeGit(tab: Tab) {
  if (!tab.repo) return; // its own folder: no git panel, nothing to refresh
  const repo = tab.repo, key = projectKey(repo);
  const ids = gitSoon.get(key)?.ids ?? new Set<string>();
  ids.add(tab.id);
  clearTimeout(gitSoon.get(key)?.timer);
  gitSoon.set(key, { ids, timer: setTimeout(async () => {
    gitSoon.delete(key);
    if (gitPause.has(key)) return; // a Focus write is running: it redraws the panels itself
    const r = await G.git(repo, ["for-each-ref", "--format=%(objectname) %(refname)", "refs/heads", "refs/remotes/origin"]);
    const moved = repoRefs.get(key) !== r.out; // first time unknown: all tabs once
    repoRefs.set(key, r.out);
    refreshPanels(moved ? tabIdsOfRepo(key) : [...ids].filter((id) => tabs.has(id)));
  }, 300) });
}

export function fetchDue() {
  const shown = shownTab ? tabs.get(shownTab) : undefined;
  const shownKey = shown ? projectKey(repoOf(shown)) : undefined;
  const repos = new Map<string, string>();
  for (const t of tabs.values()) if (t.repo) repos.set(projectKey(t.repo), t.repo); // a tab's own folder is nobody's project: no fetch
  for (const [key, repo] of repos) void fetchRepo(repo, key === shownKey ? FETCH_ACTIVE_MS : FETCH_BACKGROUND_MS);
}

export function registerFetchIpc() {
  // The window shows this tab: its repository is fetched now if a minute has passed, then every minute.
  ipcMain.on("tab-shown", (_e, id: string) => {
    shownTab = id;
    const t = tabs.get(id);
    if (t?.repo) void fetchRepo(t.repo, FETCH_ACTIVE_MS);
  });
}
