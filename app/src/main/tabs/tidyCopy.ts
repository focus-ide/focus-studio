// The copies of branches a tab leaves behind: one whose work is all in git and pushed goes by itself, of any other the person decides. A tab's folder is not deleted over the head of a copy they keep.
import { dialog } from "electron";
import * as path from "path";
import { win } from "../core/appState";
import { inFolder, projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { dropCopyData, ownCopy, removeCopyWithRetry, worktrees } from "../git/branchCopies";
import * as G from "../git/git";
import { withRepoLock } from "../git/repoLock";
import { copiesIn } from "./copiesIn";
import { tabs } from "./tabs";

/** A copy that stays, and the branch it is of. */
export interface LeftCopy { branch: string; dir: string }
/** Copies the person gave up that could not be removed: they go with the folder of their tab without another question. */
const givenUp = new Set<string>();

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
    const used = () => [...tabs.values()].some((t) => inFolder(dir, t.project));
    const left = await withRepoLock(repo, () => dropIdle(repo, dir, used)); // no move gives the copy to a tab meanwhile
    if (!left) return undefined;
    const r = await dialog.showMessageBox(win!, {
      type: "question", buttons: [tr("main.keepCopy"), tr("main.deleteCopy")], defaultId: 0, cancelId: 0,
      message: tr("main.branchHasWork", left), detail: tr("main.copyStays"),
    });
    if (r.response !== 1) return { branch: left.branch, dir };
    givenUp.add(projectKey(dir));
    await withRepoLock(repo, async () => {
      if (used() || (await G.currentBranch(dir)) !== left.branch) return; // it is another's by now
      await removeCopyWithRetry(repo, dir);
      dropCopyData(dir);
      log(`thin copy removed: ${dir}`);
    });
  } catch (e) { log(`thin copy stays: ${dir}: ${e}`); }
  return undefined;
}
/** The copy goes when nothing would be lost with it; what would is returned, for the person to decide. */
async function dropIdle(repo: string, dir: string, used: () => boolean): Promise<{ branch: string; what: string } | undefined> {
  const branch = await G.currentBranch(dir), st = await G.git(dir, ["status", "--porcelain", "--untracked-files=all"]);
  if (used() || st.code !== 0) return undefined; // git cannot say what is there: it stays
  if (!branch) { // left by a jump: its work went with the branch; a commit that no branch has keeps it
    const held = await G.git(dir, ["for-each-ref", "--contains", "HEAD", "--count=1", "--format=%(refname)", "refs/heads", "refs/remotes"]);
    if (st.out.trim() || held.code !== 0 || !held.out.trim()) return undefined;
  } else {
    const what = workWords(await G.branchHasWork(dir));
    if (what) return { branch, what };
  }
  await removeCopyWithRetry(repo, dir);
  dropCopyData(dir);
  log(`thin copy removed: ${dir}`);
  return undefined;
}

/** The tab in this folder is to be deleted: the copies in it that stay, by the person's word. (One of which git cannot say what it holds is asked about too.) */
export async function copiesToKeep(home: string): Promise<LeftCopy[]> {
  const stay: LeftCopy[] = [];
  for (const d of copiesIn(home)) {
    const kept = await tidyCopy(d);
    if (kept) { stay.push(kept); continue; }
    if (givenUp.has(projectKey(d)) || !copiesIn(home).includes(d)) continue;
    const r = await dialog.showMessageBox(win!, { type: "question", buttons: [tr("main.keepCopy"), tr("main.deleteCopy")], defaultId: 0, cancelId: 0, message: tr("main.copyUnsure"), detail: d });
    if (r.response === 1) givenUp.add(projectKey(d)); else stay.push({ branch: (await G.currentBranch(d).catch(() => "")) || path.basename(d), dir: d });
  }
  return stay;
}
