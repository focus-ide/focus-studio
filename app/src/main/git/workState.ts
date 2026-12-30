// A folder's uncommitted work read into git's objects, and a folder brought from one such state to another. The work is safe
// before anything in the folder is touched; only the files that differ between the two states are written, one by one, so a file
// another program holds is known by its name. (git stash empties the folder first, keeps one numbered list for everybody and
// stops half way at a held file.)
import * as fs from "fs";
import * as path from "path";
import { log } from "../core/log";
import { sleep } from "../core/processes";
import { git, gitOk, isThinCopy } from "./git";
import { commonOf, gitDirAt } from "./gitFiles";
import { freeIndexLock } from "./indexLock";

/** index: the tree of what is staged; tree: of everything in the folder, new files too; base: of its commit, head. */
export interface WorkState { head: string; base: string; index: string; tree: string }
export interface Entry { mode: string; sha: string }
export interface Change { p: string; was?: Entry; now?: Entry }

const LINK = "160000", NONE = "0".repeat(40);
const isLink = (c: Change) => c.was?.mode === LINK || c.now?.mode === LINK;
export const isDirtyState = (s: WorkState) => s.tree !== s.base || s.index !== s.base;
const lines = (list: string[]) => list.map((l) => l + "\0").join("");
/** The folders a file lies in, the nearest first. */
const up = (p: string): string[] => { const d = path.posix.dirname(p); return d === "." ? [] : [d, ...up(d)]; };
/** Commits made here are never of a branch: they need no name of the person's (who may have set none). */
const BY = { GIT_AUTHOR_NAME: "Focus", GIT_AUTHOR_EMAIL: "focus@localhost", GIT_COMMITTER_NAME: "Focus", GIT_COMMITTER_EMAIL: "focus@localhost" };

/** All at once, and none goes on when one has failed: a git of a step that failed must not work in a folder let go. */
export async function together<T extends readonly unknown[]>(jobs: readonly [...T]): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  const got = await Promise.allSettled(jobs);
  for (const g of got) if (g.status === "rejected") throw g.reason;
  return got.map((g) => (g as PromiseFulfilledResult<unknown>).value) as { -readonly [K in keyof T]: Awaited<T[K]> };
}

/** Files another program holds: the message names them. */
export class HeldFiles extends Error {
  constructor(readonly dir: string, readonly files: string[]) {
    super(`another program holds files of ${dir}: ${files.slice(0, 8).join(", ")}${files.length > 8 ? ` and ${files.length - 8} more` : ""}`);
  }
}

/**
 * A folder whose index.lock Focus holds, as git's own commands do: the git of others waits or refuses while the folder is on
 * its way. The work goes on in an index of Focus's own beside it; swap() puts that one in its place, release() leaves the
 * folder's as it was.
 */
export class HeldFolder {
  readonly idx: string;
  readonly env: Record<string, string>;
  /** The project's git folder (that of a copy lies inside it and goes with the copy). */
  readonly common: string;
  private locked = true;
  /** Files of nobody's commit that another program holds: they stay where they are and are no part of the folder's work. */
  readonly inUse = new Set<string>();
  /** Those of them that stay because no tab made them (nobodys.ts), whether somebody holds them or not. */
  readonly stays = new Set<string>();
  /** Such ones nobody else may even read. */
  readonly shut = new Set<string>();
  /** heldAt: when the lock was taken, by the clock of the drive. */
  constructor(readonly dir: string, readonly gd: string, readonly thin: boolean, private readonly heldAt: Date) {
    this.idx = path.join(gd, "focus-index");
    // a big file whose content cannot be had now stays a pointer and is told of (lfsHeal.ts): it does not stop the rest;
    // a branch's copy does without the content of all of them
    this.common = commonOf(gd);
    const copy = this.common !== gd;
    this.env = { ...BY, GIT_INDEX_FILE: this.idx, GIT_LFS_SKIP_DOWNLOAD_ERRORS: "1", ...(thin && copy ? { GIT_LFS_SKIP_SMUDGE: "1" } : {}) };
  }
  ok(args: string[], input?: string, env?: Record<string, string>) { return gitOk(this.dir, args, { ...this.env, ...env }, input); }
  run(args: string[], input?: string, env?: Record<string, string>) { return git(this.dir, args, { ...this.env, ...env }, input); }
  /** Focus's own index starts as the folder's. */
  async fresh() {
    const own = path.join(this.gd, "index");
    for (const n of fs.readdirSync(this.gd)) if (n === "focus-index.lock" || (!this.sides && /^focus-(side|big)-/.test(n))) fs.rmSync(path.join(this.gd, n), { force: true }); // of a git killed with Focus
    if (fs.existsSync(own)) {
      await fs.promises.copyFile(own, this.idx);
      fs.utimesSync(this.idx, new Date(), fs.statSync(own).mtime);
    } else await this.ok(["read-tree", "--empty"]);
  }
  /** Focus's own index as it is now, for a git that works at the same time as another one changes it. */
  async side(): Promise<Record<string, string>> {
    const to = path.join(this.gd, `focus-side-${this.sides++}`), at = fs.statSync(this.idx);
    await fs.promises.copyFile(this.idx, to);
    fs.utimesSync(to, at.atime, at.mtime);
    return { GIT_INDEX_FILE: to };
  }
  private sides = 0;
  /** Git reads a file again whose time is not older than the index's own: it may have been written since. now(): the clock of
   *  this drive; dated(): the index holds what the files were at that moment. */
  now(): Date {
    const f = path.join(this.gd, "focus-clock");
    fs.writeFileSync(f, "");
    return fs.statSync(f).mtime;
  }
  dated(at: Date) { fs.utimesSync(this.idx, at, at); }
  /** The files Focus itself is writing are not read again at every step (each big one through its filter). */
  trust() { this.dated(new Date(Date.now() + 60_000)); }
  async swap() {
    const lock = path.join(this.gd, "index.lock");
    await fs.promises.copyFile(this.idx, lock);
    fs.utimesSync(lock, this.heldAt, this.heldAt); // whatever was written since is looked at by the next git status
    await this.put(lock);
    this.locked = false;
  }
  /** A file becomes the folder's index. */
  async put(file: string) {
    for (let i = 0; ; i++) {
      try { fs.renameSync(file, path.join(this.gd, "index")); return; } // (a program reading the old one holds it for a moment)
      catch (e) { if (i >= 50) throw e; await sleep(100); }
    }
  }
  release() {
    if (this.locked) try { fs.rmSync(path.join(this.gd, "index.lock"), { force: true }); } catch (e) { log(`index.lock of ${this.dir}: ${e}`); }
    this.locked = false;
    const own = [this.idx, `${this.idx}.lock`, path.join(this.gd, "focus-clock"), ...Array.from({ length: this.sides }, (_, i) => path.join(this.gd, `focus-side-${i}`)), ...[0, 1, 2].map((i) => path.join(this.gd, `focus-big-${i}`))];
    for (const f of own) try { fs.rmSync(f, { force: true }); } catch { /* the next one writes over it */ }
  }
}

