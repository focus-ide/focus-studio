// Closing a tab, and all of them at the quit: its AIs stop, its chat is written, its folder stays.
import { dialog } from "electron";
import * as fs from "fs";
import * as path from "path";
import { boardEdits } from "../board/board";
import { screenAsks } from "../chat/chatDelivery";
import { toldUpTo } from "../chat/chatReading";
import { dropTabState, keptNow, tabState, tabStates } from "../chat/chatState";
import { setQuitting, win } from "../core/appState";
import { inFolder, projectKey } from "../core/folders";
import { log } from "../core/log";
import { killTree, sleep } from "../core/processes";
import { tr } from "../core/strings";
import { dropCopyData, waitGone } from "../git/branchCopies";
import { consultsClosed, OUTSIDE } from "../experts/consults";
import { endOutside } from "../experts/outside";
import { giveOwnModel } from "../members/grokProgram";
import { toolsOver } from "../tools/toolCalls";
import { flowClosed } from "../flow/run";
import * as Versions from "../git/versions";
import { lastParts, treeCache } from "../git/gitPause";
import { autoStoppedAt } from "../members/autopause";
import { sessionExists } from "../members/claudeSessions";
import { stopMember } from "../members/memberLifecycle";
import { stopResult } from "../result/resultPage";
import { releaseServer, servers } from "../servers/servers";
import { savedTabs } from "../window/windowState";
import { copiesIn } from "./copiesIn";
import { tabOfFolder, homeEmpty } from "./earlierTabs";
import { tabFolders, homesRoot } from "./tabFolders";
import { titleOf } from "./tabTitle";
import { tabs } from "./tabs";
import { type LeftCopy, tidyCopy } from "./tidyCopy";

/** A closed tab: its chat is written now and leaves memory; nothing is deleted (the tab can be opened again). */
function forgetTab(id: string) {
  dropTabState(id);
  tabFolders.delete(id);
  screenAsks.delete(id);
  boardEdits.delete(id);
  for (const k of [...toldUpTo.keys(), ...autoStoppedAt.keys()]) if (k.startsWith(`${id}:`)) { toldUpTo.delete(k); autoStoppedAt.delete(k); }
}

/** The chat's last messages are on the disk before the tab goes. When they cannot be written (a full disk) the person hears so
 *  and may make room; it is their word to lose them. */
function keepChat(id: string, title: string) { while (!keptNow(id) && tryAgain(tr("main.chatNotSaved", { title }))) { /* once more */ } }
/** false: it is their word to lose it. */
const tryAgain = (message: string) => dialog.showMessageBoxSync({ type: "warning", buttons: [tr("main.tryAgain"), tr("main.closeUnsaved")], defaultId: 0, cancelId: 0, noLink: true, message, detail: tr("main.chatNotSavedWhy") }) !== 1;

/** Closing a tab: its AIs stop, its chat is written, its folder stays (it can be opened again). Branch copies in it go when
 *  they hold nothing uncommitted or unpushed; otherwise the person is asked. Those they keep that lie in its folder are returned.
 *  whole: its folder is about to be deleted, what lies in it is seen to there. */
export async function closeTab(id: string, atQuit = false, whole = false): Promise<LeftCopy[]> {
  const tab = tabs.get(id), left: LeftCopy[] = [];
  if (!tab) return left;
  flowClosed(id, atQuit, (title) => tryAgain(tr("flow.notKept", { title })));
  consultsClosed(id, atQuit);
  toolsOver(id);
  const pids = [...tab.members, ...(tab.workers ?? [])].flatMap(stopMember), talked = tab.members.some((m) => m.session && (m.kind !== "claude" || sessionExists(m.session, m.sub)));
  const empty = !atQuit && !talked && !!tabStates.get(id) && homeEmpty(tab.home, tabState(id));
  savedTabs.set(id, { key: id, home: tab.home, title: titleOf(tab), skin: tab.skin });
  stopResult(id);
  keepChat(id, titleOf(tab));
  Versions.forget(id); // an old version on view: its server goes (its folder at the tab's next opening)
  forgetTab(id);
  tabs.delete(id);
  lastParts.delete(id);
  treeCache.delete(id);
  const server = tab.starting ? undefined : releaseServer(tab.project, true); // one still starting lets its server go itself
  if (server?.proc.pid) pids.push(server.proc.pid);
  if (atQuit) return left;
  const copies = new Map((whole ? [] : copiesIn(tab.home)).map((d) => [projectKey(d), d]));
  if (tab.thin && !(whole && inFolder(tab.home, tab.project))) copies.set(projectKey(tab.project), tab.project);
  await waitGone(pids, 5000);
  await sleep(800); // let the server release file handles
  for (const d of copies.values()) if (![...tabs.values()].some((t) => inFolder(d, t.project))) { const kept = await tidyCopy(d); if (kept && inFolder(tab.home, d)) left.push(kept); }
  // a tab opened and left without a word leaves no folder behind
  if (empty && homeEmpty(tab.home, { msgs: [] }) && projectKey(path.dirname(tab.home)) === projectKey(homesRoot()) && !tabOfFolder(tab.home)) {
    try { fs.rmSync(tab.home, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }); dropCopyData(tab.home); log(`empty tab folder removed: ${tab.home}`); }
    catch (e) { log(`empty tab folder stays: ${e}`); }
  }
  return left;
}

export function cleanup() {
  setQuitting();
  for (const id of [...tabs.keys()]) void closeTab(id, true);
  endOutside();
  giveOwnModel();
  consultsClosed(OUTSIDE, true);
  for (const s of servers.values()) killTree(s.proc.pid);
}
