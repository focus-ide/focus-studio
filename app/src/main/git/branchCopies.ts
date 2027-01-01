// Thin copies of branches (git worktrees): made, reused, healed, removed; a new one takes over the main folder's code index.
import * as fs from "fs";
import * as path from "path";
import { isWin } from "../core/env";
import { inFolder, projectKey } from "../core/folders";
import { log } from "../core/log";
import { home, sleep } from "../core/processes";
import { tr } from "../core/strings";
import { projectName } from "../projects/projects";
import { workRoot } from "../projects/workFolder";
import { homeDirs } from "../tabs/tabFolders";
import { titleOf } from "../tabs/tabTitle";
import { type Tab, tabs } from "../tabs/tabs";
import * as Versions from "./versions";
import { wayStep } from "./branchWay";
import * as G from "./git";
import { commitAt, commonOf, gitDirAt, worktreesAt } from "./gitFiles";
import { between, type Change, gitDirOf, giveUp, type HeldFolder, HeldFiles, type Kept, KEPT, layState, openPaths, putAway, readAgain, readState, showStaged, there, together, type WorkState } from "./workState";

/** Focus made this copy: one of the person's own is not Focus's to empty or delete. (Those of a time before the mark lie in a
 *  tab's folder or in Focus's work folder.) */
export function ownCopy(dir: string): boolean {
  try { const at = /^gitdir: (.+?)\s*$/m.exec(fs.readFileSync(path.join(dir, ".git"), "utf8"))?.[1]; if (at && fs.existsSync(path.join(path.resolve(dir, at), G.COPY_MARK))) return true; } catch { /* no copy */ }
  return inFolder(workRoot(), dir) || homeDirs().some((h) => inFolder(h.dir, dir));
}

/** A copy's code index cache (projects/<name>-<hash>/) goes with the copy, or the caches pile up. */
export function dropCopyData(dir: string) {
  try { fs.rmSync(serverDataDir(dir), { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }); } catch (e) { log(`copy data not removed: ${e}`); }
}

/** Same folder the C# server uses for a project's data (FocusPaths in server/IndexCache.cs.ProjectDataDir). */
function serverDataDir(folder: string): string {
  const full = path.resolve(folder).replace(/[\\/]+$/, "");
  const hash = require("crypto").createHash("sha1").update(full.toLowerCase(), "utf8").digest("hex").slice(0, 8);
  const root = isWin ? path.join(process.env.APPDATA ?? path.join(home, "AppData", "Roaming"), "Focus") : path.join(home, ".config", "Focus");
  return path.join(root, "projects", `${path.basename(full)}-${hash}`);
}

/**
 * New thin copy reuses the main folder's code index: files git knows to be identical get the main folder's
 * write times, so the server's cache check re-indexes only the differences.
 */
async function seedIndex(repo: string, copy: string, branch: string) {
  try {
    if (!fs.existsSync(path.join(serverDataDir(repo), "index.bin"))) return;
    const differ = new Set<string>();
    const d1 = await G.git(repo, ["diff", "--name-only", "HEAD", branch]);
    const d2 = await G.git(repo, ["status", "--porcelain", "--untracked-files=no"]);
    for (const l of d1.out.split(/\r?\n/)) if (l) differ.add(l);
    for (const l of d2.out.split(/\r?\n/)) if (l.length > 3) differ.add(l.slice(3).replace(/^"|"$/g, ""));
    // what the copy really has ("S" = an asset not checked out), many at a time, the window goes on meanwhile
    const files = (await G.git(copy, ["ls-files", "-z", "-t"])).out.split("\0").filter((l) => l && l[0] !== "S").map((l) => l.slice(2)).filter((f) => !differ.has(f));
    for (let i = 0; i < files.length; i += 64) await Promise.all(files.slice(i, i + 64).map(async (rel) => {
      try {
        const st = await fs.promises.stat(path.join(repo, rel));
        await fs.promises.utimes(path.join(copy, rel), st.atime, st.mtime);
      } catch { /* not there */ }
    }));
    await G.git(copy, ["update-index", "-q", "--refresh"]); // git takes the new times in, else every status reads all files again
    const dd = serverDataDir(copy);
    fs.mkdirSync(dd, { recursive: true });
    fs.writeFileSync(path.join(dd, "seed.txt"), path.resolve(repo));
  } catch (e) { log(`index seed failed: ${e}`); }
}