export const gitDirOf = async (dir: string) => gitDirAt(dir) ?? path.resolve((await gitOk(dir, ["rev-parse", "--absolute-git-dir"])).trim());

/** Takes the folder's index.lock; a string: why not. One that comes and goes (an editor looking at git) is outwaited.
 *  isThin: asked already; waits: called when somebody else has it for longer than a moment. */
export async function holdFolder(dir: string, isThin?: Promise<boolean>, waits?: () => void): Promise<HeldFolder | string> {
  const [gd, thin] = await Promise.all([gitDirOf(dir), isThin ?? isThinCopy(dir)]), lock = path.join(gd, "index.lock"), begun = Date.now();
  for (;;) {
    let why: unknown;
    try { fs.writeFileSync(lock, "", { flag: "wx" }); return new HeldFolder(dir, gd, thin, fs.statSync(lock).mtime); }
    catch (e) { why = e; if (!/EEXIST|EPERM|EBUSY|EACCES/.test(String((e as NodeJS.ErrnoException).code))) throw e; }
    const waited = Date.now() - begun;
    if (waited > 700) waits?.();
    let age: number | undefined;
    try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { /* gone again, or none can be made there */ }
    if (age === undefined ? waited > 10_000 : waited > 60_000) throw why;
    if (age !== undefined && (age > 10_000 || waited > 10_000)) { const busy = await freeIndexLock(dir); if (busy) return busy; }
    else await sleep(40);
  }
}

/** What differs between two trees. */
export async function between(dir: string, from: string, to: string): Promise<Change[]> {
  if (from === to) return [];
  return parseRaw(await gitOk(dir, ["diff-tree", "-r", "-z", "--raw", "--no-abbrev", "--no-renames", from, to]));
}
function parseRaw(out: string): Change[] {
  const parts = out.split("\0"), list: Change[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [m1, m2, s1, s2] = parts[i].replace(/^:/, "").split(" ");
    list.push({ p: parts[i + 1], ...(/^0+$/.test(m1) ? {} : { was: { mode: m1, sha: s1 } }), ...(/^0+$/.test(m2) ? {} : { now: { mode: m2, sha: s2 } }) });
  }
  return list;
}
const infoLine = (p: string, e?: Entry) => (e ? `${e.mode} ${e.sha} 0\t${p}` : `0 ${NONE} 0\t${p}`);

/** The folder's state now, its files left alone. Focus's own index is the whole of it after that. nested: repositories lying in
 *  the folder that git does not know here (they are not its work). at: its commit, known already. */
export async function readState(f: HeldFolder, at?: { head: string; base: string }): Promise<WorkState & { nested: string[] }> {
  await f.fresh();
  const own = await f.side();
  const commit = async () => { const [head, base] = (await f.ok(["rev-parse", "HEAD", "HEAD^{tree}"])).trim().split(/\s+/); return { head, base }; };
  const [{ head, base }, index, seen] = await together([at ?? commit(), f.ok(["write-tree"], undefined, own).then((o) => o.trim()), addAll(f)]);
  const side = await f.side(), [tree, off] = await together([f.ok(["write-tree"], undefined, side).then((o) => o.trim()), linksOff(f, index)]);
  const all = tree === index ? { tree, nested: [] } : await noLinks(f, tree, off);
  f.dated(seen);
  return { head, base, index, ...all };
}
/** Which files are not what Focus's own index has, asked of git at the moment `at`. */
export interface Look { at: number; off: Promise<string> }
const unlike = ["diff-files", "--name-only", "-z", "--ignore-submodules=all"];
/** The same once more: what was written since comes in. ahead: the files are to be laid next, the look that begins with goes
 *  on already (it takes the longest there). */
