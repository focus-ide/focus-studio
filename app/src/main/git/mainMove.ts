// A branch takes the project's main folder: with its uncommitted work, while the branch that was there goes into a copy of its
// own with its. All that can fail or last is done before the main folder is touched; a step that fails there puts it back.
import * as fs from "fs";
import * as path from "path";
import type { Tab } from "../tabs/tabs";
import { tabs } from "../tabs/tabs";
import { win } from "../core/appState";
import { screenshotPath } from "../core/env";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { sleep } from "../core/processes";
import { tr } from "../core/strings";
import { projectName } from "../projects/projects";
import { setPlace, tellMoved } from "../tabs/tabPlace";
import { titleOf } from "../tabs/tabTitle";
import { runsOn } from "../flow/run";
import { asksPerson, isBusy } from "../members/memberState";
import { typeIn } from "../members/terminalInput";
import { stepIfLong, wayStep } from "./branchWay";
import { copyOfMain, fillCopy, findCopy, openCopy, keepLoose, leaveCopy, looseName, looseOf, ownCopy, placeBranch, tabOfBranch, takeCopy, unfillCopy, worktrees } from "./branchCopies";
import { stuckMove, undoCutMoves } from "./cutMoves";
import * as G from "./git";
import { commitAt, gitDirAt } from "./gitFiles";
import { Held, heldUp } from "./moveWaits";
import { pauseGit, resumeGit } from "./gitPause";
import { runLies } from "./holdWrites";
import { bigFiles, fetchLfs, healLfs, lfsWriting } from "./lfsHeal";
import { type MoveNote, moveNotes, moving, noteKept, noteMove, withRepoLock } from "./repoLock";
import { fillSubmodules, keepSubmodule, leavingSubmodules, moveOut } from "./submodules";
import { leftLabel, leftOn, noteStaying, staying } from "./nobodys";
import {
  between, emptyBin, fromStash, giveUp, HeldFiles, type HeldFolder, hide, holdFolder, isDirtyState, joinTrees, type Kept, KEPT, layState, leaveInUse, readAgain,
  readState, settleIndex, showStaged, stashEntry, together, toStash, type WorkState,
} from "./workState";

/** A jump error for the window: a plain sentence, git's own words under "Details". */
export type JumpError = { message: string; details?: string };
/** What came of a move. from: the copy the branch lay in; late: files written there while it moved; own: where the branch the
 *  tab left is now; aside: the main folder's changes of no tab, in git stash (files: their names). */
export interface Took { from?: string; late: string[]; own?: string; aside?: { label: string; files: string[] } }

const no = (why: string, details?: string): JumpError => ({ message: tr("main.jumpNotStarted", { why }), ...(details ? { details } : {}) });
export const isNo = (r: object): r is JumpError => "message" in r;

/** The tabs that work in the project's main folder: with a branch of theirs, or without one. */
const inMain = (repo: string) => [...tabs.values()].filter((t) => t.repo && !t.thin && !t.review && projectKey(t.repo) === projectKey(repo));

const switchedOut = (t: Tab) => tr("main.switchedOut", { branch: t.branch ?? "" });
/** Tabs whose branch was in the main folder until somebody switched it outside Focus: each gets its branch's copy and hears of it
 *  (why: what happened to the folder, for that tab). */
export async function moveGhosts(repo: string, but?: Tab, why = (t: Tab) => `${switchedOut(t)} ${tr("main.workStays")}`) {
  const at = await G.currentBranch(repo);
  for (const t of inMain(repo)) {
    if (t === but || !t.branch || t.branch === at) continue;
    try {
      const p = await placeBranch(t, repo, t.branch);
      if (!p.thin) continue;
      await setPlace(t, { ...t, project: p.folder, thin: true });
      tellMoved(t, `${why(t)} ${tr("main.nowInCopy", { branch: t.branch, path: p.folder })}`);
    } catch (e) {
      log(`tab ${t.id}: no copy for ${t.branch}: ${e}`);
      tellMoved(t, tr("main.ghostNoCopy", { branch: t.branch, why: e instanceof Error ? e.message : String(e) }));
    }
  }
}

/** Why the move cannot be, found on the way; nothing is touched yet. */
class Refused extends Error { constructor(readonly why: JumpError) { super(why.message); } }
/** Git's own business in one of the folders that forbids to move its work; undefined: none. */
async function unfinished(dirs: string[]): Promise<JumpError | undefined> {
  for (const dir of dirs) if (await G.unfinished(dir)) return no(tr("main.jumpUnfinished", { dir }));
  return undefined;
}
/** A held folder's state. One with conflicts has none. */
const read = (f: HeldFolder, at?: { head: string; base: string }) => readState(f, at).catch(async (e) => {
  throw (await G.git(f.dir, ["ls-files", "-u"])).out.trim() ? new Refused(no(tr("main.jumpConflicts", { dir: f.dir }))) : e;
});
/** The files of the main folder the person has hidden from git (skip-worktree, assume-unchanged): "S path". */
const hiddenIn = async (dir: string) => (await G.gitOk(dir, ["ls-files", "-v", "-z"])).split("\0").filter((l) => /^([a-ln-z]|S) /.test(l));