/** A project's worktrees: the main folder first, then the branches' copies ("" = detached, no branch). */
export async function worktrees(repo: string): Promise<{ dir: string; branch: string }[]> {
  return worktreesAt(repo) ?? (await G.git(repo, ["worktree", "list", "--porcelain"])).out.split(/\r?\n\r?\n/).flatMap((b) => {
    const dir = /^worktree (.+)$/m.exec(b)?.[1];
    return dir ? [{ dir: path.resolve(dir), branch: /^branch refs\/heads\/(.+)$/m.exec(b)?.[1] ?? "" }] : [];
  });
}

/**
 * The copy of a branch: the one that holds it wherever it lies, else an idle copy it had before (detached, clean, no tab
 * looks there), else a new place inside the tab's own folder.
 */
export const copyDirFor = async (t: Tab, repo: string, branch: string) => (await findCopy(t, repo, branch)).dir;
/** clean: it is there, and was looked at (thin: that, too). */
export async function findCopy(t: Tab, repo: string, branch: string): Promise<{ dir: string; clean?: boolean; thin?: boolean }> {
  const base = `${G.sanitize(projectName(repo))}-${G.sanitize(branch)}`, low = base.toLowerCase();
  const list = (await worktrees(repo)).filter((w) => projectKey(w.dir) !== projectKey(repo) && fs.existsSync(w.dir));
  const held = list.find((w) => w.branch === branch);
  if (held) return { dir: held.dir };
  for (const w of list) {
    if (w.branch || path.basename(w.dir).toLowerCase().replace(/~\d+$/, "") !== low || !ownCopy(w.dir)) continue;
    if ([...tabs.values()].some((o) => o !== t && inFolder(w.dir, o.project))) continue;
    const [dirty, thin] = await Promise.all([G.isDirty(w.dir), G.isThinCopy(w.dir)]);
    if (!dirty) return { dir: w.dir, clean: true, thin };
  }
  for (let i = 1; ; i++) {
    const d = path.join(t.home, i === 1 ? base : `${base}~${i}`);
    if (!fs.existsSync(d)) return { dir: d };
  }
}

/** The copy a branch leaves (s: its work, which went with the branch): on no branch now, and clean. What was written there since
 *  its work was read stays: those files are returned. look: the copy read once more, begun already. */
export async function leaveCopy(f: HeldFolder, s: WorkState, branch: string, look: Promise<{ tree: string }> = readAgain(f, s.index, s.tree)): Promise<string[]> {
  const { tree: now } = await look, late = (await between(f.dir, s.tree, now)).map((c) => c.p);
  if (late.length) await f.ok(["read-tree", "-m", "-i", now, s.tree]);
  const on = await G.currentBranch(f.dir);
  if (on !== undefined && on !== branch) throw new Error(`it is on ${on} now`);
  const off = on ? G.gitOk(f.dir, ["update-ref", "--no-deref", "HEAD", s.head]) : undefined;
  const differ = await between(f.dir, s.tree, s.base), gone = new Set(late);
  for (const c of differ) if (c.was && !gone.has(c.p) && !there(path.join(f.dir, c.p))) { gone.add(c.p); late.push(c.p); } // deleted since that look
  const [r] = await together([layState(f, s.tree, s.base, { leave: gone, stay: true, differ }), off]);
  if (r.held.length) log(`the former copy ${f.dir}: files in use stay: ${r.held.join(", ")}`);
  await f.swap();
  return [...late, ...r.strays];
}
/** The same after a move cut short, when the copy may have been left already, or have got something of its own since: then it stays
 *  as it is. */
