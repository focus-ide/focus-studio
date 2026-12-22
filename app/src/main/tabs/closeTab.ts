// Closing a tab, and all of them at the quit: its AIs stop, its chat is written, its folder stays.
import { dialog } from "electron";
import * as fs from "fs";
import * as path from "path";
import { duoBoardEdits } from "../board/board";
import { duoAsks } from "../chat/chatDelivery";
import { duoTold } from "../chat/chatReading";
import { duoSaveTimers, duoState, duoStates, duoUnreadable, duoWrite } from "../chat/chatState";
import { setQuitting, win } from "../core/appState";
import { inFolder, projectKey } from "../core/folders";
import { log } from "../core/log";
import { killTree, sleep } from "../core/processes";
import { tr } from "../core/strings";
import { dropCopyData, removeCopyWithRetry, waitGone, worktrees } from "../git/branchCopies";
import * as DG from "../git/duoGit";
import * as G from "../git/git";
import { lastParts, treeCache } from "../git/gitPause";
import { withRepoLock } from "../git/repoLock";
import { autoStoppedAt } from "../members/autopause";
import { sessionExists } from "../members/claudeSessions";
import { stopMember } from "../members/memberLifecycle";
import { duoResultStop } from "../result/resultPage";
import { releaseServer, servers } from "../servers/servers";
import { savedTabs } from "../window/windowState";
import { copiesIn, duoTabOf, homeEmpty } from "./earlierTabs";
import { duoDirs, homesRoot } from "./tabFolders";
import { titleOf } from "./tabTitle";
import { tabs } from "./tabs";

/** A closed tab: its chat is written now and leaves memory; nothing is deleted (the tab can be opened again). */
function duoForget(id: string) {
  if (duoSaveTimers.has(id)) { clearTimeout(duoSaveTimers.get(id)); duoSaveTimers.delete(id); duoWrite(id); }
  duoStates.delete(id);
  duoDirs.delete(id);
  duoAsks.delete(id);
  duoBoardEdits.delete(id);
  duoUnreadable.delete(id);
  for (const k of [...duoTold.keys(), ...autoStoppedAt.keys()]) if (k.startsWith(`${id}:`)) { duoTold.delete(k); autoStoppedAt.delete(k); }
}

/** Closing a tab: its AIs stop, its chat is written, its folder stays (it can be opened again). Branch copies in it go when
 *  they hold nothing uncommitted or unpushed; otherwise the person is asked. */
export async function closeTab(id: string, atQuit = false) {
  const tab = tabs.get(id);
  if (!tab) return;
  const pids = tab.members.flatMap(stopMember), talked = tab.members.some((m) => m.session && (m.kind === "codex" || sessionExists(m.session)));
  const empty = !atQuit && !talked && !!duoStates.get(id) && homeEmpty(tab.home, duoState(id));
  savedTabs.set(id, { key: id, home: tab.home, title: titleOf(tab), skin: tab.skin });
  duoResultStop(id);
  DG.forget(id); // an old version on view: its server goes (its folder at the tab's next opening)
  duoForget(id);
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
  if (empty && homeEmpty(tab.home, { msgs: [] }) && projectKey(path.dirname(tab.home)) === projectKey(homesRoot()) && !duoTabOf(tab.home)) {
    try { fs.rmSync(tab.home, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }); dropCopyData(tab.home); log(`empty tab folder removed: ${tab.home}`); }
    catch (e) { log(`empty tab folder stays: ${e}`); }
  }
}

/** A branch's copy no tab looks at any more: removed when its work is all in git and pushed; else the person decides. */
async function tidyCopy(dir: string) {
  try {
    const repo = (await worktrees(dir))[0]?.dir;
    if (!repo || projectKey(repo) === projectKey(dir) || !(await G.isRepo(dir))) return;
    const branch = await G.currentBranch(dir), st = await G.git(dir, ["status", "--porcelain", "--untracked-files=all"]);
    if (st.code !== 0) return; // git cannot say what is there: it stays
    if (!branch) { // detached by a jump: its work went with the branch; a commit that no branch has keeps it
      const held = await G.git(dir, ["for-each-ref", "--contains", "HEAD", "--count=1", "--format=%(refname)", "refs/heads", "refs/remotes"]);
      if (st.out.trim() || held.code !== 0 || !held.out.trim()) return;
    } else {
      const work = await G.branchHasWork(dir);
      if (work.dirty || work.unpushed > 0) {
        const what = [work.dirty ? tr("main.uncommitted") : "", work.unpushed ? tr("main.unpushed", { n: work.unpushed }) : ""].filter(Boolean).join(", ");
        const r = await dialog.showMessageBox(win!, {
          type: "question", buttons: [tr("main.keepCopy"), tr("main.deleteCopy")], defaultId: 0, cancelId: 0,
          message: tr("main.branchHasWork", { branch, what }), detail: tr("main.copyStays"),
        });
        if (r.response !== 1 || [...tabs.values()].some((t) => inFolder(dir, t.project))) return;
      }
    }
    await withRepoLock(repo, () => removeCopyWithRetry(repo, dir));
    dropCopyData(dir);
    log(`thin copy removed: ${dir}`);
  } catch (e) { log(`thin copy stays: ${dir}: ${e}`); }
}

export function cleanup() {
  setQuitting();
  for (const id of [...tabs.keys()]) void closeTab(id, true);
  for (const s of servers.values()) killTree(s.proc.pid);
}