export async function readAgain(f: HeldFolder, index: string, was = index, ahead = false): Promise<{ tree: string; nested: string[]; look?: Look }> {
  const at = await addAll(f);
  let look: Look | undefined;
  if (ahead) {
    f.dated(at);
    const side = await f.side();
    look = { at: at.getTime(), off: f.ok(unlike, undefined, side) };
    look.off.catch(() => undefined); // (told of by the laying)
  }
  const tree = (await f.ok(["write-tree"])).trim(), done = { tree, nested: [] };
  const r = tree === index || tree === was ? done : await noLinks(f, tree, await linksOff(f, index));
  f.dated(at);
  return { ...r, look };
}
/** Everything in the folder comes into Focus's own index; the moment of the look. */
async function addAll(f: HeldFolder): Promise<Date> {
  const at = f.now(), but = f.inUse.size ? lines([":/", ...[...f.inUse].map((p) => `:(top,exclude,literal)${p}`)]) : undefined;
  const args = ["-c", "advice.addEmbeddedRepo=false", "-c", "core.safecrlf=false", "add", "-A", "--ignore-errors", ...(f.thin ? ["--sparse"] : []), ...(but ? ["--pathspec-from-file=-", "--pathspec-file-nul"] : [])];
  for (const ms of [300, 700, 1500, 3000, 0]) {
    const r = await f.run(args, but);
    if (r.code === 0) break;
    const shut = [...r.err.matchAll(/unable to index file '(.+)'/g)].map((x) => x[1]);
    if (!shut.length) throw new Error(`git add: ${r.err.trim()}`);
    const known = new Set((await f.ok(["ls-files", "-z", "--", ...shut.slice(0, 100).map((p) => `:(literal)${p}`)])).split("\0"));
    if (!shut.some((p) => known.has(p))) { for (const p of shut) f.shut.add(p); log(`files of ${f.dir} nobody else may read stay where they are: ${shut.join(", ")}`); break; }
    if (!ms) throw new HeldFiles(f.dir, shut.filter((p) => known.has(p)));
    await sleep(ms);
  }
  return at;
}
/** Windows lets nobody move or delete a file that a program has open (unless that program allows it): asked by a renaming to its own name, which changes nothing. */
const isHeld = (full: string) => { try { fs.renameSync(full, full); return false; } catch (e) { return /EBUSY|EPERM|EACCES/.test(String((e as NodeJS.ErrnoException).code)); } };
/**
 * New files of the folder's work that another program holds and does not let go in a moment (a server's database): they cannot leave
 * with the branch, so they are left where they are and out of the work, before anything else is made of it. Not so one the branch that comes has
 * itself, or needs the place of (to: its tree, asked for only when there is such a file). also: held by somebody a moment ago. nobodys: new files that
 * no tab made stay as well, these or all of them (true).
 * Returned: whether the state is another one now.
 */
export async function leaveInUse(f: HeldFolder, s: WorkState, to: () => Promise<string>, also: ReadonlySet<string>, nobodys: ReadonlySet<string> | boolean = false, waits?: () => void): Promise<boolean> {
  const mine = (p: string) => nobodys !== true && !(nobodys && nobodys.has(p));
  if (process.platform !== "win32" && !also.size && !(nobodys === true || (nobodys && nobodys.size))) return false;
  const known = new Set((await between(f.dir, s.base, s.index)).filter((c) => !c.now).map((c) => c.p)); // (git rm --cached: the commit has it)
  let held = (await between(f.dir, s.index, s.tree)).filter((c) => !c.was && !isLink(c) && !known.has(c.p)).map((c) => c.p).filter((p) => !mine(p) || also.has(p) || isHeld(path.join(f.dir, p)));
  if (!held.length) return false;
  const files = new Set((await f.ok(["ls-tree", "-r", "-z", "--name-only", await to()])).toLowerCase().split("\0").filter(Boolean)), dirs = new Set([...files].flatMap(up));
  held = held.filter((p) => { const l = p.toLowerCase(); return !files.has(l) && !dirs.has(l) && !up(l).some((d) => files.has(d)); });
  for (const ms of [300, 700, 1000]) { // (a virus scanner has a file for a moment)
    if (held.every((p) => !mine(p) || also.has(p))) break;
    waits?.();
    await sleep(ms);
    held = held.filter((p) => !mine(p) || also.has(p) || isHeld(path.join(f.dir, p)));
  }
  if (!held.length) return false;
  for (const p of held) { f.inUse.add(p); if (!mine(p)) f.stays.add(p); }
  const at = fs.statSync(f.idx).mtime;
  await f.ok(["update-index", "-z", "--index-info"], lines(held.map((p) => infoLine(p))));
  s.tree = (await f.ok(["write-tree"])).trim();
  f.dated(at);
  log(`new files of ${f.dir} stay there, held by a program or no tab's: ${held.slice(0, 40).join(", ")}${held.length > 40 ? ` +${held.length - 40}` : ""}`);
  return true;
}
/** Submodules stay as the index had them: where one stands is not a change of the folder's files (submodules.ts). */
const linksOff = async (f: HeldFolder, index: string) => parseRaw(await f.ok(["diff-index", "--cached", "--raw", "-z", "--no-abbrev", "--no-renames", index])).filter(isLink);
async function noLinks(f: HeldFolder, tree: string, links: Change[]) {
  if (!links.length) return { tree, nested: [] };
  await f.ok(["update-index", "-z", "--index-info"], lines(links.map((c) => infoLine(c.p, c.was))));
  return { tree: (await f.ok(["write-tree"])).trim(), nested: links.filter((c) => !c.was).map((c) => c.p) };
}