export async function leaveAgain(f: HeldFolder, s: WorkState, branch: string) {
  const on = await G.currentBranch(f.dir), now = await readState(f);
  if ((on === undefined ? now.head !== s.head : on !== branch) || (now.index !== s.index && now.index !== s.base)) throw new Error("something else is there by now");
  await leaveCopy(f, s, branch, Promise.resolve(now));
}
/** A clean copy at the commit of the branch that is to leave the main folder gets ready for the files of a work: they. */
export async function openCopy(f: HeldFolder, s: WorkState): Promise<Change[]> {
  const [differ] = await together([between(f.dir, s.base, s.tree), f.fresh()]);
  await openPaths(f, differ.map((c) => c.p));
  return differ;
}
/** And it gets them (opened: ready for that very work). kept: files of nobody's that lay in their way (moved: one more of them).
 *  takeCopy() ends it. */
export async function fillCopy(f: HeldFolder, s: WorkState, kept: Kept[], opened?: Change[], mixed = false, moved?: () => void) {
  const differ = opened ?? (await openCopy(f, s));
  const r = await layState(f, s.base, s.tree, { kept, mixed, differ, moved });
  if (r.held.length) { await giveUp(f, s.base, s.tree, [], kept); throw new HeldFiles(f.dir, r.held); }
  await showStaged(f, s.tree, s.index);
}
/** The main folder let the branch go: its copy, filled, takes it. */
export async function takeCopy(f: HeldFolder, branch: string, filled = true) {
  if (filled) await f.swap();
  await G.gitOk(f.dir, ["symbolic-ref", "HEAD", `refs/heads/${branch}`]); // last: with it the copy has everything
}
/** Both, of a move cut short: the copy may have some of the work already, or all of it. */
export async function fillAgain(f: HeldFolder, s: WorkState, branch: string, kept: Kept[]) {
  const [now, tip] = await together([readState(f), G.gitOk(f.dir, ["rev-parse", `refs/heads/${branch}`])]);
  if (now.head !== s.head || tip.trim() !== s.head || (now.index !== s.base && now.index !== s.index)) throw new Error(`${f.dir} is something else by now`);
  const all = now.tree === s.tree && now.index === s.index;
  if (!all) {
    const differ = await openCopy(f, s);
    if (now.index !== s.base) await f.ok(["read-tree", "-m", "-i", now.index, s.base]);
    await fillCopy(f, s, kept, differ, true);
  }
  await takeCopy(f, branch, !all);
}
/** The move is undone: the copy it had begun to fill is clean again, with the files that had lain there (one that is something
 *  else by now stays). */
export async function unfillCopy(f: HeldFolder, s: WorkState, kept: Kept[] = []) {
  const gd = gitDirAt(f.dir);
  if ((await G.currentBranch(f.dir)) !== undefined || (gd && commitAt(gd, "HEAD") !== s.head)) return;
  const left = await giveUp(f, s.base, s.tree, [], kept, true);
  if (left.length) log(`the copy ${f.dir} is not clean again: ${left.join(", ")}`);
}

/** A copy left behind by commits made in another folder gets back to its branch (see G.healStaleIndex). */
export async function healCopy(dir: string, branch: string) {
  try {
    const old = await G.healStaleIndex(dir, branch);
    if (old) log(`thin copy ${dir}: index was at ${old.slice(0, 8)}, brought to ${branch}`);
  } catch (e) { log(`thin copy ${dir}: stale index left as is: ${e}`); }
}

/**
 * The main folder holds the branch (checked out outside Focus) while its thin copy still does too: one branch in two
 * folders - a commit in one leaves the other's index behind. The copy lets the branch go (detached, nothing lost) and
 * takes it back when a tab returns to it. A copy with work of its own is left; healCopy covers it later.
 */
