// Git helpers for the main process: projects, branches, thin worktree copies, branch file lists.
import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";

export interface GitResult { code: number; out: string; err: string }

/** git could not take a lock file another process holds ("Unable to create '…/index.lock': File exists"). */
const isLockError = (text: string) => /Unable to create '[^']+\.lock': File exists/i.test(text);

/**
 * Run git; never throws (check code). Extra env merges over the process env. A lock held by another program (Unity,
 * an IDE, SourceTree take index.lock for a moment) is waited for with growing pauses, ~10 s in all.
 */
export async function git(cwd: string, args: string[], env?: Record<string, string>, input?: string): Promise<GitResult> {
  let r = await gitOnce(cwd, args, env, input);
  for (const ms of [200, 400, 800, 1600, 3200, 3800]) {
    if (r.code === 0 || !isLockError(r.err)) break;
    await new Promise((res) => setTimeout(res, ms));
    r = await gitOnce(cwd, args, env, input);
  }
  return r;
}

// GIT_LFS_SKIP_SMUDGE is never inherited from Focus's own environment: in the main folder it would leave Git LFS files
// as bare pointers (the editor then breaks). Thin copies pass it explicitly (lfsOff).
function gitEnv(env?: Record<string, string>): NodeJS.ProcessEnv {
  const e = { ...process.env };
  delete e.GIT_LFS_SKIP_SMUDGE;
  return { ...e, ...env };
}

/** For every call: file names as they are (not "\320\242..."), paths longer than 260 characters. */
const ALWAYS = ["-c", "core.quotepath=false", "-c", "core.longpaths=true"];

function gitOnce(cwd: string, args: string[], env?: Record<string, string>, input?: string): Promise<GitResult> {
  return new Promise((resolve) => {
    const child = execFile("git", [...ALWAYS, ...args], {
      cwd, env: gitEnv(env), maxBuffer: 256 * 1024 * 1024, windowsHide: true, encoding: "utf8",
    }, (err, out, errOut) => resolve({ code: err ? (typeof (err as any).code === "number" ? (err as any).code : 1) : 0, out: out ?? "", err: errOut ?? "" }));
    if (input !== undefined) child.stdin?.end(input);
  });
}

/** Like git(), but throws with git's message on failure. */
export async function gitOk(cwd: string, args: string[], env?: Record<string, string>, input?: string): Promise<string> {
  const r = await git(cwd, args, env, input);
  if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${(r.err || r.out).trim()}`);
  return r.out;
}

export async function isRepo(dir: string): Promise<boolean> {
  return (await git(dir, ["rev-parse", "--is-inside-work-tree"])).out.trim() === "true";
}

export async function currentBranch(dir: string): Promise<string | undefined> {
  const r = await git(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  return r.code === 0 ? r.out.trim() : undefined;
}

/** Whether the repository has an 'origin' remote (local-only projects have none). */
export async function hasOrigin(repo: string): Promise<boolean> {
  return (await git(repo, ["remote", "get-url", "origin"])).code === 0;
}

/** Ref new branches grow from and branch changes are compared with: origin/<default>, or the local default without a remote. */
export async function parentRef(repo: string): Promise<string> {
  const def = await defaultBranch(repo);
  return (await hasOrigin(repo)) ? `origin/${def}` : def;
}

/** origin's default branch name (main/master/...), from origin/HEAD or by probing; local default without a remote. */
export async function defaultBranch(repo: string): Promise<string> {
  if (!(await hasOrigin(repo))) {
    for (const b of ["master", "main", "develop"]) {
      if ((await git(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${b}`])).code === 0) return b;
    }
    return (await currentBranch(repo)) ?? "master";
  }
  const head = await git(repo, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  if (head.code === 0 && head.out.trim().startsWith("origin/")) return head.out.trim().slice("origin/".length);
  for (const b of ["master", "main", "develop"]) {
    if ((await git(repo, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${b}`])).code === 0) return b;
  }
  const ls = await git(repo, ["ls-remote", "--symref", "origin", "HEAD"]);
  const m = /ref: refs\/heads\/(\S+)\s+HEAD/.exec(ls.out);
  return m ? m[1] : "master";
}

/**
 * Fresh branch from base, by default from origin/<default> (an origin base is fetched first; no merges, so no
 * conflicts); from the local default without a remote. Returns the parent ref.
 */
export async function createBranch(repo: string, name: string, base?: string): Promise<string> {
  const parent = base || (await parentRef(repo));
  if (parent.startsWith("origin/")) await gitOk(repo, ["fetch", "origin", parent.slice("origin/".length)]);
  await gitOk(repo, ["branch", "--no-track", name, parent]);
  return parent;
}

/** Make a local branch for origin/<name> if only the remote one exists. */
export async function ensureLocalBranch(repo: string, name: string): Promise<void> {
  if ((await git(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${name}`])).code === 0) return;
  await gitOk(repo, ["branch", "--track", name, `origin/${name}`]);
}

// ---------- thin copies ----------

/** Text/code files that always come with a thin copy; assets are checked out on demand. */
const CODE_PATTERNS = [
  "*.cs", "*.asmdef", "*.asmref", "*.csproj", "*.sln", "*.slnx", "*.props", "*.targets", "*.editorconfig",
  "*.json", "*.xml", "*.txt", "*.md", "*.yml", "*.yaml", "*.toml", "*.ini", "*.cfg", "*.config",
  "*.shader", "*.hlsl", "*.cginc", "*.compute", "*.glsl", "*.uss", "*.uxml", "*.template",
  "*.js", "*.ts", "*.py", "*.java", "*.h", "*.c", "*.cpp", "*.mm", "*.m", "*.gradle", "*.html", "*.css",
  "*.sh", "*.bat", "*.cmd", "*.ps1", ".gitignore", ".gitattributes", ".gitmodules",
];

