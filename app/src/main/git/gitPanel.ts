// The git panel: a branch's files and commits, and the actions on whole files, commit, push.
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { type Tab, tabOf, tabs } from "../tabs/tabs";
import { healCopy } from "./branchCopies";
import * as G from "./git";
import { gitPausedFor, gitReading, lastParts, repoOf, treeCache, withGitPaused } from "./gitPause";
import { withRepoLock } from "./repoLock";

/** A write of the panel waits for a move of branches to end. What the person saw and clicked was one branch in one folder: with
 *  another there after it nothing is done (the answer, as every other: why not, or undefined). */
async function writing(t: Tab, fn: (dir: string) => Promise<string | undefined>): Promise<string | undefined> {
  const dir = t.project, on = await G.currentBranch(dir);
  try {
    return await withRepoLock(repoOf(t), () => withGitPaused(repoOf(t), async () =>
      (t.project !== dir || (await G.currentBranch(dir)) !== on ? tr("main.panelMoved") : fn(dir))));
  } catch (e) { return errText(e); }
}
const errText = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^git [^:]*: /, "");

// A usual tick: one `git status` + one for-each-ref; the tree is rebuilt only when a tip it depends on moved.
const branchFilesOf = async (t: Tab, id: string) => {
  const st = await G.workStatus(t.project);
  if (!st && !(await G.isRepo(t.project))) return { committed: [], staged: [], unstaged: [], error: tr("main.notInGit") };
  const b = t.branch ?? st?.head;
  let k = t.parent ? await G.treeKey(t.project, t.parent, b) : undefined;
  // A saved parent can be missing (e.g. origin/master in a project without a remote): fall back to the real base.
  if (!t.parent || !k?.parentOk) {
    t.parent = await G.parentRef(t.repo ?? t.project);
    k = await G.treeKey(t.project, t.parent, b);
  }
  let cache = treeCache.get(id);
  if (!cache) treeCache.set(id, (cache = {}));
  // The branch moved and the copy shows staged changes: maybe a commit made in another folder left its index behind.
  let st2 = st;
  if (t.thin && t.branch && st?.staged.length && cache.key && cache.key !== k.key) {
    await healCopy(t.project, t.branch);
    st2 = (await G.workStatus(t.project)) ?? st;
  }
  const r = await G.branchParts(t.project, t.parent, t.branch ?? st2?.head, st2, k.key, cache);
  // The main folder may have been switched to this branch outside Focus (by Claude, SourceTree...): no jump then.
  if (t.thin && t.repo && t.branch) r.mainHere = (await G.mainHeadBranch(t.repo)) === t.branch;
  if (process.env.FOCUS_LOG) log(`branch files [${id}]: ${r.tree.rows.length}/${r.staged.length}/${r.unstaged.length}`);
  return r;
};

const fileAction = async (dir: string, action: string, section: string, files: G.FileEntry[]) => {
  const paths = files.map((f) => f.path);
  if (!paths.length) return undefined;
  // Thousands of files do not fit one command line (Windows: 32K): run in chunks.
  const each = async (args: string[], ps: string[]) => {
    let out = "";
    for (let i = 0; i < ps.length; i += 150) out += await G.gitOk(dir, [...args, ...ps.slice(i, i + 150)]);
    return out;
  };
  if (action === "stage") await each(["add", "-A", "--"], paths);
  else if (action === "unstage") {
    const head = await G.git(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]);
    if (head.code === 0) await each(["reset", "-q", "HEAD", "--"], [...paths, ...files.flatMap((f) => f.from && f.status === "R" ? [f.from] : [])]);
    else await each(["rm", "-q", "--cached", "--"], paths); // no commits yet
  } else if (action === "revert" && section === "staged") {
    // a renamed file goes, the one it was comes back; a copy is a new file
    const isNew = (f: G.FileEntry) => f.status === "A" || (!!f.from && (f.status === "R" || f.status === "C"));
    const added = files.filter(isNew).map((f) => f.path);
    const rest = [...files.filter((f) => !isNew(f)).map((f) => f.path), ...files.flatMap((f) => f.from && f.status === "R" ? [f.from] : [])];
    if (added.length) await each(["rm", "-q", "-f", "--"], added);
    if (rest.length) await each(["checkout", "HEAD", "--"], rest);
  } else if (action === "revert" && section === "unstaged") {
    const fresh = files.filter((f) => f.status === "?");
    const tracked = files.filter((f) => f.status !== "?").map((f) => f.path);
    const known = new Set(fresh.length ? (await each(["ls-files", "-z", "--"], fresh.map((f) => f.path))).split("\0") : []); // added to git since: not a new file any more
    for (const f of fresh) if (!known.has(f.path)) fs.rmSync(path.join(dir, f.path), { force: true });
    if (tracked.length) await each(["checkout", "--"], tracked);
  }
  return undefined;
};

