// The copies of branches a tab leaves behind: one whose work is all in git and pushed goes by itself, of any other the person decides. A tab's folder is not deleted over the head of a copy they keep.
import { dialog } from "electron";
import * as path from "path";
import { win } from "../core/appState";
import { inFolder, projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { commandIn } from "../git/commandsAt";
import { dropCopyData, ownCopy, removeCopyWithRetry, worktrees } from "../git/branchCopies";
import * as G from "../git/git";
import { withRepoLock } from "../git/repoLock";
import { copiesIn } from "./copiesIn";
import { tabs } from "./tabs";

/** A copy that stays, and the branch it is of. */
export interface LeftCopy { branch: string; dir: string }
/** Copies the person gave up, with what they held then: such a one goes with the folder of its tab without another question, unless something was done in it since. */
const givenUp = new Map<string, string>();
const printOf = async (dir: string) => { const all = await Promise.all([["rev-parse", "HEAD"], ["status", "--porcelain", "--untracked-files=all"]].map((x) => G.git(dir, x))); return all.map((x) => `${x.code} ${x.out}`).join("\n"); };

const workWords = (work: { dirty: boolean; unpushed: number }) => [work.dirty ? tr("main.uncommitted") : "", work.unpushed ? tr("main.unpushed", { n: work.unpushed }) : ""].filter(Boolean).join(", ");
/** The copies in a tab's folder whose work is not all committed and pushed, each with what it holds. */
export async function copiesWithWork(home: string): Promise<{ branch: string; what: string }[]> {
  const out: { branch: string; what: string }[] = [];
  for (const d of copiesIn(home)) {
    const what = workWords(await G.branchHasWork(d));
    if (what) out.push({ branch: (await G.currentBranch(d)) || path.basename(d), what });
  }
  return out;
}

/** A branch's copy no tab looks at any more: removed when its work is all in git and pushed; else the person decides. The copy, when they keep it. */
export async function tidyCopy(dir: string): Promise<LeftCopy | undefined> {
  try {
    const repo = (await worktrees(dir))[0]?.dir;
    if (!repo || projectKey(repo) === projectKey(dir) || !ownCopy(dir) || !(await G.isRepo(dir))) return undefined;
    const used = () => !!commandIn([dir]) || [...tabs.values()].some((t) => inFolder(dir, t.project));
    const left = await withRepoLock(repo, () => dropIdle(repo, dir, used)); // no move gives the copy to a tab meanwhile
    if (!left) return undefined;
    const r = await dialog.showMessageBox(win!, {
      type: "question", buttons: [tr("main.keepCopy"), tr("main.deleteCopy")], defaultId: 0, cancelId: 0,
      message: tr("main.branchHasWork", left), detail: tr("main.copyStays"),
    });
    if (r.response !== 1) return { branch: left.branch, dir };
    givenUp.set(projectKey(dir), await printOf(dir));
    await withRepoLock(repo, async () => {
      if (used() || (await G.currentBranch(dir)) !== left.branch) return; // it is another's by now
      await removeCopyWithRetry(repo, dir);
      dropCopyData(dir);
      log(`thin copy removed: ${dir}`);
    });
  } catch (e) { log(`thin copy stays: ${dir}: ${e}`); }
  return undefined;
}
/** Its commit is on a branch, here or on the server. */
const onBranch = async (dir: string) => { const held = await G.git(dir, ["for-each-ref", "--contains", "HEAD", "--count=1", "--format=%(refname)", "refs/heads", "refs/remotes"]); return held.code === 0 && !!held.out.trim(); };
/** The copy goes when nothing would be lost with it; what would is returned, for the person to decide. */
async function dropIdle(repo: string, dir: string, used: () => boolean): Promise<{ branch: string; what: string } | undefined> {
  const branch = await G.currentBranch(dir), st = await G.git(dir, ["status", "--porcelain", "--untracked-files=all"]);
  if (used() || st.code !== 0) return undefined; // git cannot say what is there: it stays
  if (!branch) { // left by a jump: its work went with the branch; a commit that no branch has keeps it
    if (st.out.trim() || !await onBranch(dir)) return undefined;
  } else {
    const what = workWords(await G.branchHasWork(dir));
    if (what) return { branch, what };
  }
  await removeCopyWithRetry(repo, dir);
  dropCopyData(dir);
  log(`thin copy removed: ${dir}`);
  return undefined;
}

/** The tab in this folder is to be deleted: the copies in it that stay, by the person's word. Nothing is taken away here: the others go to the Recycle Bin with the folder, with all that git does not know of too. (One of which git
 *  cannot say what it holds is asked about as well.) */
export async function copiesToKeep(home: string): Promise<LeftCopy[]> {
  const stay: LeftCopy[] = [];
  for (const d of copiesIn(home)) {
    const branch = await G.currentBranch(d).catch(() => ""), what = workWords(await G.branchHasWork(d)), sure = !!branch || await onBranch(d);
    if (!what && sure) { givenUp.delete(projectKey(d)); continue; }
    if (givenUp.get(projectKey(d)) === await printOf(d)) continue;
    const r = await dialog.showMessageBox(win!, { type: "question", buttons: [tr("main.keepCopy"), tr("main.deleteCopy")], defaultId: 0, cancelId: 0, message: branch && what ? tr("main.branchHasWork", { branch, what }) : tr("main.copyUnsure"), detail: d });
    if (r.response === 1) givenUp.set(projectKey(d), await printOf(d)); else stay.push({ branch: branch || path.basename(d), dir: d });
  }
  return stay;
}
/** ... whether it still is as it was when that was asked. */
export const sameCopies = async (home: string): Promise<boolean> => { for (const d of copiesIn(home)) if (givenUp.has(projectKey(d)) ? givenUp.get(projectKey(d)) !== await printOf(d) : !!workWords(await G.branchHasWork(d))) return false; return true; };
/** The projects of the copies in a folder: git forgets the copies once the folder is gone. */
export async function projectsOf(home: string): Promise<string[]> { const all = await Promise.all(copiesIn(home).map(async (d) => (await worktrees(d).catch(() => []))[0]?.dir)); return [...new Set(all.filter((x): x is string => !!x && !inFolder(home, x)))]; }
export async function forgetCopies(repos: string[]) { for (const r of repos) await withRepoLock(r, () => G.git(r, ["worktree", "prune"])).catch((e) => log(`copies of a deleted tab: ${r}: ${e}`)); }