/** A copy left on no branch, with commits made there on top of its branch: they are the branch's (unless the main folder is on
 *  it: its files would be behind then). Else a branch is made for them: its name. */
async function catchUp(repo: string, dir: string, branch: string, inMainFolder: boolean): Promise<string | undefined> {
  if (await G.currentBranch(dir)) return undefined;
  const ref = `refs/heads/${branch}`, [head, tip] = (await G.gitOk(dir, ["rev-parse", "HEAD", ref])).trim().split(/\s+/);
  if (head !== tip && !inMainFolder && (await G.git(dir, ["merge-base", "--is-ancestor", tip, head])).code === 0) {
    await G.gitOk(repo, ["update-ref", "-m", "focus: commits made in its copy", ref, head, tip]);
    log(`${branch}: commits made on no branch in ${dir} are its own now (${tip.slice(0, 8)} -> ${head.slice(0, 8)})`);
    return undefined;
  }
  return head !== tip ? keepLoose(dir, branch) : undefined;
}

/** What a move is decided by: the main folder's commit and branch, the commit of the branch that comes, where its copy stands and
 *  the branch that one is on. */
interface Spot { head: string; tip: string; cur?: string; copy?: string; copyOn?: string; all: string }
async function spotOf(repo: string, branch: string, from?: string): Promise<Spot> {
  const at = async (dir: string, ...refs: string[]) => {
    const gd = gitDirAt(dir), on = await G.currentBranch(dir), got = refs.map((r) => gd && commitAt(gd, r));
    return { on, at: got.every((c) => c) ? got as string[] : (await G.gitOk(dir, ["rev-parse", ...refs])).trim().split(/\s+/) };
  };
  const [main, copy] = await Promise.all([at(repo, "HEAD", `refs/heads/${branch}`), from ? at(from, "HEAD") : undefined]);
  return { head: main.at[0], tip: main.at[1], cur: main.on, copy: copy?.at[0], copyOn: copy?.on, all: JSON.stringify([main, copy]) };
}
/** Somebody switched a branch or committed while the move was being prepared: it starts over. first: something is to be done
 *  before that, with the folders let go. */
class Moved extends Error { constructor(readonly first?: () => Promise<void>) { super(); } }
/** What the tries of one move tell each other. asked: commits whose big files were sent for; healed: the index of the copy was
 *  brought to its branch; from: where the copy lay; inUse: files of the main folder a program would not let go. */
interface Tries { n: number; asked: Set<string>; inUse: Set<string>; healed?: boolean; from?: string }

/** A move under way: its folders, held; what of their work is kept in git until it is in its place. */
interface Move {
  x: Tab; repo: string; branch: string; stamp: string;
  from?: string;
  at: Spot;
  cur?: string;     // the branch the main folder is on
  holder?: Tab;     // the tab of the one that leaves
  main: HeldFolder; old?: HeldFolder; copy?: HeldFolder;
  kept: { name: string; s: WorkState }[];
  touched: boolean; // the main folder's files are not what they were: what is kept is dropped only when it is in its place
  half: boolean;    // it failed, and not everything could be put back
  aside: Kept[];    // files of nobody's that lay in the way
  outAside: Kept[]; // and in the copy
  loose?: string;   // the branch made for commits the copy had on no branch
  big?: ReturnType<typeof bigFiles>; // the big files the branch that comes has over the one that leaves
  trees: Promise<string[]>; // of the main folder's commit and of the branch's
  spare: string[];  // names in git nobody needs any more
  subs?: boolean;   // the note stays until its submodules are filled
  note: MoveNote;
}
/** Under names of Focus's own git throws nothing of it away; what is what stands in the note (cutMoves.ts). */
const keptRefs = (v: Move, name: string) => (["head", "index", "tree"] as const).map((k) => ({ k, ref: `refs/focus/moves/${v.stamp}/${name}/${k}` }));
async function keep(v: Move, ...works: { name: string; s: WorkState }[]) {
  v.kept = v.kept.filter((k) => !works.some((w) => w.name === k.name));
  const own = works.filter((w) => isDirtyState(w.s));
  if (!own.length) return;
  await G.gitOk(v.repo, ["update-ref", "--stdin"], undefined, own.flatMap((w) => keptRefs(v, w.name).map(({ k, ref }) => `update ${ref} ${w.s[k]}\n`)).join(""));
  v.kept.push(...own);
}
/** That work is where it belongs. */
function placed(v: Move, name: string) {
  const k = v.kept.find((x) => x.name === name);
  v.kept = v.kept.filter((x) => x !== k);
  if (k) v.spare.push(...keptRefs(v, name).map((r) => r.ref));
}
const dropRefs = (repo: string, refs: string[]) => (refs.length ? G.git(repo, ["update-ref", "--stdin"], undefined, refs.map((r) => `delete ${r}\n`).join("")) : undefined);
/** Names left by a Focus that ended before it had dropped them: older than a day, and no note speaks of them. */
async function strayRefs(repo: string): Promise<string[]> {
  const noted = new Set(moveNotes().map((n) => n.stamp)), old = stampOf(Date.now() - 86_400_000);
  return (await G.git(repo, ["for-each-ref", "--format=%(refname)", "refs/focus/moves"])).out.split(/\r?\n/).filter((r) => { const s = r.split("/")[3]; return s && s < old && !noted.has(s); });
}
const stampOf = (at: number) => new Date(at).toISOString().replace(/[:.]/g, "-");

