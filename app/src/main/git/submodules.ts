// Submodules when the main folder changes its branch: git leaves the folder of one the new branch does not have, and does not
// fill the one it does. What was not committed in it waits in its own repository for the branch to come back; its folder, with
// the files git ignores there, waits whole in the project's git folder for any branch that has it.
import * as fs from "fs";
import * as path from "path";
import { log } from "../core/log";
import * as A from "../projects/accounts";
import { keepLoose } from "./branchCopies";
import { git, gitOk, isDirty } from "./git";
import { gitDirOf, type HeldFolder, HeldFiles, holdFolder, isDirtyState, KEPT, keepState, layState, putBack, readState, showStaged, stateOf, together } from "./workState";

const known = new Map<string, ReturnType<typeof readSubmodules>>(); // of the last commits asked about: they do not change
/** The submodules a commit has: folder -> the commit it stands at. */
export function submodulesOf(repo: string, commit: string): Promise<Map<string, string>> {
  const key = `${repo}|${commit}`, got = known.get(key) ?? readSubmodules(repo, commit);
  known.delete(key);
  known.set(key, got);
  got.catch(() => known.delete(key));
  if (known.size > 12) known.delete(known.keys().next().value!);
  return got;
}
async function readSubmodules(repo: string, tree: string): Promise<Map<string, string>> {
  const r = await git(repo, ["config", "--blob", `${tree}:.gitmodules`, "--get-regexp", "^submodule\\..*\\.path$"]);
  const at = r.out.split(/\r?\n/).filter(Boolean).map((l) => l.slice(l.indexOf(" ") + 1));
  const out = new Map<string, string>();
  if (at.length) for (const l of (await gitOk(repo, ["ls-tree", "-z", tree, "--", ...at])).split("\0")) { const m = /^160000 commit ([0-9a-f]+)\t([\s\S]+)$/.exec(l); if (m) out.set(m[2], m[1]); }
  return out;
}
const hasRepo = (dir: string) => fs.existsSync(path.join(dir, ".git"));
const leftRef = (branch: string) => `refs/focus/left/${branch}`;
const OUT = "focus-out";

/** One to go from the folder, to change its commit, or with something of the branch that leaves in it. own: the commit that branch
 *  has it at; gone: the new branch has none there. */
interface Leaving { p: string; own?: string; gone: boolean }
/** What must be done with the submodules lying in the folder before branch `to` comes; a string: a repository that is nobody's
 *  submodule lies where the branch has files. */
export async function leavingSubmodules(f: HeldFolder, from: string, to: string, nested: string[]): Promise<Leaving[] | string> {
  const [was, will] = await together([submodulesOf(f.dir, from), submodulesOf(f.dir, to)]), out: Leaving[] = [];
  for (const p of new Set([...was.keys(), ...will.keys(), ...nested.map((n) => n.replace(/\/$/, ""))])) {
    const dir = path.join(f.dir, p);
    if (!hasRepo(dir)) continue;
    if (will.has(p)) {
      if (will.get(p) !== was.get(p) || (await git(dir, ["rev-parse", "HEAD"])).out.trim() !== was.get(p) || (await isDirty(dir))) out.push({ p, own: was.get(p), gone: false });
      continue;
    }
    if (was.has(p) && fs.statSync(path.join(dir, ".git")).isDirectory()) await git(f.dir, ["submodule", "absorbgitdirs", "--", p]);
    // its repository is kept in the project's own git folder: the folder can go, it comes back from there
    const ours = !fs.statSync(path.join(dir, ".git")).isDirectory() && (await gitDirOf(dir)).toLowerCase().startsWith(path.join(f.gd, "modules").toLowerCase() + path.sep);
    if (ours) out.push({ p, own: was.get(p), gone: true });
    else if ((await git(f.dir, ["ls-tree", to, "--", p])).out.trim()) return p;
  }
  return out;
}

/** The work not committed in a submodule, and where it stood if that is not simply the commit of the branch that leaves, is kept
 *  for that branch, and the folder is clean then: another branch may have it next. True: there was some work. */