/** A branch's copy has only the code out: these files of a work about to be laid there as well. */
export async function openPaths(f: HeldFolder, files: string[]) {
  if (f.thin && files.length) await f.ok(["sparse-checkout", "add", "--stdin"], files.map((p) => "/" + p.replace(/([*?[\]!#\\])/g, "\\$1") + "\n").join(""));
}
/** Focus's own index becomes that of a state whose files lie in the folder: what is staged, and what is not. */
export async function showStaged(f: HeldFolder, tree: string, index: string) {
  if (tree !== index) await f.ok(["read-tree", "-m", "-i", tree, index]);
}

/** Files the person hid from git ("S path": skip-worktree, "h path": assume-unchanged) are hidden in Focus's own index too. */
export async function hide(f: HeldFolder, hidden: string[]) {
  if (!hidden.length) return;
  const has = new Set((await f.ok(["ls-files", "-z"])).split("\0"));
  for (const [flag, re] of [["--skip-worktree", /^[Ss]/], ["--assume-unchanged", /^[a-z]/]] as const) {
    const names = hidden.filter((l) => re.test(l) && has.has(l.slice(2))).map((l) => l.slice(2));
    if (names.length) await f.run(["update-index", flag, "-z", "--stdin"], lines(names));
  }
}

/** When a file was last written and its size; empty: no file. */
const stampOf = (p: string) => { try { const s = fs.lstatSync(p); return `${s.mtimeMs}:${s.size}`; } catch { return ""; } };
export const there = (p: string) => { try { fs.lstatSync(p); return true; } catch { return false; } };
/** What the files are now, as git would store them ("": cannot be read); raw: to the byte. */
async function hashes(f: HeldFolder, files: string[], raw: string[] = []): Promise<Map<string, string>> {
  const out = new Map<string, string>(), ask = files.filter((p) => !p.includes("\n") && there(path.join(f.dir, p)));
  for (let i = 0; i < ask.length; i += 500) {
    const part = ask.slice(i, i + 500), got = (await f.run(["hash-object", ...raw, "--stdin-paths"], part.join("\n") + "\n")).out.split(/\r?\n/).filter(Boolean);
    if (got.length === part.length) part.forEach((p, k) => out.set(p, got[k]));
    else for (const p of part) out.set(p, (await f.run(["hash-object", ...raw, "--", p])).out.trim()); // one that cannot be read ends the whole list
  }
  return out;
}
/** Files laid by copying their content (Focus's own index is at the state that has them). done: those that were; late: those
 *  somebody has saved since they were last looked at (seen), left alone. */
async function layBig(f: HeldFolder, files: { p: string; from: string }[], seen: Map<string, string>): Promise<{ done: Set<string>; late: Set<string> }> {
  const done = new Set<string>(), late = new Set<string>();
  if (!files.length) return { done, late };
  // "path, attribute, value" of each: a pointer where the state asks for no LFS stays what it is, line ends are git's work
  const side = await f.side(), says = (await f.run(["check-attr", "--cached", "-z", "--stdin", "filter", "text"], lines(files.map((x) => x.p)), side)).out.split("\0"), are = new Set<string>();
  for (let i = 0; i + 2 < says.length; i += 3) are.add(says.slice(i, i + 3).join("\0"));
  const todo = files.filter(({ p }) => are.has(`${p}\0filter\0lfs`) && are.has(`${p}\0text\0unset`));
  const one = async (tmp: string) => {
    for (let x = todo.shift(); x; x = todo.shift()) try {
      const to = path.join(f.dir, x.p);
      await fs.promises.copyFile(x.from, tmp); // beside git's own files: what is seen in the project is a whole file
      const now = new Date();
      fs.chmodSync(tmp, 0o644);
      fs.utimesSync(tmp, now, now);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (stampOf(to) !== seen.get(x.p)) { late.add(x.p); continue; }
      try { fs.renameSync(tmp, to); } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
        fs.copyFileSync(tmp, to); // the copy lies on another drive than the project
        fs.utimesSync(to, now, now);
      }
      done.add(x.p);
    } catch (e) { log(`${x.p} of ${f.dir} was not copied: ${e}`); } // git tries it
    fs.rmSync(tmp, { force: true });
  };
  await Promise.all([0, 1, 2].map((i) => one(path.join(f.gd, `focus-big-${i}`))));
  return { done, late };
}
function moveFile(from: string, to: string) {
  try { fs.renameSync(from, to); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    fs.cpSync(from, to, { recursive: true }); // the copy lies on another drive than the project
    fs.rmSync(from, { recursive: true });
  }
}
/** Out of the way under another name: a program or a library in use cannot be deleted, but it can be moved. Where it is now. */
export function putAway(f: { dir: string }, p: string, into: string): string | undefined {
  const from = path.join(f.dir, p);
  let to = path.join(into, p);
  try {
    if (there(to)) to = `${to}.${Date.now().toString(36)}`;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    moveFile(from, to);
    return to;
  } catch (e) { log(`${p} of ${f.dir} cannot be moved: ${e}`); return undefined; }
}
export const BIN = "focus-bin", KEPT = "focus-kept";
export const emptyBin = (gd: string) => fs.rm(path.join(gd, BIN), { recursive: true, force: true }, () => undefined);
/** A file somebody else has there, moved to the project's git folder (KEPT): p was its place, at is where it lies. first: it lay
 *  there before anything was written (one found later may be a file of Focus's own, written by half). */
export interface Kept { p: string; at: string; first: boolean }
/** What was moved out of the way before anything was written goes back to its place, where nothing lies or only what state `to`
 *  has there. Returned: those that did; `kept`: the rest. */
async function unkeep(f: HeldFolder, kept: Kept[], to: string): Promise<Set<string>> {
  const done = new Set<string>();
  if (!kept.length) return done;
  const mine = new Map((await f.ok(["ls-tree", "-r", "-z", to])).split("\0").map((l) => [l.slice(l.indexOf("\t") + 1), l.slice(0, l.indexOf("\t")).split(" ")[2]]));
  const is = await hashes(f, kept.map((k) => k.p));
  for (const k of kept.filter((x) => x.first)) try {
    const at = path.join(f.dir, k.p);
    if (is.get(k.p) && is.get(k.p) === mine.get(k.p)) fs.unlinkSync(at);
    if (there(at)) continue;
    fs.mkdirSync(path.dirname(at), { recursive: true });
    moveFile(k.at, at);
    done.add(k.p);
  } catch (e) { log(`${k.p} stays in ${k.at}: ${e}`); }
  kept.splice(0, kept.length, ...kept.filter((k) => !done.has(k.p)));
  return done;
}
function remove(f: HeldFolder, p: string): boolean {
  const full = path.join(f.dir, p);
  try { fs.unlinkSync(full); } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR" && !putAway(f, p, path.join(f.gd, BIN))) return false;
  }
  for (let d = path.dirname(full); d.length > f.dir.length; d = path.dirname(d)) try { fs.rmdirSync(d); } catch { break; }
  return true;
}

/** leave: files that are not touched. mixed: the folder is somewhere between the two states. stay: a file of somebody else's
 *  stays where it is (and is left out), else it goes to KEPT and into `kept` (moved: called then). big: laid by a plain copy
 *  (git would start git-lfs for them, a second or more, and pass their content through it). differ: what is
 *  different between the two states, asked already. waits: another program holds a file, it is tried again. look: at the folder
 *  in state `from`, begun already. */
export interface Lay { look?: Look; leave?: Set<string>; mixed?: boolean; stay?: boolean; kept?: Kept[]; moved?: () => void; waits?: () => void; big?: BigFiles; differ?: Change[] }
/** Files git keeps as pointers, whose content is on this computer: the pointer's blob -> the file with the content. */
export type BigFiles = Map<string, string>;
/**
 * Brings the folder's files from state `from` (its own index is at it) to state `to`. held: files another program did not let
 * go for some seconds; they are as they were. strays: files that are neither the one nor the other, written by somebody since
 * the folder was read or ignored by git: nothing is laid over them.
 */
export async function layState(f: HeldFolder, from: string, to: string, o: Lay = {}): Promise<{ held: string[]; strays: string[] }> {
  if (from === to) return { held: [], strays: [] };
  const begun = (o.look?.at ?? Date.now()) - 100, was = o.mixed || o.look ? undefined : await f.side();
  f.trust();
  const [all, off] = await together([o.differ ?? between(f.dir, from, to), o.look?.off ?? (was ? f.ok(unlike, undefined, was) : ""), f.ok(["read-tree", "-m", "-i", from, to])]);
  f.trust();
  const touched = new Set(off.split("\0")), list = all.filter((c) => !isLink(c) && !o.leave?.has(c.p));
  const seen = new Map(list.map((c) => [c.p, stampOf(path.join(f.dir, c.p))])); // each as it was when last looked at
  for (const [p, x] of seen) if (x && Number(x.split(":")[0]) >= begun) touched.add(p);
  const gone = new Set(list.filter((c) => !c.now).map((c) => c.p.toLowerCase())), want = new Map(list.map((c) => [c.p, c])), strays: string[] = [];
  let dels = list.filter((c) => !c.now).map((c) => c.p), puts = list.filter((c) => c.now).map((c) => c.p), first = true;
  const full = (p: string) => path.join(f.dir, p), isDir = (p: string) => { try { return fs.lstatSync(full(p)).isDirectory(); } catch { return false; } };
  const isFile = (p: string) => { try { return fs.lstatSync(full(p)).isFile(); } catch { return false; } };

  /** Somebody else's: out of the way, or left alone. False: it cannot be moved now. */
  const aside = (p: string): boolean => {
    if (!o.stay) {
      const at = putAway(f, p, path.join(f.common, KEPT));
      if (!at) return false;
      o.kept?.push({ p, at, first });
      o.moved?.();
    } else puts = puts.filter((x) => x !== p);
    dels = dels.filter((x) => x !== p); // (it is gone, or stays; one written there anew is somebody's again)
    strays.push(p);
    return true;
  };
  /** Files that are not what either state has. Returns those that stay in the way: not to be written over. */
  const sort = async (files: string[]) => {
    for (const p of files) seen.set(p, stampOf(full(p)));
    const is = await hashes(f, files), known = (p: string, h?: string) => !!h && (h === want.get(p)!.was?.sha || h === want.get(p)!.now?.sha);
    const odd = files.filter((p) => is.get(p) && !known(p, is.get(p))), bytes = await hashes(f, odd, ["--no-filters"]); // (one stored past the rules for its kind, line ends or LFS)
    const blind = files.filter((p) => is.get(p) === "" && isFile(p)); // held so that nobody can read it: whose it is cannot be told
    return { is, shut: new Set([...blind, ...odd.filter((p) => !known(p, bytes.get(p)) && !aside(p))]) };
  };
  // a file where the state has a folder
  for (const d of new Set(puts.flatMap(up))) if (!gone.has(d.toLowerCase()) && there(full(d)) && !isDir(d)) {
    if (o.stay) { strays.push(d); puts = puts.filter((p) => !p.startsWith(d + "/")); } else if (!aside(d)) return { held: [d], strays };
  }
  const ask = [...dels, ...puts].filter((p) => (o.mixed || touched.has(p) || (!want.get(p)!.was && !gone.has(p.toLowerCase()))) && there(full(p)));
  let shut = new Set<string>();
  if (ask.length) { const a = await sort(ask); shut = a.shut; puts = puts.filter((p) => gone.has(p.toLowerCase()) || a.is.get(p) !== want.get(p)!.now!.sha); } // (one renamed in its letters alone goes with its old name, and is written anew)

  for (const ms of [0, 300, 700, 1500, 3000]) {
    if (ms) { // whoever held them may have written them
      o.waits?.();
      await sleep(ms);
      first = false;
      shut = (await sort([...dels, ...puts])).shut;
      for (const p of puts) if (!shut.has(p) && there(full(p)) && !isDir(p)) putAway(f, p, path.join(f.gd, BIN));
    }
    const late = [...dels, ...puts].filter((p) => !shut.has(p) && stampOf(full(p)) !== seen.get(p)); // written since the look at them
    if (late.length) for (const p of (await sort(late)).shut) shut.add(p);
    dels = dels.filter((p) => shut.has(p) || !remove(f, p));
    for (const p of puts) if (isDir(p) && (dels.some((d) => d.startsWith(p + "/")) || !aside(p))) shut.add(p); // a folder with files git ignores where the state has a file
    if (!ms && o.stay && !o.mixed) for (const p of puts.filter((x) => want.get(x)!.was && !there(full(x)))) { // deleted since the look: it does not come back
      strays.push(p);
      puts = puts.filter((x) => x !== p);
    }
    const all = puts.filter((p) => !shut.has(p)), big = ms ? [] : all.flatMap((p) => { const e = want.get(p)!.now!, from = e.mode === "100644" ? o.big?.get(e.sha) : undefined; return from ? [{ p, from }] : []; });
    const bigOnes = new Set(big.map((x) => x.p)), args = ["checkout-index", "-f", "-u", "-q", "-z", "--stdin"];
    const lay = async (files: string[]) => {
      const r = files.length ? await f.run(args, lines(files)) : { code: 0, err: "" };
      if (r.code === 0 || !/smudge filter|external filter/i.test(r.err)) return r.code;
      log(`lfs: ${r.err.trim().slice(0, 300)}`);
      return (await f.run(args, lines(files), { GIT_LFS_SKIP_SMUDGE: "1" })).code;
    };
    const [code, copied] = await together([lay(all.filter((p) => !bigOnes.has(p))), layBig(f, big, seen)]);
    puts = puts.filter((p) => !copied.done.has(p));
    for (const p of copied.late) shut.add(p); // whose it is now is seen at the next try
    const write = all.filter((p) => !copied.done.has(p) && !copied.late.has(p)), r = { code: (await lay(write.filter((p) => bigOnes.has(p)))) || code };
    if (write.length) {
      f.trust();
      const left = new Set((await f.ok(unlike)).split("\0")), miss = write.filter((p) => left.has(p) && !p.includes("\n")), is = await hashes(f, miss);
      // not written, or by half; when git wrote them all, one that is something else was written over by another program since: its own
      const old = miss.filter((p) => { const h = is.get(p); return h !== want.get(p)!.now!.sha && (r.code !== 0 || !h || h === want.get(p)!.was?.sha); }), bytes = await hashes(f, old, ["--no-filters"]);
      puts = [...puts.filter((p) => shut.has(p)), ...old.filter((p) => !bytes.get(p) || bytes.get(p) !== want.get(p)!.now!.sha)];
    }
    if (!dels.length && !puts.length) break;
  }
  return { held: [...dels, ...puts], strays };
}

/** Files written anew may have another length than the folder's own index knows (their line ends), and git takes such a one for
 *  changed without reading it: the index gets to know them again. Its lock is held, nobody else writes it. */
async function knowAgain(f: HeldFolder) {
  const own = path.join(f.gd, "index"), tmp = path.join(f.gd, "focus-again"), env = { GIT_INDEX_FILE: tmp };
  if (!fs.existsSync(own)) return;
  try {
    await fs.promises.copyFile(own, tmp);
    fs.utimesSync(tmp, new Date(), fs.statSync(own).mtime);
    const off = parseRaw((await f.run(["diff-files", "--raw", "-z", "--no-abbrev", "--ignore-submodules=all"], undefined, env)).out).filter((c) => c.was && c.now?.mode === c.was.mode && !isLink(c));
    const is = await hashes(f, off.map((c) => c.p)), same = off.filter((c) => is.get(c.p) === c.was!.sha);
    if (!same.length || (await f.run(["update-index", "-z", "--index-info"], lines(same.map((c) => infoLine(c.p, c.was))), env)).code !== 0) return;
    await f.run(["update-index", "-q", "--refresh"], undefined, env);
    await f.put(tmp);
  } finally { fs.rmSync(tmp, { force: true }); }
}

/** Whatever became of a folder on its way to state `to`: its files are those of `tree` again. What is not. */
export async function putBack(f: HeldFolder, tree: string, to: string, o: Lay = {}): Promise<string[]> {
  if (tree === to) return [];
  try {
    fs.rmSync(`${f.idx}.lock`, { force: true });
    await f.ok(["read-tree", to]);
    const { held } = await layState(f, to, tree, { ...o, mixed: true });
    await knowAgain(f).catch((e) => log(`index of ${f.dir}: ${e}`));
    return held;
  } catch (e) { return [e instanceof Error ? e.message : String(e)]; }
}

/** A laying given up: the same, and what was moved out of its way lies in its place again (what does not is left in `kept`). */
export async function giveUp(f: HeldFolder, tree: string, to: string, leave: Iterable<string>, kept: Kept[], stay = false): Promise<string[]> {
  const back = (at: string) => unkeep(f, kept, at).catch((e) => { log(`${f.dir}: ${e}`); return new Set<string>(); });
  const again = await back(to), late: Kept[] = [], left = await putBack(f, tree, to, { leave: new Set([...leave, ...again]), kept: late, stay });
  await back(tree); // (one in whose place the other state had a folder)
  kept.push(...late);
  return left;
}

/** The index of a folder just laid is dated before its files, and git would read each of them again at every look. That is
 *  done once here, beside the folder's own index: its lock is taken for a moment only, nobody's git command meets it. */
export async function settleIndex(dir: string, stop: () => boolean) {
  for (let i = 0; i < 15 && !stop(); i++) await sleep(100); // (git tells times apart by the second)
  if (stop()) return;
  const gd = await gitDirOf(dir), own = path.join(gd, "index"), tmp = path.join(gd, "focus-settle"), lock = path.join(gd, "index.lock");
  try {
    const was = fs.statSync(own);
    await fs.promises.copyFile(own, tmp);
    fs.utimesSync(tmp, was.atime, was.mtime);
    if ((await git(dir, ["status", "--porcelain", "-uno", "--ignore-submodules=all"], { GIT_INDEX_FILE: tmp, GIT_OPTIONAL_LOCKS: "1" })).code !== 0) return;
    fs.writeFileSync(lock, "", { flag: "wx" });
    try { const now = fs.statSync(own); if (now.mtimeMs === was.mtimeMs && now.size === was.size) fs.renameSync(tmp, own); } finally { fs.rmSync(lock, { force: true }); }
  } catch { /* in use: git reads them again */ } finally { fs.rmSync(tmp, { force: true }); }
}

/** A state kept under a name of Focus's own (refs/focus/...), which no git stash of anybody takes away. */
export async function keepState(f: HeldFolder, s: WorkState, ref: string, label: string) {
  await f.ok(["update-ref", ref, await stateCommit(f, s, label)]);
}
/** The commit such a name is given to. */
export async function stateCommit(f: HeldFolder, s: WorkState, label: string): Promise<string> {
  const staged = s.index === s.base ? "" : (await f.ok(["commit-tree", s.index, "-p", s.head, "-m", "index"])).trim();
  return (await f.ok(["commit-tree", s.tree, "-p", s.head, ...(staged ? ["-p", staged] : []), "-m", label])).trim();
}
/** The state a name of Focus's own keeps. */
export async function stateOf(dir: string, ref: string): Promise<(WorkState & { label: string }) | undefined> {
  const r = await git(dir, ["rev-parse", "-q", "--verify", `${ref}^{commit}`]);
  if (r.code !== 0) return undefined;
  const [head, base, tree] = (await gitOk(dir, ["rev-parse", `${ref}^1`, `${ref}^1^{tree}`, `${ref}^{tree}`])).trim().split(/\s+/);
  const staged = await git(dir, ["rev-parse", "-q", "--verify", `${ref}^2^{tree}`]);
  return { head, base, index: staged.code === 0 ? staged.out.trim() : base, tree, label: (await gitOk(dir, ["log", "-1", "--format=%B", ref])).trim() };
}

/** A tree made of another one by a list of changes. */
async function treeWith(dir: string, gd: string, tree: string | undefined, change: { p: string; e?: Entry }[]): Promise<string> {
  const idx = path.join(gd, `focus-tree-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`), env = { GIT_INDEX_FILE: idx };
  try {
    await gitOk(dir, ["read-tree", tree ?? "--empty"], env);
    if (change.length) await gitOk(dir, ["update-index", "-z", "--index-info"], env, lines(change.map((c) => infoLine(c.p, c.e))));
    return (await gitOk(dir, ["write-tree"], env)).trim();
  } finally { fs.rmSync(idx, { force: true }); }
}

/** A state as an entry of git stash, where the person finds it with any program (new files as git keeps them there). A list another git
 *  is at is waited for some 10 s (git.ts). */
export async function toStash(f: HeldFolder, s: WorkState, label: string, made = stashEntry(f, s, label)): Promise<string> {
  const sha = await made;
  await f.ok(["stash", "store", "-m", label, sha]);
  return sha;
}
/** The same, not in the list yet. */
export async function stashEntry(f: HeldFolder, s: WorkState, label: string): Promise<string> {
  const make = async (tree: string, ...parents: string[]) => (await f.ok(["commit-tree", tree, ...parents.flatMap((p) => ["-p", p]), "-m", label])).trim();
  const [fresh, staged] = await together([between(f.dir, s.index, s.tree).then((l) => l.filter((c) => !c.was)), make(s.index, s.head)]);
  if (!fresh.length) return make(s.tree, s.head, staged);
  const [tracked, news] = await together([treeWith(f.dir, f.gd, s.tree, fresh.map((c) => ({ p: c.p }))), treeWith(f.dir, f.gd, undefined, fresh.map((c) => ({ p: c.p, e: c.now }))).then((t) => make(t))]);
  return make(tracked, s.head, staged, news);
}
/** An entry of git stash as trees: what it was made on, what was staged, and everything it holds. */
export async function fromStash(dir: string, sha: string): Promise<{ base: string; index: string; tree: string }> {
  const [base, index, tracked] = (await gitOk(dir, ["rev-parse", `${sha}^1^{tree}`, `${sha}^2^{tree}`, `${sha}^{tree}`])).trim().split(/\s+/);
  const r = await git(dir, ["ls-tree", "-r", "-z", `${sha}^3`]);
  const news = r.code === 0 ? r.out.split("\0").flatMap((l) => { const m = /^(\d+) blob ([0-9a-f]+)\t([\s\S]+)$/.exec(l); return m ? [{ p: m[3], e: { mode: m[1], sha: m[2] } }] : []; }) : [];
  return { base, index, tree: news.length ? await treeWith(dir, await gitDirOf(dir), tracked, news) : tracked };
}

/**
 * Two works on the same files put together: theirs onto ours, file by file, the text of one changed in both as git merges it.
 * No merge program of the project's is started. clash: files that do not go together; there ours stays (or theirs, asked so).
 */
export async function joinTrees(dir: string, base: string, ours: string, theirs: string, prefer: "ours" | "theirs" = "ours"): Promise<{ tree: string; clash: string[] }> {
  const mine = new Map((await between(dir, base, ours)).map((c) => [c.p, c])), clash: string[] = [];
  let take: { p: string; e?: Entry }[] = [];
  for (const c of await between(dir, base, theirs)) {
    const o = mine.get(c.p);
    if (!o) { take.push({ p: c.p, e: c.now }); continue; }
    if (o.now?.sha === c.now?.sha) continue;
    const e = o.now && c.now && o.was && !isLink(o) && !isLink(c) ? await joinFile(dir, o.was, o.now, c.now) : undefined;
    if (e) { take.push({ p: c.p, e }); continue; }
    clash.push(c.p);
    if (prefer === "theirs") take.push({ p: c.p, e: c.now });
  }
  if (!take.length) return { tree: ours, clash };
  const gd = await gitDirOf(dir), tree = await treeWith(dir, gd, ours, take), asked = new Set(take.map((t) => t.p));
  // a file of one where the other has a folder: git lets the one that comes swallow what was there
  const lost = (await between(dir, ours, tree)).filter((c) => !c.now && !asked.has(c.p)).map((c) => c.p);
  if (!lost.length) return { tree, clash };
  const over = (p: string) => lost.some((l) => l.startsWith(p + "/") || p.startsWith(l + "/"));
  if (prefer === "theirs") return { tree, clash: [...clash, ...lost] };
  clash.push(...take.filter((t) => over(t.p)).map((t) => t.p));
  take = take.filter((t) => !over(t.p));
  return { tree: take.length ? await treeWith(dir, gd, ours, take) : ours, clash };
}
async function joinFile(dir: string, base: Entry, ours: Entry, theirs: Entry): Promise<Entry | undefined> {
  const tmp = fs.mkdtempSync(path.join(await gitDirOf(dir), "focus-join-"));
  try {
    const files = [ours, base, theirs].map((_, i) => path.join(tmp, String(i)));
    for (const [i, e] of [ours, base, theirs].entries()) {
      const text = await gitOk(dir, ["cat-file", "blob", e.sha]);
      if (text.includes("\0") || text.includes("\uFFFD") || text.startsWith("version https://git-lfs")) return undefined; // not a text
      fs.writeFileSync(files[i], text);
    }
    if ((await git(dir, ["merge-file", "-q", ...files])).code !== 0) return undefined;
    return { mode: ours.mode, sha: (await gitOk(dir, ["hash-object", "-w", "--no-filters", "--", files[0]])).trim() };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