/**
 * The project's main folder takes branch B for tab X (by: the AI that asked, if one did). B's work comes from the copy that
 * holds it; the branch that was there gets a copy with its work if a tab has it, else its changes wait in git stash until that
 * branch is in the main folder again and its new files stay where they are (nobodys.ts). Switched to B outside Focus already, the folder keeps its changes and X's join them. Under the repository's lock.
 * The other tabs' places and the word to their AIs are done here, X's place by the caller in `place`: until all of them have
 * theirs, no AI of the project begins a turn or changes a file (holdWrites.ts). own: X's folder, a copy that has B.
 * Held: somebody writes there now, nothing was begun (moveWaits.ts).
 */
export async function takeMain(x: Tab, repo: string, branch: string, by: string | undefined, place: (took: Took) => Promise<void>, own?: string): Promise<JumpError | Took | Held> {
  const busy = heldUp(x, repo, by);
  if (busy) return (busy.wait.what !== "run" && (await unfinished([repo]))) || new Held(busy); // (a merge left half done is not worth the waiting; one that goes on is)
  const key = projectKey(repo), last = ending.get(key); // the files of the move before this one may still be coming
  hurry.add(key);
  const over = !last || (await stepIfLong(x.id, "last", Promise.race([last.then(() => true), sleep(60_000)])));
  hurry.delete(key);
  if (!over) return no(tr("main.jumpFilling"));
  await undoCutMoves();
  const stuck = stuckMove(repo); // the folder is still between two branches: its files are no work of anybody
  if (stuck) return stuck;
  for (const t: Tries = { n: 0, asked: new Set(), inUse: new Set() }; t.n < 4; t.n++) {
    wayStep(x.id, "");
    const r = await tryMove(x, repo, branch, t, place, by, own);
    if (r) return r;
    log(`jump to ${branch} in ${repo}: once more`);
  }
  return no(tr("main.jumpUnsteady", { dir: repo }));
}

const ending = new Map<string, Promise<unknown>>(); // a project's last move: what still goes on after its answer
const hurry = new Set<string>(); // the next one waits for that: what can be left undone is

/** The branch that leaves is no tab's, but a run of a tab without a branch works in it: that tab gets it, with the copy, so the run and
 *  its uncommitted work stay together. (It has the branch only once the move is over: tellOthers.) */
function runner(x: Tab, repo: string, cur: string): Tab | undefined {
  return tabOfBranch(repo, cur) ? undefined : inMain(repo).find((t) => t !== x && !t.branch && runsOn(t, repo, cur));
}