export function sanitize(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "branch";
}

const lfsOff = { GIT_LFS_SKIP_SMUDGE: "1" };

/** git worktree without checkout + non-cone sparse checkout of code files. */
export async function createThinCopy(repo: string, branch: string, dir: string): Promise<void> {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  await gitOk(repo, ["worktree", "add", "--no-checkout", dir, branch], lfsOff);
  try {
    await gitOk(dir, ["sparse-checkout", "set", "--no-cone", ...CODE_PATTERNS], lfsOff);
    await gitOk(dir, ["checkout", "-f", branch], lfsOff);
  } catch (e) {
    await git(repo, ["worktree", "remove", "--force", dir]);
    throw e;
  }
}

async function isThinCopy(dir: string): Promise<boolean> {
  return (await git(dir, ["config", "--get", "core.sparseCheckout"])).out.trim() === "true";
}

/** Uncommitted changes (incl. untracked) or commits not on any remote. */
export async function branchHasWork(dir: string): Promise<{ dirty: boolean; unpushed: number }> {
  const st = await git(dir, ["status", "--porcelain", "--untracked-files=all"]);
  const up = await git(dir, ["rev-list", "--count", "HEAD", "--not", "--remotes"]);
  return { dirty: st.out.trim().length > 0, unpushed: parseInt(up.out.trim() || "0", 10) || 0 };
}

/**
 * A copy whose branch moved on in another folder (the main folder checked the branch out outside Focus and committed):
 * its HEAD is the new commit, its index is still an older commit of the branch, so `git status` shows "staged" changes
 * that undo those commits. Found as: index tree = the tree of an earlier commit of HEAD. Repaired without losing
 * anything of the copy's own: detach at that commit (the index matches it), then check the branch out again - git
 * carries unstaged work over or refuses, and then HEAD goes back to the branch as it was.
 * Returns the old commit when repaired.
 */
export async function healStaleIndex(dir: string, branch: string): Promise<string | undefined> {
  if ((await git(dir, ["diff", "--cached", "--quiet"])).code === 0) return undefined;   // nothing staged
  if ((await currentBranch(dir)) !== branch) return undefined;
  const t = await git(dir, ["write-tree"]);
  const tree = t.code === 0 ? t.out.trim() : "";
  if (!tree) return undefined;
  const log = await git(dir, ["log", "-n", "400", "--format=%H %T", "HEAD"]);
  const rows = log.out.split(/\r?\n/).filter(Boolean).map((l) => l.split(" "));
  if (!rows.length || rows[0][1] === tree) return undefined;
  const old = rows.find((r) => r[1] === tree)?.[0];
  if (!old) return undefined;                                                          // real staged work
  // the folder's own log of HEAD ends at the commit it holds now: that commit was made or checked out here, so the staged
  // changes are somebody's work (a revert not committed yet), not an index left behind
  if ((await git(dir, ["log", "-g", "-1", "--format=%H", "HEAD"])).out.trim() === rows[0][0]) return undefined;
  await gitOk(dir, ["checkout", "-q", "--detach", old], lfsOff);
  // The copy held the branch already; the other folder still may (then releaseCopyBranch lets it go).
  const back = await git(dir, ["checkout", "-q", "--ignore-other-worktrees", branch], lfsOff);
  if (back.code !== 0) {
    await git(dir, ["symbolic-ref", "HEAD", `refs/heads/${branch}`]);
    throw new Error((back.err || back.out).trim() || `checkout ${branch} failed`);
  }
  return old;
}

export async function removeThinCopy(repo: string, dir: string): Promise<void> {
  await unlinkFolders(dir);
  const r = await git(repo, ["worktree", "remove", "--force", dir]);
  // git forgets the copy first and deletes it after: a file held for a moment leaves the rest of it, no copy of git's any more
  if (r.code !== 0 && /is not a working tree/i.test(r.err) && fs.existsSync(dir)) await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 });
  else if (r.code !== 0) throw new Error(`git worktree remove: ${(r.err || r.out).trim()}`);
  await git(repo, ["worktree", "prune"]);
}

/** Links to folders inside a copy go before it is deleted (only the links): some versions of git delete through them. */
async function unlinkFolders(dir: string) {
  for (const stack = [dir]; stack.length; ) {
    const d = stack.pop()!;
    const list = await fs.promises.readdir(d, { withFileTypes: true }).catch(() => []);
    for (const e of list) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) await fs.promises.unlink(p).catch(() => fs.promises.rmdir(p)).catch(() => undefined);
      else if (e.isDirectory() && e.name !== ".git") stack.push(p);
    }
  }
}

// ---------- stash helpers (jump between tabs) ----------

// Submodules left out: git stash does not take them and a checkout does not touch them, so a dirty submodule must not
// count as work to carry (the jump stopped with "stash did not record the changes").
const STATUS = ["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=all"];

export async function isDirty(dir: string): Promise<boolean> {
  return (await git(dir, STATUS)).out.trim().length > 0;
}

export async function dirtyFiles(dir: string): Promise<string[]> {
  return (await git(dir, STATUS)).out.split(/\r?\n/).filter(Boolean);
}

