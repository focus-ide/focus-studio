// Opening a tab: a new one, one of the last run, an earlier one from its folder, or one for a branch or a review.
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { FramesInfo, MemberKind, TabInfo } from "../../tabTypes";
import { postToChat } from "../chat/chatMessages";
import { tabState, saveMembers } from "../chat/chatState";
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log, mark } from "../core/log";
import { versionsOn, loadSettings, saveSettings } from "../core/settings";
import { tr } from "../core/strings";
import { tabOfBranch } from "../git/branchCopies";
import * as Versions from "../git/versions";
import * as G from "../git/git";
import { healLfs, lfsChecked } from "../git/lfsHeal";
import { tellCutMoves } from "../git/repoLock";
import { autoCheckAll } from "../members/autopause";
import { startMember } from "../members/memberLifecycle";
import { firstMembers } from "../members/memberNames";
import { ensureProject, skinOf } from "../projects/projects";
import { acquireServer, releaseServer } from "../servers/servers";
import { addRecent, homeOfSaved, savedTabs } from "../window/windowState";
import { closeTab } from "./closeTab";
import { tabOfFolder } from "./earlierTabs";
import { tabFolders, isTabFolder, newHome } from "./tabFolders";
import { placeFields, placeFor, placeWord, savePlace } from "./tabPlace";
import { titleOf } from "./tabTitle";
import { memberInfo, newMember, type Place, presentIn, type Tab, tabs } from "./tabs";

/** What the window asks for (one of): a kind of AI for an empty tab (kinds: several, for an AI's open_chat); a project, its branch or a review; a message from
 *  another tab; an earlier tab by its folder; a tab of the last run by its key; a folder (--project). */
interface CreateOpts {
  kind?: MemberKind; kinds?: MemberKind[]; message?: string; home?: string; restored?: boolean; key?: string; project?: string;
  repo?: string; branch?: string; newBranch?: boolean; parent?: string; review?: boolean; reviewBranch?: string;
}

let tabSeq = 0;

async function createTab(o: CreateOpts): Promise<TabInfo | { error: string }> {
  const up = o.restored && o.key ? tabs.get(o.key) : undefined;
  if (up) return tabInfo(up); // the window's page was loaded again
  const saved = o.restored && o.key ? savedTabs.get(o.key) : undefined;
  if (o.restored && !saved) return { error: tr("main.tabGone") };
  if (o.home && !isTabFolder(o.home)) return { error: tr("earlier.gone") };
  const repo = o.repo ? path.resolve(o.repo) : undefined, busy = repo && o.branch ? tabOfBranch(repo, o.branch) : undefined;
  if (busy) return { error: tr("main.branchOpen", { branch: o.branch!, title: titleOf(busy) }) };
  const parent = repo && o.branch && o.newBranch ? await G.createBranch(repo, o.branch, o.parent) : o.parent; // a bad name is reported right away
  const dir = saved ? homeOfSaved(saved) : o.home ? path.resolve(o.home) : newHome(), open = tabOfFolder(dir);
  if (open) return { error: tr("main.tabOpen", { title: titleOf(open) }) };
  // Stable key: the servers keep the tab's sheets under it, so a tab of the last run gets its map back.
  const id = saved && !tabs.has(saved.key) ? saved.key : `t${Date.now().toString(36)}${++tabSeq}`;
  tabFolders.set(id, dir);
  const st = tabState(id), last = loadSettings();
  if (!st.members) {
    st.members = firstMembers(o.kinds?.length ? o.kinds : [o.kind ?? last.lastKind ?? "claude"]);
    if (o.kind) saveSettings({ lastKind: o.kind });
  }
  const tab: Tab = { id, home: dir, project: dir, thin: false, port: 0, members: [], starting: true,
    skin: saved ? saved.skin ?? skinOf(repo ?? st.place?.repo) : last.lastSkin ?? skinOf(repo) };
  tab.members = st.members.map((i) => newMember(tab, i));
  tabs.set(id, tab);
  saveMembers(tab);
  if (versionsOn()) Versions.prepare(dir, tr); // its versions: a local git repository from the first moment (none without git)
  const folder = o.project ? path.resolve(o.project) : "";
  const want: Partial<Place> = repo
    ? { repo, ...(o.branch ? { branch: o.branch, parent } : o.review ? { review: true, reviewBranch: o.reviewBranch } : {}) }
    : folder ? (fs.existsSync(path.join(folder, ".git")) && fs.statSync(path.join(folder, ".git")).isDirectory() ? { repo: folder } : { project: folder })
    : st.place ?? {};
  // The window shows the tab at once; its folder, server and AIs come up in the background (all tabs in parallel).
  void prepareTab(tab, want, o);
  return tabInfo(tab);
}