/** Undefined: what it began with is not so any more; nothing was touched. */
async function tryMove(x: Tab, repo: string, branch: string, tries: Tries, place: (took: Took) => Promise<void>, by?: string, own?: string): Promise<JumpError | Took | Held | undefined> {
  const [all, before] = await Promise.all([worktrees(repo), spotOf(repo, branch)]), cur = before.cur;
  const list = all.filter((w) => projectKey(w.dir) !== projectKey(repo));
  const ownOn = own && list.find((w) => projectKey(w.dir) === projectKey(own))?.branch;
  if (ownOn && ownOn !== branch) return no(tr("main.jumpUnsteady", { dir: own! })); // switched this very moment: its work is another branch's now
  let from = list.find((w) => w.branch === branch)?.dir ?? (x.thin && x.branch === branch ? list.find((w) => !w.branch && projectKey(w.dir) === projectKey(x.project))?.dir : undefined);
  if (from && !ownCopy(from)) {
    if (cur !== branch) return no(tr("main.jumpBranchBusy", { branch, dir: from }));
    from = undefined; // the main folder has the branch as well: the person's own copy stays as it is
  }
  if (tries.n && tries.from !== from) return no(tr("main.jumpUnsteady", { dir: from ?? tries.from! })); // its work is not where it was looked for
  tries.from = from;
  const busyGit = await unfinished(from ? [repo, from] : [repo]);
  if (busyGit) return busyGit;
  // everything that only asks goes at the same time: each start of git costs, up to 0.2 s where an antivirus looks at it
  const key = projectKey(repo), holder = cur && cur !== branch ? inMain(repo).find((t) => t.branch === cur) ?? runner(x, repo, cur) : undefined;
  let big = cur === branch ? undefined : bigFiles(repo, before.head, before.tip);
  const found = holder && findCopy(holder, repo, cur!), thin = [G.isThinCopy(repo), from ? G.isThinCopy(from) : undefined];
  for (const p of [big, found]) p?.catch(() => undefined); // (told of below)
  const treesOf = (s: Spot) => { const p = G.gitOk(repo, ["rev-parse", `${s.head}^{tree}`, `${s.tip}^{tree}`]).then((o) => o.trim().split(/\s+/)); p.catch(() => undefined); return p; };
  let trees = treesOf(before);
  const lfs = lfsWriting(repo);
  if (lfs) await stepIfLong(x.id, "fetch", lfs); // (an LFS repair still writing the main folder ends first)
  const [copy, loose] = await together([found, from ? catchUp(repo, from, branch, cur === branch) : undefined]);
  if (copy && !fs.existsSync(copy.dir)) wayStep(x.id, "copy");
  if (copy) await copyOfMain(holder!, repo, copy, before.head);
  const out = copy?.dir ?? "", at = await spotOf(repo, branch, from);
  if (at.cur !== cur || at.head !== before.head || (at.copyOn && at.copyOn !== branch)) return undefined;
  if (at.tip !== before.tip) { // commits made in its copy are its own now
    trees = treesOf(at);
    if (big) { big = bigFiles(repo, at.head, at.tip); big.catch(() => undefined); }
  }

  const stamp = stampOf(Date.now()), dirs = [repo, from, out].filter((d): d is string => !!d);
  const isThin = (d: string) => (d === repo ? thin[0] : d === from ? thin[1] : copy?.thin === undefined ? undefined : Promise.resolve(copy.thin));
  const held: HeldFolder[] = [];
  let v: Move | undefined, came: Came | JumpError | undefined, first: Moved["first"];
  await pauseGit(repo); // the project's background git reads wait
  moving.add(key); // whoever is free now stays so until the folders are what the tabs are told of
  try {
    wayStep(x.id, "");
    const got = await Promise.allSettled(dirs.map((d) => holdFolder(d, isThin(d), () => wayStep(x.id, "lock"))));
    for (const g of got) if (g.status === "fulfilled" && typeof g.value !== "string") held.push(g.value);
    for (const g of got) if (g.status === "rejected") throw g.reason; else if (typeof g.value === "string") return no(g.value);
    wayStep(x.id, "");
    const [begun, foreign] = await together([unfinished(from ? [repo, from] : [repo]), copy?.clean ? G.isDirty(out) : false]);
    const busy = heldUp(x, repo, by); // somebody may have begun while the move was being prepared
    if (begun || busy) return begun ?? new Held(busy!);
    if (foreign) return undefined; // somebody works in the idle copy: the branch that leaves gets another
    const note: MoveNote = { repo, stamp, branch, locks: held.map((f) => path.join(f.gd, "index.lock")), copy: out || undefined, aside: [], copyAside: [] };
    v = { x, repo, branch, stamp, from, at, cur, holder, main: held[0], old: from ? held[1] : undefined, copy: out ? held.at(-1) : undefined, kept: [], touched: false, half: false, aside: note.aside!, outAside: note.copyAside!, loose, big, trees, spare: [], note };
    noteMove(note);
    came = await carry(v, tries);
  } catch (e) {
    if (e instanceof Moved) first = e.first; else if (e instanceof Refused) came = e.why; else { log(`jump failed: ${e}`); came = failed(v, e); }
  } finally {
    for (const f of held) { f.release(); emptyBin(f.gd); }
    if (v) {
      if (!v.touched) await dropRefs(repo, v.kept.flatMap((k) => keptRefs(v!, k.name).map((r) => r.ref)));
      const half = v.touched && (v.half || v.kept.length > 0), subs = !half && !!came && !isNo(came) && fs.existsSync(path.join(repo, ".gitmodules")); // cutMoves.ts goes on with either
      v.subs = subs;
      noteMove(half ? { ...v.note, half } : subs ? { repo, stamp, branch, locks: [], subs } : v.note, !half && !subs);
    }
    if (!came || isNo(came)) { moving.delete(key); resumeGit(repo); }
  }
  if (first) try { await first(); } catch (e) { if (e instanceof Refused) return e.why; throw e; }
  if (!came || isNo(came)) return came;
  log(`jump: ${branch} -> main folder${out ? `, ${cur} -> ${came.stuck ? "git stash" : out}` : ""}${came.aside ? `; set aside: ${came.aside.files.length} files "${came.aside.label}"` : ""}`);
  const fill = afterMove(v!), end = Promise.all([fill, strayRefs(repo).then((old) => dropRefs(repo, [...v!.spare, ...old])), ...dirs.map((d) => settleIndex(d, () => hurry.has(key)).catch((e) => log(`index of ${d}: ${e}`)))]).finally(() => { if (ending.get(key) === end) ending.delete(key); });
  ending.set(key, end);
  for (const t of new Set([x, ...(cur === branch ? [] : inMain(repo))])) { t.moves = (t.moves ?? 0) + 1; t.formerly = t.project; } // none of their AIs has heard of it yet
  const took: Took = { from, late: came.late, own: holder === x && !came.stuck ? out : undefined, aside: came.aside };
  try {
    try { await place(took); } finally { await tellOthers(v!, came, out).catch((e) => log(`jump: ${e}`)); }
    await stepIfLong(x.id, "subs", Promise.race([fill, sleep(20_000)])); // (the index is nobody's to wait for)
  } finally { moving.delete(key); resumeGit(repo); }
  return took;
}