// LFS smudge is skipped only in thin copies: git stash resets the folder to HEAD (and apply writes files), so in the
// main folder a skipped smudge leaves every touched LFS file as a bare pointer that git status shows clean.
async function lfsFor(dir: string): Promise<Record<string, string> | undefined> {
  return (await isThinCopy(dir)) ? lfsOff : undefined;
}

/** Stash everything (incl. untracked); returns the stash commit or undefined when clean. Stays in the stash list. */
export async function stashPush(dir: string, message: string): Promise<string | undefined> {
  const dirty = await dirtyFiles(dir);
  if (!dirty.length) return undefined;
  const top = async () => (await git(dir, ["rev-parse", "-q", "--verify", "refs/stash"])).out.trim();
  const before = await top(), env = await lfsFor(dir), args = ["stash", "push", "--include-untracked", "-m", message];
  let r = await gitOnce(dir, args, env);
  for (const ms of [200, 400, 800, 1600, 3200, 3800]) {
    if (r.code === 0 || !isLockError(r.err)) break;
    await new Promise((res) => setTimeout(res, ms));
    // the work is in the stash already, only the folder was not cleaned: a second push would split it over two entries
    r = (await top()) !== before ? await gitOnce(dir, ["reset", "-q", "--hard", "HEAD"], env) : await gitOnce(dir, args, env);
  }
  if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${(r.err || r.out).trim()}`);
  const out = r.out, after = await top();
  if (!after || after === before) {
    // git status sees changes that git stash does not take: name them, so it is clear what holds the folder.
    const list = dirty.slice(0, 12).join("\n") + (dirty.length > 12 ? `\n... +${dirty.length - 12}` : "");
    throw new Error(`stash did not record the changes in ${dir}:\n${list}\n${out.trim()}`);
  }
  return after;
}

/** Paths a stash touches (tracked and untracked). */
async function stashPaths(dir: string, sha: string): Promise<string[]> {
  const tracked = (await git(dir, ["diff", "--name-only", `${sha}^1`, sha])).out.split(/\r?\n/).filter(Boolean);
  const u = await git(dir, ["rev-parse", "-q", "--verify", `${sha}^3`]);
  const untracked = u.code === 0 ? (await git(dir, ["ls-tree", "-r", "--name-only", `${sha}^3`])).out.split(/\r?\n/).filter(Boolean) : [];
  return [...new Set([...tracked, ...untracked])];
}

/** Apply a stash commit (index too). In a thin copy its paths are checked out first. */
export async function stashApply(dir: string, sha: string): Promise<void> {
  const thin = await isThinCopy(dir), env = thin ? lfsOff : undefined;
  if (thin) {
    const paths = await stashPaths(dir, sha);
    if (paths.length) await gitOk(dir, ["sparse-checkout", "add", ...paths.map((p) => "/" + p.replace(/([*?[\]!#\\])/g, "\\$1"))], lfsOff);
  }
  const r = await git(dir, ["stash", "apply", "--index", sha], env);
  if (r.code !== 0) {
    const r2 = await git(dir, ["stash", "apply", sha], env); // index could not be restored: keep the content at least
    if (r2.code !== 0) throw new Error(`stash apply: ${(r.err || r.out).trim()}`);
  }
}

/** The file lies in a repository of its own inside the folder: a submodule, or one git knows nothing of. */
function inOtherRepo(dir: string, p: string): boolean {
  for (let d = path.posix.dirname(p); d !== "."; d = path.posix.dirname(d)) if (fs.existsSync(path.join(dir, d, ".git"))) return true;
  return false;
}
/** The first submodule here (its files are in the folder) that branch `branch` has as ordinary files: git does not check
 *  them out over the submodule's own. */
export async function submoduleInTheWay(dir: string, branch: string): Promise<string | undefined> {
  const subs = (await git(dir, ["ls-files", "-s", "-z"])).out.split("\0").filter((l) => l.startsWith("160000 ")).map((l) => l.slice(l.indexOf("\t") + 1));
  for (const p of subs) {
    if (!fs.existsSync(path.join(dir, p, ".git"))) continue;
    if (/^\d+ (?:tree|blob) /.test((await git(dir, ["ls-tree", branch, "--", p])).out)) return p;
  }
  return undefined;
}

/** Takes away new files that a move brought into a folder and that are not wanted there after all: each only while git does
 *  not track it there and it is still exactly the blob it came from. Whatever else lies in the folder is not touched, and
 *  nothing of a submodule: its files are not tracked here either, and may well be the same as the branch's. */
async function dropNewFiles(dir: string, list: { sha: string; p: string }[]) {
  const here = list.filter((f) => !f.p.includes("\n") && fs.existsSync(path.join(dir, f.p)));
  if (!here.length) return;
  const tracked = new Set((await git(dir, ["ls-files", "-z"])).out.split("\0"));
  const loose = here.filter((f) => !tracked.has(f.p) && !inOtherRepo(dir, f.p));
  if (!loose.length) return;
  const now = (await git(dir, ["hash-object", "--stdin-paths"], undefined, loose.map((f) => f.p).join("\n") + "\n")).out.split(/\r?\n/);
  loose.forEach((f, i) => { if (now[i] === f.sha) try { fs.unlinkSync(path.join(dir, f.p)); } catch { /* held: it stays */ } });
}
/** The new (untracked) files a stash brought. */
export async function dropStashFiles(dir: string, sha: string) {
  const r = await git(dir, ["ls-tree", "-r", "-z", `${sha}^3`]);
  if (r.code !== 0) return; // it holds none
  await dropNewFiles(dir, r.out.split("\0").flatMap((l) => { const m = /^\d+ blob ([0-9a-f]+)\t([\s\S]+)$/.exec(l); return m ? [{ sha: m[1], p: m[2] }] : []; }));
}
/** The files branch `to` has over branch `from`, left by a checkout that stopped half way. */
export async function dropBranchFiles(dir: string, from: string, to: string) {
  const parts = (await git(dir, ["diff", "--raw", "-z", "--no-abbrev", "--no-renames", "--diff-filter=A", from, to])).out.split("\0");
  const list: { sha: string; p: string }[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) { const sha = parts[i].split(" ")[3]; if (sha) list.push({ sha, p: parts[i + 1] }); }
  await dropNewFiles(dir, list);
}

/** Checks out a branch in a folder without changes of its own, and makes sure of it: a file another program holds keeps the
 *  former branch's text, git goes on and calls that success - the file would look like somebody's edit undoing the branch.
 *  Such files are tried again for some seconds; still held, it throws and names them. force: the folder's changes go. from:
 *  the branch it leaves, when HEAD does not tell it. */
export async function switchTo(dir: string, branch: string, force = false, from = "HEAD"): Promise<void> {
  const was = (await git(dir, ["rev-parse", from])).out.trim();
  const r = await git(dir, ["checkout", "-q", ...(force ? ["-f"] : []), branch]);
  // (on the way back a file held all the while has the right text already: git complains of it all the same)
  if (r.code !== 0 && !(force && (await currentBranch(dir)) === branch)) throw new Error(`git checkout ${branch}: ${(r.err || r.out).trim()}`);
  let held: string[] = [];
  for (const ms of [0, 300, 700, 1500, 3000]) {
    if (ms) await new Promise((res) => setTimeout(res, ms));
    if (held.length) await git(dir, ["checkout", "-q", "HEAD", "--", ...held.slice(0, 100)]);
    held = [];
    const dirty = (await git(dir, ["diff", "--name-only", "-z", "--ignore-submodules=all"])).out.split("\0").filter(Boolean);
    if (!dirty.length) return;
    const old = new Map<string, string>(); // what these files were on the former branch
    for (const l of (await git(dir, ["ls-tree", "-z", was, "--", ...dirty.slice(0, 200)])).out.split("\0")) { const m = /^\d+ blob ([0-9a-f]+)\t([\s\S]+)$/.exec(l); if (m) old.set(m[2], m[1]); }
    const ask = [...old.keys()].filter((p) => !p.includes("\n") && fs.existsSync(path.join(dir, p)));
    const now = ask.length ? (await git(dir, ["hash-object", "--stdin-paths"], undefined, ask.join("\n") + "\n")).out.split(/\r?\n/) : [];
    held = ask.filter((p, i) => now[i] === old.get(p));
    if (!held.length) return; // changes of another kind (line endings): not files left behind
  }
  throw new Error(`another program holds files of ${dir}: ${held.slice(0, 8).join(", ")}${held.length > 8 ? ` and ${held.length - 8} more` : ""}`);
}

/** What git has begun in the folder and not finished: a merge, a rebase... Setting work aside would lose that it was one. */
export async function unfinished(dir: string): Promise<boolean> {
  const gd = (await git(dir, ["rev-parse", "--absolute-git-dir"])).out.trim();
  return !!gd && ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"].some((f) => fs.existsSync(path.join(gd, f)));
}

/** Drop a stash entry by its commit (after it was applied successfully). */
export async function stashDrop(dir: string, sha: string): Promise<void> {
  const list = (await git(dir, ["stash", "list", "--format=%H"])).out.split(/\r?\n/).filter(Boolean);
  const i = list.indexOf(sha);
  if (i >= 0) await gitOk(dir, ["stash", "drop", "-q", `stash@{${i}}`]);
}

// ---------- branch files (left panel) ----------

/** from: the former path of a renamed or copied file. */
export interface FileEntry { path: string; status: string; from?: string }

export interface BranchParts {
  tree: BranchTree;         // part "Branch": the commit tree
  staged: FileEntry[];
  unstaged: FileEntry[];    // incl. untracked ("?")
  hasUpstream: boolean;
  /** The folder is on another branch (switched outside Focus): its local changes are not this branch's, not shown. */
  elsewhere?: string;
  /** Thin copy only: the main folder already has this branch checked out (nothing to jump to). */
  mainHere?: boolean;
}

/** Upstream of a branch, or origin/<branch> when it was pushed without -u; undefined if the remote has no such branch. */
async function upstreamOf(dir: string, branch: string | undefined): Promise<string | undefined> {
  const at = branch ? `${branch}@{u}` : "@{u}";
  if ((await git(dir, ["rev-parse", "--verify", "--quiet", at])).code === 0) return at;
  if (branch && (await git(dir, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`])).code === 0) return `origin/${branch}`;
  return undefined;
}