async function prepareTab(tab: Tab, want: Partial<Place>, o: CreateOpts) {
  let lost = "";
  try { Object.assign(tab, placeFields(await placeFor(tab, want, !!o.newBranch))); }
  catch (e) {
    lost = e instanceof Error ? e.message : String(e);
    log(`tab ${tab.id}: its place is lost: ${lost}`);
    const repo = want.repo && fs.existsSync(want.repo) ? path.resolve(want.repo) : undefined; // the project itself is there
    Object.assign(tab, placeFields({ project: repo ?? tab.home, repo, thin: false }));
  }
  try { tab.port = (await acquireServer(tab.project)).port; }
  catch (e) {
    tab.serverError = e instanceof Error ? e.message : String(e);
    log(`tab ${tab.id}: ${tab.serverError}`);
  }
  tab.placed = true;
  tab.starting = false;
  if (!tabs.has(tab.id)) { if (tab.port) releaseServer(tab.project, true); return; } // closed while starting
  if (projectKey(tab.project) !== projectKey(tab.home)) addRecent(tab.repo ?? tab.project);
  if (tab.repo) ensureProject(tab.repo);
  if (!lost) savePlace(tab); // a place lost for now (a drive not connected) is tried again at the next opening
  mark(`tab ready ${tab.id}`);
  win?.webContents.send("tab-ready", tabInfo(tab));
  // A tab in the main folder: LFS pointers left there earlier get repaired (once per project per run of Focus).
  if (tab.repo && !tab.thin && tab.port && !lfsChecked.has(projectKey(tab.repo))) {
    lfsChecked.add(projectKey(tab.repo));
    void healLfs(tab.repo, tab);
  }
  void tellCutMoves(tab).catch((e) => log(`moves: ${e}`));
  if (lost) postToChat(tab.id, "focus", tr("main.placeLost", { why: lost, place: placeWord(tab) }), { quiet: true });
  if (o.message) postToChat(tab.id, "focus", o.message);
  if (o.review && !lost) postToChat(tab.id, "focus", tab.reviewBranch ? tr("main.reviewAsk", { branch: tab.reviewBranch }) : tr("main.reviewWhich"), { quiet: !tab.reviewBranch });
  for (const m of presentIn(tab)) if (m.want) startMember(m);
  autoCheckAll();
}

export const tabInfo = (t: Tab): TabInfo => ({
  id: t.id, home: t.home, project: t.project, title: titleOf(t), port: t.port, serverError: t.serverError,
  repo: t.repo, branch: t.branch, parent: t.parent, thin: t.thin, review: !!t.review, reviewBranch: t.reviewBranch,
  reviewRef: t.reviewRef, reviewBase: t.reviewBase, starting: !!t.starting, skin: t.skin ?? "", members: t.members.map(memberInfo),
});

export function registerTabIpc() {
  ipcMain.handle("create-tab", async (_e, o: CreateOpts) => {
    const opts = o && typeof o === "object" ? o : {};
    mark(`create tab ${opts.key ?? opts.branch ?? ""}`);
    log(`create tab: ${opts.key ?? opts.home ?? opts.repo ?? opts.project ?? "new"} ${opts.branch ?? ""}`);
    try { return await createTab(opts); }
    catch (e) {
      log(`create tab failed: ${e}`);
      return { error: String(e instanceof Error ? e.message : e) };
    }
  });
  ipcMain.handle("close-tab", (_e, id: string) => closeTab(id));
  // Right click on a tab -> the skin of this tab alone; the next new tab takes it too.
  ipcMain.handle("tab-set-skin", (_e, tabId: string, skin: string | null) => {
    const t = tabs.get(tabId);
    if (!t) return {};
    t.skin = skin || "";
    saveSettings({ lastSkin: t.skin });
    return { [tabId]: t.skin };
  });
  ipcMain.on("tab-frames", (_e, id: string, frames: FramesInfo) => {
    const t = tabs.get(String(id));
    if (t && frames && Array.isArray(frames.frames)) t.frames = frames;
  });
}