/** What the folders' part of a move came to. stuck: the work of the branch that left is in git stash under this name, its copy
 *  could not take it; loose: the branch that keeps the commits the main folder stood on; subs: work in submodules waits for the
 *  branch that left; held: the work of the folder did not get into git stash either, Focus keeps it and tries again; back: files
 *  whose changes waited for this branch and are in the folder again; unfit: those that do not go together with it as it is now. */
interface Came { late: string[]; aside?: Took["aside"]; stuck?: string; loose?: string; subs?: boolean; held?: string; back?: string[]; unfit?: { label: string; files: string[] }[] }

/** The new files of a work that the state to come has not. */
async function newIn(repo: string, { index, tree }: WorkState, to: string) {
  const go = new Set((await between(repo, tree, to)).filter((c) => !c.now).map((c) => c.p));
  return new Set((await between(repo, index, tree)).filter((c) => !c.was && go.has(c.p)).map((c) => c.p));
}

async function carry(v: Move, tries: Tries): Promise<Came | JumpError> {
  const { repo, branch, at, cur, holder, main: m, old, copy } = v, already = cur === branch, foreign = !already && !holder;
  const steady = async () => { if ((await spotOf(repo, branch, v.from)).all !== at.all) throw new Moved(); };
  const name = (b: string, t?: Tab) => tr("main.stashTab", { branch: b, title: t ? titleOf(t) : projectName(repo), stamp: v.stamp });
  const label = already ? name(branch) : holder ? name(cur!, holder) : leftLabel(cur ?? looseName(at.head), v.stamp);
  const [base, text] = await v.trees;
  const [ours, theirs, shy, lefts] = await together([read(m, { head: at.head, base }), old ? read(old, at.copy === at.tip ? { head: at.tip, base: text } : undefined) : undefined, m.thin ? [] : hiddenIn(repo), leftOn(repo, branch), steady()]);

  // What the folder is to hold: the branch with its work. On that branch already, its own changes stay and the work of the copy
  // joins them; where the two do not go together the copy's is there and the folder's own is set aside.
  let to = already ? ours.tree : text, index = already ? ours.index : text;
  const clash = new Set<string>();
  let aimed: Promise<void> | undefined;
  const back: string[] = [], unfit: NonNullable<Came["unfit"]> = [], settledLefts: string[] = [];
  const aim = () => (aimed ??= join().then(joinLefts));
  /** What nobody made on this branch and waited for it comes along, if all of it goes together with the branch. */
  const joinLefts = async () => {
    for (const l of lefts) {
      const s = await fromStash(repo, l.sha), names = [...new Set([...(await between(repo, s.base, s.tree)), ...(await between(repo, s.base, s.index))].map((c) => c.p))];
      const [t, i] = [await joinTrees(repo, s.base, to, s.tree), await joinTrees(repo, s.base, index, s.index)], off = [...new Set([...t.clash, ...i.clash])];
      if (off.length) { unfit.push({ label: l.label, files: off }); continue; }
      to = t.tree; index = i.tree;
      back.push(...names); settledLefts.push(l.sha);
    }
  };
  const join = async () => {
    if (!theirs || !isDirtyState(theirs)) return;
    if (theirs.base === to) to = theirs.tree;
    else { const j = await joinTrees(repo, theirs.base, to, theirs.tree, "theirs"); to = j.tree; for (const p of j.clash) clash.add(p); }
    if (theirs.base === index) index = theirs.index;
    else { const j = await joinTrees(repo, theirs.base, index, theirs.index, "theirs"); index = j.tree; for (const p of j.clash) clash.add(p); }
  };
  /** The copy's index is that of an older commit: its branch got commits in another folder. What it shows as staged is nobody's. */
  const behind = async () => {
    if (!theirs || theirs.index === theirs.base || at.copyOn !== branch || !(await G.staleAt(old!.dir, theirs.index))) return;
    const stays = (e: unknown) => new Refused(no(tr("main.copyBehind", { branch, dir: old!.dir }), String(e)));
    if (tries.healed) throw stays("its index is behind its branch");
    throw new Moved(async () => { tries.healed = true; try { await G.healStaleIndex(old!.dir, branch); } catch (e) { throw stays(e); } });
  };
  if (!already && ours.tree !== ours.index) await leaveInUse(m, ours, async () => { await aim(); return to; }, tries.inUse, foreign || staying(m.common), () => wayStep(v.x.id, "held"));
  wayStep(v.x.id, "");
  const subs = ours.nested.length > 0 || fs.existsSync(path.join(repo, ".gitmodules")); // (their folders may change under a look at the files)
  const opening = copy && holder ? { tree: ours.tree, done: openCopy(copy, ours).catch(() => undefined) } : undefined;
  const works = [{ name: "main", s: ours }, ...(theirs ? [{ name: "copy", s: theirs }] : [])];
  const [leaving, look, big] = await together([already ? [] : leavingSubmodules(m, ours.head, at.tip, ours.nested),
    subs ? undefined : readAgain(m, ours.index, ours.tree, true),
    v.big, opening?.done, aim(), keep(v, ...works), behind()]);
  if (big?.lack && !tries.asked.has(at.tip)) throw new Moved(() => { tries.asked.add(at.tip); wayStep(v.x.id, "fetch"); return fetchLfs(repo, at.tip, big.lack); });
  if (clash.size && !already) return no(tr("main.copyBehind", { branch, dir: v.from! }), [...clash].slice(0, 200).join("\n")); // (its copy stood on older commits)
  if (typeof leaving === "string") return no(tr("main.jumpSubmodule", { path: leaving, branch }));
  // files the person has hidden from git (skip-worktree, assume-unchanged) stay as they are
  const hidden = shy, leave = hidden.map((l) => l.slice(2));

  const undo: (() => void)[] = [], own = cur ?? looseName(ours.head);
  let started = false, inSubs = false, turned = false, last = look?.look;
  // the copy for the branch that leaves is filled while the main folder changes its files; it gets the branch at the end
  const bare = ({ head, base, index: i, tree }: WorkState): WorkState => ({ head, base, index: i, tree });
  let filled: Promise<unknown> | undefined, seen: ReturnType<typeof readAgain> | undefined, entry: Promise<string> | undefined;
  const settled = () => Promise.allSettled([filled, seen, entry]);
  try {
    for (const s of leaving) if (await keepSubmodule(`${repo}/${s.p}`, own, s.own)) inSubs = true;
    // what was written meanwhile goes along: again until the folder holds still for the time of one look (an editor may never)
    for (let i = 0; i < 6; i++) {
      const more = (i === 0 && !leaving.length && look) || (await readAgain(m, ours.index, ours.tree, true));
      last = more.look;
      await steady();
      if (more.tree === ours.tree) break;
      if (already) { const j = await joinTrees(repo, ours.tree, to, more.tree); to = j.tree; for (const p of j.clash) clash.add(p); }
      ours.tree = more.tree;
      await keep(v, works[0]);
    }
    noteMove(v.note = { ...v.note, laying: { cur, ours: bare(ours), to, index, hidden, label: already && !clash.size ? undefined : label }, old: old && theirs ? { dir: old.dir, s: bare(theirs) } : undefined });
    started = v.touched = true;
    wayStep(v.x.id, "files");
    if (copy && holder) filled = fillCopy(copy, ours, v.outAside, opening!.tree === ours.tree ? await opening!.done : undefined, false, () => noteKept(v.note, v.outAside.at(-1)!, true)).then(() => "", (e) => e);
    else if (isDirtyState(ours) && !already) entry = stashEntry(m, ours, label);
    if (old && theirs) seen = readAgain(old, theirs.index, theirs.tree);
    void settled();
    for (const s of leaving) if (s.gone) undo.unshift(moveOut(m, s.p));
    const r = await layState(m, ours.tree, to, { leave: new Set(leave), kept: v.aside, big: big?.here, look: last, moved: () => noteKept(v.note, v.aside.at(-1)!, false),
      waits: () => wayStep(v.x.id, "held") });
    if (r.held.length) throw new HeldFiles(repo, r.held);
    if (screenshotPath && process.env.FOCUS_SELFTEST_JUMP_FAIL === "after-checkout") throw new Error("test failure after checkout");
    wayStep(v.x.id, "files");
    await together([showStaged(m, to, index).then(() => hide(m, hidden)),
      already ? undefined : G.gitOk(repo, ["symbolic-ref", "-m", `focus: jump to ${branch}`, "HEAD", `refs/heads/${branch}`]).then(() => { turned = true; })]);
    await m.swap();
  } catch (e) {
    if (turned && (await G.git(repo, cur ? ["symbolic-ref", "HEAD", `refs/heads/${cur}`] : ["update-ref", "--no-deref", "HEAD", ours.head])).code !== 0) v.half = true; // the branch is there: so stay its files
    log(`jump failed: ${e instanceof Error ? e.message : e}${started && !v.half ? "; putting back" : ""}`);
    await settled();
    if (v.half) throw e;
    if (started) {
      wayStep(v.x.id, "back");
      const [left] = await together([giveUp(m, ours.tree, to, leave, v.aside), filled && unfillCopy(copy!, ours, v.outAside).catch((u) => log(`the copy ${copy!.dir}: ${u}`))]);
      for (const fn of undo) try { fn(); } catch (u) { left.push(String(u)); }
      if (left.length) log(`not put back: ${left.join(", ")}`);
      v.half = v.touched = left.length > 0;
    }
    const news = started && !v.half && !already && e instanceof HeldFiles && e.dir === repo ? await newIn(repo, ours, to) : undefined;
    if (leaving.length) { const bad = await fillSubmodules(repo, ours.head, own, true).catch((u) => [String(u)]); if (bad.length) log(`submodules of ${repo}: ${bad.join("; ")}`); } // what waited in them
    if (news && (e as HeldFiles).files.every((p) => news.has(p) && !tries.inUse.has(p))) throw new Moved(async () => { for (const p of (e as HeldFiles).files) tries.inUse.add(p); }); // taken by a program meanwhile: once more without them
    throw e;
  }
  if (already && !clash.size) placed(v, "main"); // it is in the folder, joined with what came
  noteMove(v.note = { ...v.note, done: true });

  // The main folder is done. What follows does not undo it: work that does not get to its place stays in git stash.
  const came: Came = { late: [], subs: inSubs, ...(back.length ? { back } : {}), ...(unfit.length ? { unfit } : {}) };
  for (const sha of settledLefts) await G.stashDrop(repo, sha).catch((e) => log(`${sha.slice(0, 8)} is in the folder again and still in git stash: ${e}`));
  if (!already) try { noteStaying(m.common, m.stays); } catch (e) { log(`new files that stay in ${repo}: ${e}`); }
  const take = async () => { const e = await filled; if (e) throw e; await takeCopy(copy!, cur!); };
  await Promise.all([
    old && theirs ? leaveCopy(old, theirs, branch, seen).then((late) => { came.late = late; }).catch((e) => log(`the former copy ${old.dir}: ${e}`)).then(() => placed(v, "copy")) : undefined,
    filled ? take().catch((e) => { log(`${cur}: its work did not get into ${copy!.dir}: ${e}`); if (isDirtyState(ours)) came.stuck = label; }) : undefined,
  ]);
  try {
    if (came.stuck) {
      noteMove(v.note = { ...v.note, copy: undefined }); // git stash is its place now, whatever becomes of the copy
      await toStash(m, ours, label);
    }
    else if (!(copy && holder) && isDirtyState(ours) && (!already || clash.size)) {
      const files = already ? [...clash] : [...new Set([...(await between(repo, ours.base, ours.tree)), ...(await between(repo, ours.base, ours.index))].map((c) => c.p))];
      await toStash(m, ours, label, entry);
      came.aside = { label, files };
    }
    placed(v, "main");
  } catch (e) { log(`"${label}" is not in git stash yet: ${e}`); came.held = label; } // git keeps it: cutMoves.ts puts it there
  if (!cur) came.loose = await looseOf(repo, ours.head, inSubs);
  return came;
}