const parseNameStatus = (s: string): FileEntry[] => s.split(/\r?\n/).filter(Boolean).map((l) => {
  const [st, ...rest] = l.split("\t");
  return { status: st[0], path: rest[rest.length - 1] };
});

/** The folder's checked-out branch (undefined = detached) and its staged / unstaged (incl. untracked "?") files. */
export interface WorkStatus { head?: string; staged: FileEntry[]; unstaged: FileEntry[] }

const UNMERGED = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

/**
 * One `git status` instead of diff --cached / diff / ls-files (same lists: renames in the index, untracked files one by
 * one); no optional locks, so it never takes index.lock. Undefined = git failed (not a repository).
 */
export async function workStatus(dir: string): Promise<WorkStatus | undefined> {
  const r = await git(dir, ["--no-optional-locks", "-c", "status.renames=true", "status", "--porcelain", "-z", "--branch", "--untracked-files=all"],
    { GIT_OPTIONAL_LOCKS: "0" });
  if (r.code !== 0) return undefined;
  const st: WorkStatus = { staged: [], unstaged: [] };
  const untracked: FileEntry[] = [];
  const parts = r.out.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (!s) continue;
    if (s.startsWith("## ")) {
      // "## name...upstream [ahead 1]", "## No commits yet on name", "## HEAD (no branch)"
      const b = s.slice(3).replace(/^(No commits yet on|Initial commit on) /, "").split(" ")[0].split("...")[0];
      st.head = s.slice(3).startsWith("HEAD (no branch)") ? undefined : b;
      continue;
    }
    const xy = s.slice(0, 2), p = s.slice(3);
    if (xy === "??") { untracked.push({ path: p, status: "?" }); continue; }
    if (xy === "!!") continue;
    const from = xy[0] === "R" || xy[0] === "C" ? parts[++i] : undefined; // "XY new\0old": the old path follows
    if (UNMERGED.has(xy)) { st.staged.push({ path: p, status: "U" }); st.unstaged.push({ path: p, status: "U" }); continue; }
    if (xy[0] !== " ") st.staged.push({ path: p, status: xy[0], ...(from ? { from } : {}) });
    if (xy[1] !== " ") st.unstaged.push({ path: p, status: xy[1] });
  }
  st.unstaged.push(...untracked);
  return st;
}

