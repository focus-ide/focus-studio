// Opening a tab: a new one, one of the last run, an earlier one from its folder.
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { AiPick, FramesInfo, MemberKind, TabInfo } from "../../tabTypes";
import { alarmsOpened } from "../chat/alarms";
import { postToChat } from "../chat/chatMessages";
import { tabState, saveMembers } from "../chat/chatState";
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log, mark } from "../core/log";
import { versionsOn, loadSettings, saveSettings } from "../core/settings";
import { tr } from "../core/strings";
import { wakeConsults } from "../experts/consults";
import { wakeRuns } from "../flow/run";
import * as Versions from "../git/versions";
import { healLfs, lfsChecked } from "../git/lfsHeal";
import { tellCutMoves } from "../git/cutMoves";
import { autoCheckAll } from "../members/autopause";
import { pickFor, startMember } from "../members/memberLifecycle";
import { firstMembers } from "../members/memberNames";
import { lastPick, noteLast, subGone } from "../members/subscriptions";
import { ensureProject, skinOf } from "../projects/projects";
import { acquireServer, releaseServer } from "../servers/servers";
import { addRecent, homeOfSaved, savedTabs } from "../window/windowState";
import { closeTab } from "./closeTab";
import { onTheMove, tabOfFolder } from "./earlierTabs";
import { tabFolders, isTabFolder, newHome } from "./tabFolders";
import { placeFields, placeFor, placeWord, savePlace } from "./tabPlace";
import { titleOf } from "./tabTitle";
import { beginWith, templateLine } from "./templates";
import { memberInfo, newMember, type Place, presentIn, type Tab, tabs } from "./tabs";

/** What the window asks for (one of): the AIs of an empty tab (one: kind and sub); a message from another tab, in its project
 *  (kinds: the AIs the sender, by, wants for it); a template by its name ("": a new one is to be made, in an empty tab without AIs); an earlier tab by its folder; a tab of the last run by its key; a folder (--project). */
interface CreateOpts {
  kind?: MemberKind; sub?: string; ais?: AiPick[]; kinds?: MemberKind[]; by?: { tab: string; ai: string }; message?: string; home?: string; restored?: boolean; key?: string; project?: string; repo?: string; template?: string;
}

let tabSeq = 0;

async function createTab(o: CreateOpts): Promise<TabInfo | { error: string }> {
  const up = o.restored && o.key ? tabs.get(o.key) : undefined;
  if (up) return tabInfo(up); // the window's page was loaded again
  const saved = o.restored && o.key ? savedTabs.get(o.key) : undefined;
  if (o.restored && !saved) return { error: tr("main.tabGone") };
  if (o.home && !isTabFolder(o.home)) return { error: tr("earlier.gone") };
  const repo = o.repo ? path.resolve(o.repo) : undefined;
  if ([saved?.home, o.home, repo, o.project].some((d) => d && onTheMove(d))) return { error: tr("earlier.moving") };
  const dir = saved ? homeOfSaved(saved) : o.home ? path.resolve(o.home) : newHome(), open = tabOfFolder(dir);
  if (open) return { error: tr("main.tabOpen", { title: titleOf(open) }) };
  // Stable key: the servers keep the tab's sheets under it, so a tab of the last run gets its map back.
  const id = saved && !tabs.has(saved.key) ? saved.key : `t${Date.now().toString(36)}${++tabSeq}`;
  tabFolders.set(id, dir);
  const st = tabState(id), last = loadSettings();
  const begun = o.template === undefined ? undefined : beginWith(o.template, st, dir);
  if (!st.members) {
    const ais = o.ais?.length ? o.ais : o.kinds?.length ? o.kinds.map((k) => pickFor(k, o.by?.tab, o.by?.ai))
      : o.kind ? [{ kind: o.kind, sub: o.sub }] : begun ?? [lastPick(last.lastKind ?? "claude")];
    st.members = firstMembers(ais.map((x) => (subGone(x) ? { kind: x.kind } : x)));
    if (o.kind) noteLast(st.members[0]);
  }
  const tab: Tab = { id, home: dir, project: dir, thin: false, port: 0, members: [], starting: true, ...(saved ? { restored: true } : {}),
    skin: saved ? saved.skin ?? skinOf(repo ?? st.place?.repo) : last.lastSkin ?? skinOf(repo) };
  tab.members = st.members.map((i) => newMember(tab, i));
  tabs.set(id, tab);
  saveMembers(tab);
  if (versionsOn()) Versions.prepare(dir, tr); // its versions: a local git repository from the first moment (none without git)
  const folder = o.project ? path.resolve(o.project) : "";
  const want: Partial<Place> = repo ? { repo }
    : folder ? (fs.existsSync(path.join(folder, ".git")) && fs.statSync(path.join(folder, ".git")).isDirectory() ? { repo: folder } : { project: folder })
    : st.place ?? {};
  // The window shows the tab at once; its folder, server and AIs come up in the background (all tabs in parallel).
  void prepareTab(tab, want, o);
  return tabInfo(tab);
}

async function prepareTab(tab: Tab, want: Partial<Place>, o: CreateOpts) {
  let lost = "";
  try { Object.assign(tab, placeFields(await placeFor(tab, want))); }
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
  if (want.branch && want.thin === false && tab.thin) // it was in the main folder when Focus closed
    postToChat(tab.id, "focus", tr("main.switchedOut", { branch: want.branch, path: tab.project }), { quiet: true });
  if (lost) postToChat(tab.id, "focus", tr("main.placeLost", { why: lost.replace(/\.$/, ""), place: placeWord(tab) }), { quiet: true });
  if (o.template !== undefined) postToChat(tab.id, "focus", templateLine(tabState(tab.id)), { quiet: true });
  if (o.message) postToChat(tab.id, "focus", o.message);
  for (const m of presentIn(tab)) if (m.want) startMember(m);
  autoCheckAll();
  alarmsOpened(tab);
  void wakeRuns(tab);
  wakeConsults(tab);
}

export const tabInfo = (t: Tab): TabInfo => ({
  id: t.id, home: t.home, project: t.project, title: titleOf(t), port: t.port, serverError: t.serverError,
  repo: t.repo, branch: t.branch, parent: t.parent, thin: t.thin, review: !!t.review, reviewBranch: t.reviewBranch,
  reviewRef: t.reviewRef, reviewBase: t.reviewBase, starting: !!t.starting, skin: t.skin ?? "", members: t.members.map(memberInfo),
});

export function registerTabIpc() {
  ipcMain.handle("create-tab", async (_e, o: CreateOpts) => {
    const opts = o && typeof o === "object" ? o : {};
    mark(`create tab ${opts.key ?? ""}`);
    log(`create tab: ${opts.key ?? opts.home ?? opts.repo ?? opts.project ?? "new"}`);
    try { return await createTab(opts); }
    catch (e) {
      log(`create tab failed: ${e}`);
      return { error: String(e instanceof Error ? e.message : e) };
    }
  });
  ipcMain.handle("close-tab", (_e, id: string, whole?: boolean) => closeTab(id, false, whole === true));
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