/** Why the move did not happen, in the person's words. */
function failed(v: Move | undefined, e: unknown): JumpError {
  const details = e instanceof Error ? e.message : String(e), said = v && (v.aside.length || v.outAside.length) ? " " + asideWord(v) : "";
  return { message: tr(v?.half ? "main.jumpHalf" : e instanceof HeldFiles ? "main.jumpFailedHeld" : "main.jumpFailedHuman", { branch: v?.branch ?? "" }) + said, details };
}
/** Of the files that lay in the way and belong to no branch: where they are now. */
const asideWord = (v: Move) => {
  const all = [...v.aside, ...v.outAside];
  return tr("main.movedAside", { files: all.slice(0, 8).map((k) => k.p).join(", ") + (all.length > 8 ? ` +${all.length - 8}` : ""), path: path.join(v.main.common, KEPT) });
};

/** The chat does not reach a participant of a workflow: one at work would read on in the main folder, in another branch than its run's. */
function tellRuns(t: Tab, repo: string, branch: string) {
  for (const m of t.workers ?? []) {
    const lies = m.pty && !m.worker?.home && isBusy(m) && !asksPerson(m) && runLies(m);
    if (lies) typeIn(m, `[Focus] Branch '${branch}' was switched to in the project's main folder (${repo}). ${lies}`);
  }
}