/** Last branch tree of a tab and the key it was built for. */
export interface TreeCache { key?: string; tree?: BranchTree }

/**
 * What the branch tree depends on: the tips of the branch, its upstream (or origin/<branch>) and the parent, read by one
 * for-each-ref (one more git run for an upstream not named origin/<branch>). key undefined = cannot be cached (no
 * local branch ref, detached HEAD). parentOk = the parent ref resolves.
 */
export async function treeKey(dir: string, parent: string, b: string | undefined): Promise<{ key?: string; parentOk: boolean }> {
  const pRefs = parent.startsWith("refs/") ? [parent] : [`refs/heads/${parent}`, `refs/remotes/${parent}`, `refs/tags/${parent}`];
  const want = [...(b ? [`refs/heads/${b}`, `refs/remotes/origin/${b}`] : []), ...pRefs];
  const r = await git(dir, ["for-each-ref", "--format=%(refname)%00%(objectname)%00%(upstream)", ...want]);
  const refs = new Map<string, { sha: string; up: string }>();
  for (const l of r.out.split(/\r?\n/)) {
    const [name, sha, up] = l.split("\0");
    if (name && want.includes(name)) refs.set(name, { sha, up: up ?? "" });
  }
  let parentOk = pRefs.some((p) => refs.has(p));
  // A parent that is not a branch or tag (a sha...): verify the old way.
  if (!parentOk && r.code === 0) parentOk = !!(await revOk(dir, parent));
  const mine = b ? refs.get(`refs/heads/${b}`) : undefined;
  if (r.code !== 0 || !mine) return { parentOk };
  const line = want.map((n) => `${n}=${refs.get(n)?.sha ?? ""}`);
  if (mine.up && !want.includes(mine.up)) line.push(`${mine.up}=${(await revOk(dir, mine.up)) ?? ""}`);
  return { key: [dir, parent, b, mine.up, ...line].join("|"), parentOk };
}

/**
 * Parts of the left git panel: the branch tree, staged and unstaged files. With a key and a cache, the tree is rebuilt
 * only when the key moved (a new commit, push, fetch, another parent); st = the folder's status if already read.
 */
export async function branchParts(dir: string, parent: string, branch: string | undefined,
  st?: WorkStatus, key?: string, cache?: TreeCache): Promise<BranchParts> {
  st ??= (await workStatus(dir)) ?? { staged: [], unstaged: [] };
  let tree = key && cache?.key === key ? cache.tree : undefined;
  if (!tree) {
    tree = await branchTree(dir, parent, branch);
    if (cache) { cache.key = key; cache.tree = tree; }
  }
  const hasUpstream = !!tree.origin;
  if (branch && st.head !== branch) return { tree, staged: [], unstaged: [], hasUpstream, elsewhere: st.head ?? "HEAD" };
  return { tree, staged: st.staged, unstaged: st.unstaged, hasUpstream };
}

/** Branch checked out in a main folder, read from .git/HEAD without running git; undefined = detached or unknown. */
export async function mainHeadBranch(repo: string): Promise<string | undefined> {
  try {
    const m = /^ref: refs\/heads\/(.+)$/m.exec(fs.readFileSync(path.join(repo, ".git", "HEAD"), "utf8"));
    return m ? m[1].trim() : undefined;
  } catch { return currentBranch(repo); } // .git is a file (a linked worktree): ask git
}

/**
 * Quiet background fetch of origin: no prompts (env), killed after timeoutMs. Returns origin's refs before and after
 * (equal = nothing moved), or an error text.
 */