export async function releaseCopyBranch(repo: string, branch: string) {
  try {
    const dir = (await worktrees(repo)).find((w) => w.branch === branch && projectKey(w.dir) !== projectKey(repo) && fs.existsSync(w.dir))?.dir;
    if (!dir || !ownCopy(dir)) return;
    await healCopy(dir, branch);
    if (await G.isDirty(dir)) { log(`thin copy ${dir} holds ${branch} with its own work: left`); return; }
    await G.gitOk(dir, ["checkout", "-q", "--detach"], { GIT_LFS_SKIP_SMUDGE: "1" });
    log(`thin copy ${dir}: ${branch} is in the main folder, the copy let it go`);
  } catch (e) { log(`thin copy release ${branch}: ${e}`); }
}

/** The tab that works on this branch of the project, if any. */
export const tabOfBranch = (repo: string, branch: string, but?: Tab) =>
  [...tabs.values()].find((t) => t !== but && t.repo && projectKey(t.repo) === projectKey(repo) && t.branch === branch);

/** Where a branch is worked on: the main folder if it is checked out there, else its copy (made when missing). */
export async function placeBranch(t: Tab, repo: string, branch: string): Promise<{ folder: string; thin: boolean }> {
  const other = tabOfBranch(repo, branch, t);
  if (other) throw new Error(tr("main.branchOpen", { branch, title: titleOf(other) }));
  if ((await G.currentBranch(repo)) === branch) {
    await releaseCopyBranch(repo, branch);
    return { folder: repo, thin: false };
  }
  const dir = await copyDirFor(t, repo, branch), fresh = !fs.existsSync(dir);
  if (fresh) wayStep(t.id, "copy");
  await restoreThinCopy(repo, branch, dir);
  if (fresh) { await seedIndex(repo, dir, branch); Versions.hideCopies(t.home); }
  await healCopy(dir, branch);
  return { folder: dir, thin: true };
}

/** Wait until processes have exited (or the time is up). */
export async function waitGone(pids: number[], ms: number) {
  const end = Date.now() + ms;
  for (const pid of pids) {
    while (Date.now() < end) {
      try { process.kill(pid, 0); } catch { break; } // gone
      await sleep(150);
    }
  }
}

/** git worktree remove, retried: antivirus or a closing process may hold a file for a moment. */
export async function removeCopyWithRetry(repo: string, dir: string) {
  for (let i = 0; ; i++) {
    try { await G.removeThinCopy(repo, dir); return; } catch (e) {
      if (i >= 5) throw e;
      await sleep(1000);
    }
  }
}

/** Thin copy of the branch in dir: reuse (re-attach) an existing copy, or create it. A folder there that git does not
 *  know as a copy is moved aside whole, never deleted. */
export async function restoreThinCopy(repo: string, branch: string, dir: string) {
  if (fs.existsSync(path.join(dir, ".git")) && (await G.isRepo(dir))) {
    if ((await G.currentBranch(dir)) === branch) return;
    // A copy detached by a jump holds nothing of its own (its work was stashed): take the branch back.
    if (!(await G.isDirty(dir))) {
      await keepLoose(dir, branch);
      await turnTo(dir, branch);
      return;
    }
    throw new Error(tr("main.copyDirty", { dir }));
  }
  await clearPlace(repo, dir);
  await G.createThinCopy(repo, branch, dir);
}
async function clearPlace(repo: string, dir: string) {
  if (fs.existsSync(dir)) {
    try { fs.rmdirSync(dir); } // empty
    catch { const old = `${dir}.old-${Date.now().toString(36)}`; fs.renameSync(dir, old); log(`${dir} is no copy of git's any more: kept as ${old}`); }
  }
  await G.git(repo, ["worktree", "prune"]);
}

/** A copy that was clean a moment ago goes to another commit. Git itself does not write over what has come there since; ignored files
 *  that lie where the commit has its own are moved out of the way (KEPT). */
