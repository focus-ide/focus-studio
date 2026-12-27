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
import { dropCopyData, ownCopy, removeCopyWithRetry, waitGone, worktrees } from "../git/branchCopies";
import { flowClosed } from "../flow/run";
import * as Versions from "../git/versions";
import * as G from "../git/git";
import { lastParts, treeCache } from "../git/gitPause";
import { withRepoLock } from "../git/repoLock";
import { autoStoppedAt } from "../members/autopause";
import { sessionExists } from "../members/claudeSessions";
import { stopMember } from "../members/memberLifecycle";
import { stopResult } from "../result/resultPage";
import { releaseServer, servers } from "../servers/servers";
import { savedTabs } from "../window/windowState";
import { copiesIn, tabOfFolder, homeEmpty } from "./earlierTabs";
import { tabFolders, homesRoot } from "./tabFolders";
import { titleOf } from "./tabTitle";
import { tabs } from "./tabs";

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
function keepChat(id: string, title: string) {
  while (!keptNow(id)) {
    const r = dialog.showMessageBoxSync({
      type: "warning", buttons: [tr("main.tryAgain"), tr("main.closeUnsaved")], defaultId: 0, cancelId: 0, noLink: true,
      message: tr("main.chatNotSaved", { title }), detail: tr("main.chatNotSavedWhy"),
    });
    if (r === 1) return;
  }
}

/** Closing a tab: its AIs stop, its chat is written, its folder stays (it can be opened again). Branch copies in it go when
 *  they hold nothing uncommitted or unpushed; otherwise the person is asked. */
export async function closeTab(id: string, atQuit = false) {
  const tab = tabs.get(id);
  if (!tab) return;
  flowClosed(id, atQuit);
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
  if (!tab.starting) releaseServer(tab.project, true); // one still starting lets its server go itself
  if (atQuit) return;
  const copies = new Map(copiesIn(tab.home).map((d) => [projectKey(d), d]));
  if (tab.thin) copies.set(projectKey(tab.project), tab.project);
  await waitGone(pids, 5000);
  await sleep(800); // let the server release file handles
  for (const d of copies.values()) if (![...tabs.values()].some((t) => inFolder(d, t.project))) await tidyCopy(d);
  // a tab opened and left without a word leaves no folder behind
  if (empty && homeEmpty(tab.home, { msgs: [] }) && projectKey(path.dirname(tab.home)) === projectKey(homesRoot()) && !tabOfFolder(tab.home)) {
    try { fs.rmSync(tab.home, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }); dropCopyData(tab.home); log(`empty tab folder removed: ${tab.home}`); }
    catch (e) { log(`empty tab folder stays: ${e}`); }
  }
}

/** A branch's copy no tab looks at any more: removed when its work is all in git and pushed; else the person decides. */
async function tidyCopy(dir: string) {
  try {
    const repo = (await worktrees(dir))[0]?.dir;
    if (!repo || projectKey(repo) === projectKey(dir) || !ownCopy(dir) || !(await G.isRepo(dir))) return;
    const used = () => [...tabs.values()].some((t) => inFolder(dir, t.project));
    const left = await withRepoLock(repo, () => dropIdle(repo, dir, used)); // no move gives the copy to a tab meanwhile
    if (!left) return;
    const r = await dialog.showMessageBox(win!, {
      type: "question", buttons: [tr("main.keepCopy"), tr("main.deleteCopy")], defaultId: 0, cancelId: 0,
      message: tr("main.branchHasWork", left), detail: tr("main.copyStays"),
    });
    if (r.response !== 1) return;
    await withRepoLock(repo, async () => {
      if (used() || (await G.currentBranch(dir)) !== left.branch) return; // it is another's by now
      await removeCopyWithRetry(repo, dir);
      dropCopyData(dir);
      log(`thin copy removed: ${dir}`);
    });
  } catch (e) { log(`thin copy stays: ${dir}: ${e}`); }
}
/** The copy goes when nothing would be lost with it; what would is returned, for the person to decide. */
async function dropIdle(repo: string, dir: string, used: () => boolean): Promise<{ branch: string; what: string } | undefined> {
  const branch = await G.currentBranch(dir), st = await G.git(dir, ["status", "--porcelain", "--untracked-files=all"]);
  if (used() || st.code !== 0) return undefined; // git cannot say what is there: it stays
  if (!branch) { // left by a jump: its work went with the branch; a commit that no branch has keeps it
    const held = await G.git(dir, ["for-each-ref", "--contains", "HEAD", "--count=1", "--format=%(refname)", "refs/heads", "refs/remotes"]);
    if (st.out.trim() || held.code !== 0 || !held.out.trim()) return undefined;
  } else {
    const work = await G.branchHasWork(dir);
    if (work.dirty || work.unpushed > 0)
      return { branch, what: [work.dirty ? tr("main.uncommitted") : "", work.unpushed ? tr("main.unpushed", { n: work.unpushed }) : ""].filter(Boolean).join(", ") };
  }
  await removeCopyWithRetry(repo, dir);
  dropCopyData(dir);
  log(`thin copy removed: ${dir}`);
  return undefined;
}

export function cleanup() {
  setQuitting();
  for (const id of [...tabs.keys()]) void closeTab(id, true);
  for (const s of servers.values()) killTree(s.proc.pid);
}