export async function fetchOrigin(repo: string, env: Record<string, string>, timeoutMs: number): Promise<{ moved: boolean } | { error: string }> {
  const refs = async () => (await git(repo, ["for-each-ref", "--format=%(objectname) %(refname)", "refs/remotes/origin"])).out;
  const before = await refs();
  const r = await new Promise<GitResult>((resolve) => {
    execFile("git", ["fetch", "-q", "--no-write-fetch-head", "origin"], {
      cwd: repo, env: { ...process.env, ...env }, timeout: timeoutMs, windowsHide: true, encoding: "utf8",
    }, (err, out, errOut) => resolve({ code: err ? 1 : 0, out: out ?? "", err: errOut || (err ? String(err.message) : "") }));
  });
  if (r.code !== 0) return { error: r.err.trim().split(/\r?\n/).pop() ?? "failed" };
  return { moved: (await refs()) !== before };
}

/** A changed block of a file: at = first line in the new text (1-based), add = its line count, del = removed lines. */
export interface Hunk { at: number; add: number; del: string[] }

/** Hunks of `git diff -U0` output (one file); a deleted file = all its lines removed at line 1. */
function parseHunks(diff: string): Hunk[] {
  const out: Hunk[] = [];
  let h: Hunk | undefined;
  for (const raw of diff.replace(/\r\n/g, "\n").split("\n")) {
    if (raw.startsWith("diff ") || raw.startsWith("--- ") || raw.startsWith("+++ ")) { h = undefined; continue; }
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(raw);
    if (m) {
      const c = Number(m[1]), d = m[2] !== undefined ? Number(m[2]) : 1;
      out.push((h = { at: d === 0 ? c + 1 : c, add: d, del: [] }));
    } else if (h && raw.startsWith("-")) h.del.push(raw.slice(1));
  }
  return out;
}
// ---------- branch tree (left panel, part "Branch") ----------

/** A commit of the branch tree. lane 0 = our first-parent line, lane 1 = origin's commits we do not have. */
export interface TreeCommit {
  sha: string; parent?: string; subject: string; body: string; author: string; time: number; pushed: boolean; lane: 0 | 1;
}
/** "All changes" of a line: baseRev..rev; commits = how many first-parent commits that is. */
export interface TreeRange { rev: string; baseRev: string; commits: number }
export interface BranchTree {
  branch: string;
  /** The branch is its own parent (master/main): unpushed + the last commits, no "branched off" row. */
  root: boolean;
  parentName: string;
  /** Rows, newest first (lanes interleaved by time; origin's commits always above the commit they grow from). */
  rows: TreeCommit[];
  /** Our commits beyond the limit (not listed). */
  more: number;
  head?: string;
  origin?: string;
  /** Where the branch left its parent (merge base): the last row "branched off <parent>"; none on the root branch. */
  base?: string;
  /** Lane 1 joins lane 0 at this commit (merge base of the branch and origin/<branch>). */
  fork?: string;
  ours: TreeRange;
  theirs?: TreeRange;
}

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const TREE_LIMIT = 300;
const ROOT_EXTRA = 30;

async function logCommits(dir: string, args: string[], lane: 0 | 1): Promise<TreeCommit[]> {
  const r = await git(dir, ["log", "--first-parent", "--no-color", "--format=%H%x1f%P%x1f%an%x1f%ct%x1f%s%x1f%b%x1e", ...args]);
  if (r.code !== 0) return [];
  return r.out.split("\x1e").map((s) => s.replace(/^\s+/, "")).filter(Boolean).map((s) => {
    const [sha, parents, author, ct, subject, body] = s.split("\x1f");
    return { sha, parent: (parents ?? "").split(" ")[0] || undefined, author, time: Number(ct) || 0, subject, body: (body ?? "").trim(), pushed: lane === 1, lane };
  });
}

const revOk = async (dir: string, ref: string) => (await git(dir, ["rev-parse", "--verify", "--quiet", ref + "^{commit}"])).out.trim() || undefined;
const countFP = async (dir: string, range: string) => parseInt((await git(dir, ["rev-list", "--count", "--first-parent", range])).out.trim() || "0", 10) || 0;