async function turnTo(dir: string, ...to: string[]) {
  const go = () => G.git(dir, ["checkout", "-q", "--no-overwrite-ignore", ...to], { GIT_LFS_SKIP_SMUDGE: "1" }), r = await go();
  if (r.code === 0) return;
  log(`${dir}: ${r.err.trim().slice(0, 300)}`);
  if (await G.isDirty(dir)) throw new Error(tr("main.copyDirty", { dir }));
  const at = (p: string) => { try { return fs.lstatSync(path.join(dir, p)); } catch { return undefined; } };
  const up = (p: string): string[] => { const d = path.posix.dirname(p); return d === "." ? [] : [...up(d), d]; };
  const into = path.join(commonOf(await gitDirOf(dir)), KEPT);
  for (const c of await between(dir, "HEAD", `${to.at(-1)}^{commit}`)) {
    if (c.was || c.now?.mode === "160000") continue;
    const p = up(c.p).find((d) => at(d)?.isDirectory() === false) ?? (at(c.p) ? c.p : undefined), now = p && putAway({ dir }, p, into);
    if (now) log(`${dir}: ${p} lay in the way, it is ${now} now`);
  }
  const again = await go();
  if (again.code !== 0) throw new Error(again.err.trim());
}

/** A copy at the commit the main folder stands at (at), on no branch: the branch that leaves the folder comes to it with its
 *  work (mainMove.ts). */
export async function copyOfMain(t: Tab, repo: string, { dir, clean }: { dir: string; clean?: boolean }, at: string) {
  const gd = gitDirAt(dir);
  if (gd || (fs.existsSync(path.join(dir, ".git")) && (await G.isRepo(dir)))) {
    if (!clean && (await G.isDirty(dir))) throw new Error(tr("main.copyDirty", { dir }));
    if (gd && commitAt(gd, "HEAD") === at && !(await G.currentBranch(dir))) return;
    await keepLoose(dir, path.basename(dir));
    await turnTo(dir, "--detach", at);
    return;
  }
  await clearPlace(repo, dir);
  await G.createThinCopy(repo, at, dir, true);
  await seedIndex(repo, dir, at);
  Versions.hideCopies(t.home);
}

/** Commits made on no branch (a detached folder), which no branch has (nor `also`: names of Focus's own), get a branch of their
 *  own before the folder moves on: its name. */
export async function keepLoose(dir: string, branch: string, ...also: string[]): Promise<string | undefined> {
  if (await G.currentBranch(dir)) return undefined;
  const held = await G.git(dir, ["for-each-ref", "--contains", "HEAD", "--count=1", "--format=%(refname)", "refs/heads", "refs/remotes", "refs/tags", ...also]);
  if (held.code !== 0 || held.out.trim()) return undefined;
  const name = `${branch}-kept-${(await G.git(dir, ["rev-parse", "--short=8", "HEAD"])).out.trim()}`;
  const r = await G.git(dir, ["branch", name, "HEAD"]);
  log(`${dir}: commits of no branch ${r.code === 0 ? `kept as ${name}` : `not kept: ${r.err.trim()}`}`);
  if (r.code !== 0) throw new Error(tr("main.copyDirty", { dir }));
  return name;
}

/** The branch made for commits the main folder stood on, on no branch: the name their work waits under, too. */
export const looseName = (head: string) => `kept-${head.slice(0, 8)}`;
/** Such a branch, when no other has them, or when work in a submodule waits for them to come back (always). */
export async function looseOf(repo: string, head: string, always: boolean): Promise<string | undefined> {
  const has = always ? undefined : await G.git(repo, ["for-each-ref", "--contains", head, "--count=1", "--format=%(refname)", "refs/heads", "refs/remotes", "refs/tags"]);
  if (has && (has.code !== 0 || has.out.trim())) return undefined;
  return (await G.git(repo, ["branch", looseName(head), head])).code === 0 ? looseName(head) : undefined;
}

/**
 * A tab's folder on another branch than the tab's (switched outside Focus): that branch, "" when detached; undefined when
 * it is on the tab's branch (or the tab has none, or is not placed yet). One git call.
 */
export async function folderElsewhere(t: Tab): Promise<string | undefined> {
  if (!t.branch || !t.placed || t.starting) return undefined;
  const at = await G.currentBranch(t.project);
  return at === t.branch ? undefined : at ?? "";
}
