// The copies of branches a tab leaves behind: one whose work is all in git and pushed goes by itself, of any other the person decides. A tab's folder is not deleted over the head of a copy they keep.
import { dialog } from "electron";
import * as fs from "fs";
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
import { toBin } from "./toBin";

/** A copy that stays, and the branch it is of. */
export interface LeftCopy { branch: string; dir: string }
/** What a copy holds at a moment that git has nowhere else: its commit, the files that are changed or new, with the time of each. */
async function printOf(dir: string): Promise<string> {
  const [head, st] = await Promise.all([["rev-parse", "HEAD"], ["status", "--porcelain", "-z", "--untracked-files=all"]].map((x) => G.git(dir, x)));
  return [head.code, head.out, st.code, ...st.out.split("\0").map((x) => { const s = fs.statSync(path.join(dir, x.slice(3)), { throwIfNoEntry: false }); return `${x} ${s?.size} ${s?.mtimeMs}`; })].join("\n");
}
/** A copy goes: to the Recycle Bin whole when anything lies in it that git has nowhere else, changed, new, or left alone by its word (a draft, a build); for good only when nothing does. */
async function takeAway(repo: string, dir: string) {
  const all = await G.git(dir, ["status", "--porcelain", "--ignored"]), bin = all.code !== 0 || !!all.out.trim();
  if (bin) { await toBin(dir); await G.git(repo, ["worktree", "prune"]); } else await removeCopyWithRetry(repo, dir);
  dropCopyData(dir);
  log(`thin copy ${bin ? "moved to the Recycle Bin" : "removed"}: ${dir}`);
}

const workWords = (work: { dirty: boolean; unpushed: number }) => [work.dirty ? tr("main.uncommitted") : "", work.unpushed ? tr("main.unpushed", { n: work.unpushed }) : ""].filter(Boolean).join(", ");
/** What the person decides about a copy upon: which files git has nowhere else, and what each of the buttons does. */
async function askCopy(dir: string, message: string, keep: string, drop: string): Promise<boolean> {
  const st = await G.git(dir, ["-c", "core.quotepath=off", "status", "--porcelain", "--untracked-files=all"]), files = st.out.split(/\r?\n/).filter(Boolean).map((x) => x.slice(3).replace(/^.* -> /, "").replace(/^"|"$/g, ""));
  const list = !files.length ? "" : files.length > FILES ? tr("main.copyFilesMore", { list: files.slice(0, FILES).join(", "), n: files.length - FILES }) : tr("main.copyFiles", { list: files.join(", ") });
  const r = await dialog.showMessageBox(win!, { type: "question", buttons: [tr("main.keepCopy"), tr("main.deleteCopy")], defaultId: 0, cancelId: 0, noLink: true, message, detail: [list, `${tr(keep)}\n${tr(drop)}`, dir].filter(Boolean).join("\n\n") });
  return r.response === 1;
}
/** So many files are named. */
const FILES = 5;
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
    const was = await printOf(dir);
    if (!await askCopy(dir, tr("main.branchHasWork", left), "main.keepStays", "main.dropBin")) return { branch: left.branch, dir };
    if (await printOf(dir) !== was) return tidyCopy(dir); // (something was written into it while they thought)
    await withRepoLock(repo, async () => {
      if (used() || (await G.currentBranch(dir)) !== left.branch) return; // it is another's by now
      await takeAway(repo, dir);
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
  await takeAway(repo, dir);
  return undefined;
}

/** What the person gave up in a folder that is about to be deleted: each copy as it was when they were asked. */
const given = new Map<string, string>();
/** The tab in this folder is to be deleted: the copy in it that stays by the person's word, and the tab with it. Asked before the tab is closed, and once more before the folder goes: then only about what has changed since.
 *  Nothing is taken away here: the copies go to the Recycle Bin with the folder, with all that git does not know of too. (One of which git cannot say what it holds is asked about as well.) */
export async function copyToKeep(home: string): Promise<LeftCopy | undefined> {
  for (let asked = true; asked;) {
    asked = false;
    for (const d of copiesIn(home)) {
      const print = await printOf(d);
      if (given.get(d) === print) continue;
      const branch = await G.currentBranch(d).catch(() => ""), what = workWords(await G.branchHasWork(d)), sure = !!branch || await onBranch(d);
      if (what || !sure) {
        asked = true;
        if (!await askCopy(d, branch && what ? tr("main.branchHasWork", { branch, what }) : tr("main.copyUnsure"), "main.keepTab", "main.dropTab")) { forgetGiven(home); return { branch: branch || path.basename(d), dir: d }; }
      }
      given.set(d, print);
    }
  }
  return undefined;
}
/** A yes holds for one time. */
export function forgetGiven(home: string) { for (const d of [...given.keys()]) if (inFolder(home, d)) given.delete(d); }
/** The projects of the copies in a folder: git forgets the copies once the folder is gone. */
export async function projectsOf(home: string): Promise<string[]> { const all = await Promise.all(copiesIn(home).map(async (d) => (await worktrees(d).catch(() => []))[0]?.dir)); return [...new Set(all.filter((x): x is string => !!x && !inFolder(home, x)))]; }
export async function forgetCopies(repos: string[]) { for (const r of repos) await withRepoLock(r, () => G.git(r, ["worktree", "prune"])).catch((e) => log(`copies of a deleted tab: ${r}: ${e}`)); }