export function registerGitPanelIpc() {
  ipcMain.handle("branch-files", async (_e, id: string) => {
    const t = tabOf(id);
    // Still coming up (not in its project's folder yet), or a git write of this project is running (jump, commit...):
    // the panel keeps its last state, git is not touched.
    if (t.starting || gitPausedFor(t)) return lastParts.get(id);
    const key = projectKey(repoOf(t));
    gitReading.set(key, (gitReading.get(key) ?? 0) + 1);
    try {
      const r = await branchFilesOf(t, id);
      lastParts.set(id, r);
      return r;
    } finally { gitReading.set(key, (gitReading.get(key) ?? 1) - 1); }
  });
  // Part "Changes": files of a commit (against its first parent) or of a line's whole range, with +/- counts.
  ipcMain.handle("range-files", async (_e, id: string, rev: string, baseRev: string) => {
    const t = tabOf(id);
    if (t.starting || gitPausedFor(t)) return undefined; // asked again by the panel
    try { return await G.rangeFiles(t.project, rev, baseRev); } catch (e) { return { error: errText(e) }; }
  });
  // A file of "Changes": its hunks between baseRev and rev (for the view's diff window).
  ipcMain.handle("range-diff", async (_e, id: string, rev: string, baseRev: string, file: string) => {
    const t = tabOf(id);
    try { return await G.rangeDiff(t.project, rev, baseRev, file); } catch (e) { return { error: errText(e) }; }
  });
  // Hover popup of a file row: the row's diff as text ("" = nothing to show).
  ipcMain.handle("file-diff", async (_e, id: string, file: string, kind: string, rev?: string, baseRev?: string, untracked?: boolean) => {
    const t = tabs.get(id);
    if (!t || gitPausedFor(t) || typeof file !== "string" || /^-/.test(file) || /^-/.test(rev ?? "") || /^-/.test(baseRev ?? "")) return "";
    if (kind !== "unstaged" && kind !== "staged" && kind !== "range") return "";
    try { return await G.fileDiff(t.project, file, kind, rev ?? "", baseRev ?? "", !!untracked); } catch { return ""; }
  });
  /**
   * Whole-file actions. Revert is a real revert everywhere: staged -> file back to the last commit (index and working
   * copy), a newly added file is deleted; unstaged -> back to the index, a new (untracked) file is deleted.
   */
  ipcMain.handle("file-action", async (_e, id: string, action: string, section: string, files: G.FileEntry[]) => {
    const t = tabOf(id);
    return writing(t, (dir) => fileAction(dir, action, section, files));
  });
  ipcMain.handle("git-commit", async (_e, id: string, message: string) => {
    const t = tabOf(id);
    if (!message.trim()) return tr("main.noCommitMsg");
    return writing(t, async (dir) => {
      if ((await G.git(dir, ["diff", "--cached", "--quiet"])).code === 0) return tr("main.nothingStaged");
      await G.gitOk(dir, ["commit", "-q", "-F", "-"], undefined, message);
      return undefined;
    });
  });
  ipcMain.handle("git-push", async (_e, id: string) => {
    const t = tabOf(id);
    try {
      const up = await G.git(t.project, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
      const at = await G.currentBranch(t.project), br = t.branch ?? at;
      if (br && br !== at) await G.gitOk(t.project, ["push", "origin", `refs/heads/${br}:refs/heads/${br}`]); // the folder is on another one now: the tab's branch goes
      else if (up.code === 0) await G.gitOk(t.project, ["push"]);
      else await G.gitOk(t.project, ["push", "-u", "origin", br ?? "HEAD"]);
      return undefined;
    } catch (e) { return errText(e); }
  });
}