/** Commit tree of the branch for the git panel (read from the branch ref, not HEAD: the folder may be elsewhere). */
async function branchTree(dir: string, parent: string, branch: string | undefined): Promise<BranchTree> {
  const parentName = parent.replace(/^origin\//, "");
  const root = !branch || branch === parentName;
  const tipRef = branch && (await revOk(dir, `refs/heads/${branch}`)) ? `refs/heads/${branch}` : "HEAD";
  const head = await revOk(dir, tipRef);
  const name = branch ?? (await currentBranch(dir)) ?? "HEAD";
  const up = await upstreamOf(dir, branch);
  const origin = up ? await revOk(dir, up) : undefined;
  if (!head) return { branch: name, root, parentName, rows: [], more: 0, ours: { rev: "", baseRev: "", commits: 0 } };
  const fork = origin ? (await git(dir, ["merge-base", head, origin])).out.trim() || undefined : undefined;
  // Commits of our line the server does not have yet (hollow dots).
  const unpushed = new Set((await git(dir, ["rev-list", "--first-parent", head, ...(origin ? ["--not", origin] : [])])).out.split(/\r?\n/).filter(Boolean));
  let ours: TreeCommit[], more = 0, base: string | undefined, oursRange: TreeRange;
  if (root) {
    const n = origin ? unpushed.size : 0;
    ours = await logCommits(dir, ["-n", String(Math.min(TREE_LIMIT, n + ROOT_EXTRA)), head], 0);
    oursRange = { rev: head, baseRev: fork ?? head, commits: n };
  } else {
    base = (await git(dir, ["merge-base", parent, head])).out.trim() || undefined;
    ours = await logCommits(dir, ["-n", String(base ? TREE_LIMIT + 1 : ROOT_EXTRA), base ? `${base}..${head}` : head], 0);
    if (base && ours.length > TREE_LIMIT) { ours = ours.slice(0, TREE_LIMIT); more = (await countFP(dir, `${base}..${head}`)) - TREE_LIMIT; }
    oursRange = { rev: head, baseRev: base ?? head, commits: base ? ours.length + more : 0 };
  }
  for (const c of ours) c.pushed = !unpushed.has(c.sha);
  // origin/<branch> has commits we do not: a second line that grows out of the fork commit.
  let theirs: TreeCommit[] = [], theirsRange: TreeRange | undefined;
  if (origin && fork && fork !== origin) {
    theirs = await logCommits(dir, ["-n", String(TREE_LIMIT), `${fork}..${origin}`], 1);
    const tb = root ? fork : (await git(dir, ["merge-base", parent, origin])).out.trim() || fork;
    theirsRange = { rev: origin, baseRev: tb, commits: root ? theirs.length : await countFP(dir, `${tb}..${origin}`) };
  }
  // Merge by time; the fork commit waits until origin's line is out (it must stay below it).
  const rows: TreeCommit[] = [];
  let i = 0, j = 0;
  while (i < ours.length || j < theirs.length) {
    const a = ours[i], b = theirs[j];
    if (b && (!a || a.sha === fork || b.time >= a.time)) { rows.push(b); j++; }
    else { rows.push(a); i++; }
  }
  return { branch: name, root, parentName, rows, more, head, origin, base, fork: theirs.length ? fork : undefined, ours: oursRange, theirs: theirsRange };
}

/** A file of a revision range with its added/removed line counts. */
export interface RangeFile { path: string; status: string; add: number; del: number }

/** Files changed between baseRev and rev (a commit: baseRev = its first parent, or "" = the empty tree). */
export async function rangeFiles(dir: string, rev: string, baseRev: string): Promise<RangeFile[]> {
  const b = baseRev || EMPTY_TREE;
  if (!rev || b === rev) return [];
  const list = parseNameStatus(await gitOk(dir, ["diff", "--name-status", "-M", b, rev]));
  const num = new Map<string, [number, number]>();
  // --numstat -z: "add\tdel\tpath\0", a rename "add\tdel\t\0old\0new\0"; binary files have "-".
  const parts = (await git(dir, ["diff", "--numstat", "-z", "-M", b, rev])).out.split("\0");
  for (let k = 0; k < parts.length; k++) {
    const m = /^(-|\d+)\t(-|\d+)\t([\s\S]*)$/.exec(parts[k]);
    if (!m) continue;
    let p = m[3];
    if (!p) { k += 2; p = parts[k] ?? ""; }
    num.set(p, [m[1] === "-" ? 0 : Number(m[1]), m[2] === "-" ? 0 : Number(m[2])]);
  }
  return list.map((f) => ({ ...f, add: num.get(f.path)?.[0] ?? 0, del: num.get(f.path)?.[1] ?? 0 }));
}

/** Hunks of one file between baseRev and rev (the diff window of a file of the part "Changes"). */
export async function rangeDiff(dir: string, rev: string, baseRev: string, file: string): Promise<{ rev: string; baseRev: string; hunks: Hunk[] }> {
  const b = baseRev || EMPTY_TREE;
  const d = await gitOk(dir, ["diff", "--no-color", "--no-ext-diff", "-U0", b, rev, "--", file]);
  return { rev, baseRev: b, hunks: parseHunks(d) };
}

/** Largest diff text the hover popup takes; a bigger one is not shown at all. */
const PEEK_MAX = 256 * 1024;

/**
 * Unified diff of one file with a few context lines (the hover popup of file lists): working copy against the index,
 * the index against HEAD, or baseRev..rev. "" = nothing to show (no change, binary, too big, git failed).
 */
export async function fileDiff(dir: string, file: string, kind: "unstaged" | "staged" | "range", rev = "", baseRev = "", untracked = false): Promise<string> {
  const head = ["diff", "--no-color", "--no-ext-diff", "-U3"];
  let r: GitResult;
  if (kind === "range") r = await git(dir, [...head, baseRev || EMPTY_TREE, rev, "--", file]);
  else if (kind === "staged") r = await git(dir, [...head, "--cached", "--", file]);
  // A new file git does not track yet: the whole file as added (--no-index exits 1 when the files differ).
  else if (untracked) r = await git(dir, [...head, "--no-index", "--", "/dev/null", file]);
  else r = await git(dir, [...head, "--", file]);
  if (r.code !== 0 && !(untracked && r.code === 1)) return "";
  const out = r.out;
  if (out.length > PEEK_MAX || !/^@@ /m.test(out)) return ""; // binary files have no hunks ("Binary files ... differ")
  return out;
}

// ---------- file bytes at a revision (asset previews) ----------

/** Largest file a preview reads (Git LFS objects included). */
const BYTES_MAX = 300 * 1024 * 1024;
const LFS_POINTER = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\noid sha256:([0-9a-f]{64})\r?\nsize (\d+)/;

/** data — the bytes; missing — no such file there; tooBig — size over BYTES_MAX; lfs — an LFS object not downloaded yet. */
export type FileBytes = { data: Buffer } | { missing: true } | { tooBig: number } | { lfs: { oid: string; size: number } };

/** Run git with binary stdin/stdout; throws with git's message on failure. */
function gitBytes(cwd: string, args: string[], opts: { input?: Buffer; env?: NodeJS.ProcessEnv } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile("git", args, {
      cwd, env: opts.env ?? process.env, maxBuffer: BYTES_MAX + 1024 * 1024, windowsHide: true, encoding: "buffer",
    }, (err, out, errOut) => (err ? reject(new Error(`git ${args[0]} ${args[1] ?? ""}: ${String(errOut || err.message).trim()}`)) : resolve(out)));
    if (opts.input) child.stdin?.end(opts.input); else child.stdin?.end();
  });
}