/** The other tabs of the project: where their branch is now, whose branch took the folder they look at. */
async function tellOthers(v: Move, came: Came, out: string) {
  const { x, repo, branch, holder } = v, title = titleOf(x);
  if (holder && holder !== x && !came.stuck) {
    const without = !holder.branch;
    await setPlace(holder, { ...holder, ...(without ? { branch: v.cur, parent: await G.parentRef(repo) } : {}), project: out, thin: true });
    tellMoved(holder, tr("main.jumpedOut", { branch: holder.branch ?? "", path: out, other: branch, title }) + (without ? " " + tr("main.runAlong") : ""));
    tellRuns(holder, repo, branch);
  }
  const aside = came.stuck ?? came.aside?.label, said = came.held ? tr("main.workHeld") : aside ? tr("main.mainTakenStash", { label: aside }) : "", taken = tr("main.mainTaken", { branch, title });
  await moveGhosts(repo, x, (t) => `${t === holder ? taken : switchedOut(t)} ${said || tr("main.workStays")}`);
  for (const t of inMain(repo)) if (t !== x && !t.branch) {
    tellMoved(t, taken + (said ? " " + said : ""));
    tellRuns(t, repo, branch);
  }
  if (came.held || (came.stuck && holder === x)) tellMoved(x, said);
  if (came.held) void stashLater(x, repo, came.held);
  if (came.subs) tellMoved(holder ?? x, tr("main.subsWait", { branch: v.cur ?? came.loose ?? "" }));
  for (const b of [came.loose, v.loose]) if (b) tellMoved(x, tr("main.looseKept", { branch: b }));
  if (v.aside.length || v.outAside.length) tellMoved(x, asideWord(v));
  // no tab made these: they are nothing to ask the person about, the AIs of the tab know where to look
  const few = (l: string[]) => l.slice(0, 8).join(", ") + (l.length > 8 ? ` +${l.length - 8}` : ""), cleft = came.aside && v.cur === branch;
  if (came.aside) tellMoved(x, tr(cleft ? "main.asideClash" : "main.asideLeft", { label: came.aside.label, files: few(came.aside.files), branch: v.cur ?? "" }));
  if (came.back) tellMoved(x, tr("main.leftBack", { files: few(came.back) }));
  for (const u of came.unfit ?? []) tellMoved(x, tr("main.leftUnfit", { label: u.label, files: few(u.files) }));
  if (v.main.stays.size && v.cur !== branch) tellMoved(x, tr("main.newStay", { files: few([...v.main.stays]), path: repo }));
  const stay = [...v.main.inUse, ...v.main.shut].filter((p) => !v.main.stays.has(p));
  if (stay.length && v.cur !== branch) for (const t of new Set([x, holder ?? x])) tellMoved(t, tr("main.inUseStay", { files: stay.slice(0, 8).join(", ") + (stay.length > 8 ? ` +${stay.length - 8}` : ""), path: repo }));
}

/** What could not get into git stash (another git was at it all the time) gets there a little later. */
async function stashLater(x: Tab, repo: string, label: string) {
  for (const s of [30, 60, 300, 900]) {
    await sleep(s * 1000);
    await withRepoLock(repo, undoCutMoves);
    if (stuckMove(repo)) continue;
    if (tabs.has(x.id) && (await G.git(repo, ["stash", "list", "--format=%gs"])).out.includes(label)) tellMoved(x, tr("main.mainTakenStash", { label }));
    return;
  }
}

/** The branch being in place: the submodules it has are filled, LFS files left as pointers get their content; what did not work
 *  is told in the tab. */
async function afterMove({ x, repo, branch, at, stamp, subs }: Move) {
  const bad = await fillSubmodules(repo, at.tip, branch).catch((e) => [String(e)]);
  if (subs) noteMove({ repo, stamp, branch }, true);
  if (bad.length) { log(`submodules of ${repo}: ${bad.join("; ")}`); win?.webContents.send("tab-jump", x.id, { message: tr("main.submoduleNotFilled"), details: bad.join("\n") }); }
  void healLfs(repo, x);
}