export async function keepSubmodule(dir: string, branch: string, own: string | undefined): Promise<boolean> {
  const f = await holdFolder(dir);
  if (typeof f === "string") throw new Error(f);
  try {
    const [s, on, older] = await together([readState(f), git(dir, ["symbolic-ref", "-q", "--short", "HEAD"]).then((r) => r.out.trim()), git(dir, ["rev-parse", "-q", "--verify", leftRef(branch)]).then((r) => r.out.trim())]);
    if (older) { // could not be given back when the branch came: not lost for that, but it does not come over newer work either
      const name = `refs/focus/older/${Date.now()}`;
      await gitOk(dir, ["update-ref", name, older]);
      await gitOk(dir, ["update-ref", "-d", leftRef(branch)]);
      log(`submodule ${dir}: former work of ${branch} is ${name} now`);
    }
    if (!isDirtyState(s) && s.head === own && !on) return false;
    await keepState(f, s, leftRef(branch), JSON.stringify({ own: own ?? "", on }));
    log(`submodule ${dir}: work of ${branch} kept (${s.tree.slice(0, 8)} on ${s.head.slice(0, 8)})`);
    if (!isDirtyState(s)) return !on;
    const r = await layState(f, s.tree, s.base, { stay: true });
    if (r.held.length) {
      if (!(await putBack(f, s.tree, s.base)).length) await git(dir, ["update-ref", "-d", leftRef(branch)]);
      throw new HeldFiles(dir, r.held);
    }
    await f.swap();
    return true;
  } finally { f.release(); }
}

/** The folder of a submodule out of the way in one step, and how to put it back. */
export function moveOut(f: HeldFolder, p: string): () => void {
  const at = path.join(f.dir, p), to = path.join(f.gd, OUT, p);
  if (fs.existsSync(to)) { // one whose place was taken when its branch came
    const old = path.join(f.gd, KEPT, `${p}.${Date.now().toString(36)}`);
    fs.mkdirSync(path.dirname(old), { recursive: true });
    fs.renameSync(to, old);
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(at, to); } catch { throw new HeldFiles(f.dir, [p]); }
  for (let d = path.dirname(at); d.length > f.dir.length; d = path.dirname(d)) try { fs.rmdirSync(d); } catch { break; }
  return () => { if (fs.existsSync(to)) bringIn(to, at); };
}
function bringIn(from: string, at: string) {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  if (fs.existsSync(at)) fs.rmdirSync(at); // (only an empty one)
  fs.renameSync(from, at);
}

/** After the move: the submodules of commit `rev` get their files, and what waited in them for this branch. undone: the move did
 *  not happen, one that stayed in the folder stands where it stood. Returns what did not work, a line each. */
export async function fillSubmodules(repo: string, rev: string, branch: string, undone = false): Promise<string[]> {
  const bad: string[] = [], left = leftRef(branch), list = await submodulesOf(repo, rev), gd = list.size ? await gitDirOf(repo) : "";
  for (const [p, sha] of list) {
    const dir = path.join(repo, p), out = path.join(gd, OUT, p);
    if (!hasRepo(dir) && fs.existsSync(out)) try { bringIn(out, dir); } catch (e) { log(`submodule ${dir}: its folder stays in ${out}: ${e}`); }
    const at = hasRepo(dir) ? (await git(dir, ["rev-parse", "HEAD"])).out.trim() : "";
    if (at !== sha && !(undone && at)) {
      if (at) await keepLoose(dir, "focus", "refs/focus"); // a commit made there on no branch
      const r = await git(repo, ["submodule", "update", "--init", "--recursive", "--", p], A.noPrompt);
      if (r.code !== 0) { bad.push(`${p}: ${(r.err || r.out).trim().split(/\r?\n/).slice(-3).join(" ")}`); continue; }
    }
    const s = await stateOf(dir, left).catch(() => undefined);
    if (!s) continue;
    try { if (!(await giveBack(dir, left, s, sha))) bad.push(`${p}: ${left}`); } catch (e) { bad.push(`${p}: ${left}: ${e instanceof Error ? e.message : e}`); }
  }
  return bad;
}
/** False: the branch has the submodule at another commit than when its work was set aside; it stays kept. */
async function giveBack(dir: string, ref: string, s: NonNullable<Awaited<ReturnType<typeof stateOf>>>, link: string): Promise<boolean> {
  const { own, on } = JSON.parse(s.label) as { own: string; on: string };
  if (own !== link) {
    if (isDirtyState(s) || !on) return false;
    await gitOk(dir, ["update-ref", "-d", ref]); // it only stood on a branch of its own
    return true;
  }
  const f = await holdFolder(dir);
  if (typeof f === "string") throw new Error(f);
  try {
    const now = await readState(f);
    if (isDirtyState(now)) return false;
    const r = await layState(f, now.tree, s.tree);
    if (r.held.length) { await putBack(f, now.tree, s.tree); throw new HeldFiles(dir, r.held); }
    await showStaged(f, s.tree, s.index);
    if (on && (await git(dir, ["rev-parse", `refs/heads/${on}`])).out.trim() === s.head) await gitOk(dir, ["symbolic-ref", "HEAD", `refs/heads/${on}`]);
    else if (now.head !== s.head) await gitOk(dir, ["update-ref", "--no-deref", "HEAD", s.head]);
    await f.swap();
    await gitOk(dir, ["update-ref", "-d", ref]);
    return true;
  } finally { f.release(); }
}