const lfsFetches = new Map<string, Promise<Buffer>>();

/**
 * Bytes of a project file: rev undefined = the working copy, ":" = the index, else a git revision (the blob from git,
 * not the file on disk: thin copies have no assets). A Git LFS pointer is turned into the object with
 * `git lfs smudge` (downloads it; never with GIT_LFS_SKIP_SMUDGE) when fetch is set; objects are cached in cacheDir by oid.
 */
export async function readFileBytes(root: string, rel: string, rev: string | undefined, cacheDir: string, fetch: boolean): Promise<FileBytes> {
  let raw: Buffer;
  if (!rev) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) return { missing: true };
    const size = fs.statSync(full).size;
    if (size > BYTES_MAX) return { tooBig: size };
    raw = fs.readFileSync(full);
  } else {
    const spec = `${rev === ":" ? "" : rev}:./${rel}`;
    const sz = await git(root, ["cat-file", "-s", spec]);
    if (sz.code !== 0) return { missing: true };
    const size = Number(sz.out.trim());
    if (size > BYTES_MAX) return { tooBig: size };
    raw = await gitBytes(root, ["cat-file", "blob", spec]);
  }
  const m = raw.length < 1024 ? LFS_POINTER.exec(raw.toString("latin1")) : null;
  if (!m) return { data: raw };
  const oid = m[1], size = Number(m[2]);
  if (size > BYTES_MAX) return { tooBig: size };
  const cached = path.join(cacheDir, oid);
  if (fs.existsSync(cached)) return { data: fs.readFileSync(cached) };
  if (!fetch) return { lfs: { oid, size } };
  let job = lfsFetches.get(oid);
  if (!job) {
    const env = { ...process.env };
    delete env.GIT_LFS_SKIP_SMUDGE;
    job = gitBytes(root, ["lfs", "smudge", "--", rel], { input: raw, env }).then((out) => {
      if (out.length !== size) throw new Error(`git lfs smudge: got ${out.length} of ${size} bytes`);
      fs.mkdirSync(cacheDir, { recursive: true });
      const tmp = `${cached}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, out);
      fs.renameSync(tmp, cached);
      return out;
    }).finally(() => lfsFetches.delete(oid));
    lfsFetches.set(oid, job);
  }
  return { data: await job };
}

// ---------- Git LFS pointers left in a full folder ----------

/** Files of HEAD that are Git LFS files but sit on disk as bare pointers (git status shows them clean). */
async function lfsPointerFiles(dir: string): Promise<string[]> {
  const r = await git(dir, ["-c", "core.quotepath=off", "lfs", "ls-files"]);
  if (r.code !== 0) throw new Error(`git lfs ls-files: ${(r.err || r.out).trim()}`);
  const out: string[] = [];
  for (const line of r.out.split(/\r?\n/)) {
    const m = /^[0-9a-f]+ - (.+)$/.exec(line); // "-": the working file is a pointer, "*": the real content
    if (!m) continue;
    try {
      const full = path.join(dir, m[1]);
      if (fs.statSync(full).size < 1024 && LFS_POINTER.test(fs.readFileSync(full, "latin1"))) out.push(m[1]);
    } catch { /* deleted or unreadable: not a pointer left on disk */ }
  }
  return out;
}

/**
 * A full folder (the main one) must hold real LFS content: pointers left there (by a step that skipped smudge) are
 * replaced from the local LFS store (`git lfs checkout`, no network), objects missing locally come with `git lfs pull`.
 * undefined: not an LFS repository or git-lfs missing (nothing to do); else what was found and what is left.
 */
export async function lfsRepair(dir: string, noPrompt?: Record<string, string>): Promise<{ found: number; left: string[]; pulled: boolean } | undefined> {
  let attrs = "";
  try { attrs = fs.readFileSync(path.join(dir, ".gitattributes"), "utf8"); } catch { return undefined; }
  if (!/filter=lfs/.test(attrs) || (await git(dir, ["lfs", "version"])).code !== 0) return undefined;
  const found = await lfsPointerFiles(dir);
  if (!found.length) return { found: 0, left: [], pulled: false };
  await git(dir, ["lfs", "checkout"]);
  let left = await lfsPointerFiles(dir), pulled = false;
  if (left.length && (await hasOrigin(dir))) {
    pulled = true;
    const r = await git(dir, ["lfs", "pull"], noPrompt);
    if (r.code !== 0) throw new Error(`git lfs pull: ${(r.err || r.out).trim()}`);
    left = await lfsPointerFiles(dir);
  }
  return { found: found.length, left, pulled };
}
