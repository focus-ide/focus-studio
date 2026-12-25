// A branch takes the project's main folder: with its uncommitted work, while the branch that was there goes into a copy of its
// own with its. All that can fail or last is done before the main folder is touched; a step that fails there puts it back.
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
import { atWork } from "./atWork";
import { copyDirFor, copyOfMain, fillCopy, keepLoose, leaveCopy, looseName, looseOf, ownCopy, placeBranch, worktrees } from "./branchCopies";
import { stuckMove, undoCutMoves } from "./cutMoves";
import * as G from "./git";
import { pauseGit, resumeGit } from "./gitPause";
import { fetchLfs, healLfs, lfsHeals } from "./lfsHeal";
import { type MoveNote, moving, noteMove } from "./repoLock";
import { fillSubmodules, keepSubmodule, leavingSubmodules, moveOut } from "./submodules";
import {
  between, emptyBin, gitDirOf, giveUp, HeldFiles, type HeldFolder, hide, holdFolder, isDirtyState, joinTrees, type Kept, KEPT, keepState, layState, readAgain,
  readState, settleIndex, showStaged, together, toStash, type WorkState,
} from "./workState";

/** A jump error for the window: a plain sentence, git's own words under "Details". */
export type JumpError = { message: string; details?: string };
/** What came of a move. from: the copy the branch lay in; late: files written there while it moved; own: where the branch the
 *  tab left is now; aside: the main folder's changes of no tab, in git stash. */
export interface Took { from?: string; late: string[]; own?: string; aside?: { sha: string; label: string; files: number } }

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

/** Git's own business in a folder that forbids to move its work; undefined: none. */
async function busyGit(dir: string): Promise<JumpError | undefined> {
  const [clash, half] = await Promise.all([G.git(dir, ["ls-files", "-u"]), G.unfinished(dir)]);
  return clash.out.trim() ? no(tr("main.jumpConflicts", { dir })) : half ? no(tr("main.jumpUnfinished", { dir })) : undefined;
}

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

/** What a move is decided by: the main folder's commit and branch, the commit of the branch that comes, where its copy stands. */
interface Spot { head: string; tip: string; cur?: string; all: string }
async function spotOf(repo: string, branch: string, from?: string): Promise<Spot> {
  const at = (dir: string, ...refs: string[]) => G.gitOk(dir, ["rev-parse", "HEAD", ...refs, "--symbolic-full-name", "HEAD"]);
  const [main, copy] = await Promise.all([at(repo, `refs/heads/${branch}`), from ? at(from) : ""]);
  const [head, tip, on] = main.trim().split(/\s+/);
  return { head, tip, cur: on.startsWith("refs/heads/") ? on.slice(11) : undefined, all: main + copy };
}
/** Somebody switched a branch or committed while the move was being prepared: it starts over. */
class Moved extends Error {}

/** A move under way: its folders, held; what of their work is kept in git until it is in its place. */
interface Move {
  x: Tab; repo: string; branch: string; stamp: string;
  from?: string;
  at: Spot;
  cur?: string;     // the branch the main folder is on
  holder?: Tab;     // the tab of the one that leaves
  main: HeldFolder; old?: HeldFolder; copy?: HeldFolder;
  kept: { name: string; f: HeldFolder; s: WorkState; ref: string; label: string }[];
  touched: boolean; // the main folder's files are not what they were: what is kept is dropped only when it is in its place
  half: boolean;    // it failed, and not everything could be put back
  aside: Kept[];    // files of nobody's that lay in the way
  loose?: string;   // the branch made for commits the copy had on no branch
  note: MoveNote;
}
async function keep(v: Move, f: HeldFolder, s: WorkState, name: string, label: string) {
  const ref = `refs/focus/moves/${v.stamp}/${name}`;
  v.kept = v.kept.filter((k) => k.name !== name);
  if (!isDirtyState(s)) return;
  await keepState(f, s, ref, label);
  v.kept.push({ name, f, s, ref, label });
}
/** That work is where it belongs. */
async function placed(v: Move, name: string) {
  const k = v.kept.find((x) => x.name === name);
  v.kept = v.kept.filter((x) => x !== k);
  if (k) await G.git(v.repo, ["update-ref", "-d", k.ref]);
}

/**
 * The project's main folder takes branch B for tab X (by: the AI that asked, if one did). B's work comes from the copy that
 * holds it; the branch that was there gets a copy with its work if a tab has it, else its changes go to git stash ("set
 * aside"). Switched to B outside Focus already, the folder keeps its changes and X's join them. Under the repository's lock.
 * The other tabs' places and the word to their AIs are done here, X's by the caller.
 */
export async function takeMain(x: Tab, repo: string, branch: string, by?: string): Promise<JumpError | Took> {
  const busy = heldUp(x, repo, by);
  if (busy) return busy;
  const last = ending.get(projectKey(repo)); // the files of the move before this one may still be coming
  if (last && !(await Promise.race([last.then(() => true), sleep(60_000)]))) return no(tr("main.jumpFilling"));
  await undoCutMoves();
  const stuck = stuckMove(repo); // the folder is still between two branches: its files are no work of anybody
  if (stuck) return stuck;
  for (let i = 0; i < 3; i++) {
    const r = await tryMove(x, repo, branch, by);
    if (r) return r;
    log(`jump: a branch or a commit of ${repo} changed meanwhile; once more`);
  }
  return no(tr("main.jumpUnsteady", { dir: repo }));
}

/** An AI in the middle of its work where the move would change files. */
function heldUp(x: Tab, repo: string, by?: string): JumpError | undefined {
  const who = atWork(inMain(repo).filter((t) => t !== x), x, by);
  return who && { message: tr(who.here ? "main.jumpAtWorkHere" : who.asks ? "main.jumpAsks" : "main.jumpAtWork", { title: who.title, ai: who.ai }) };
}
const ending = new Map<string, Promise<unknown>>(); // a project's last move: what still goes on after its answer

/** Undefined: what it began with is not so any more; nothing was touched. */
async function tryMove(x: Tab, repo: string, branch: string, by?: string): Promise<JumpError | Took | undefined> {
  const [all, before] = await Promise.all([worktrees(repo), spotOf(repo, branch)]), cur = before.cur;
  const list = all.filter((w) => projectKey(w.dir) !== projectKey(repo));
  let from = list.find((w) => w.branch === branch)?.dir ?? (x.thin && x.branch === branch ? list.find((w) => !w.branch && projectKey(w.dir) === projectKey(x.project))?.dir : undefined);
  if (from && !ownCopy(from)) {
    if (cur !== branch) return no(tr("main.jumpBranchBusy", { branch, dir: from }));
    from = undefined; // the main folder has the branch as well: the person's own copy stays as it is
  }
  const [why, whyCopy] = await together([busyGit(repo), from ? busyGit(from) : undefined, lfsHeals.get(projectKey(repo))]); // (an LFS repair still writing the main folder ends first)
  if (why ?? whyCopy) return why ?? whyCopy;
  let loose: string | undefined;
  if (from) {
    try { await G.healStaleIndex(from, branch); } catch (e) { return no(tr("main.copyBehind", { branch, dir: from }), String(e)); }
    loose = await catchUp(repo, from, branch, cur === branch);
  }
  const at = await spotOf(repo, branch, from);
  if (at.cur !== cur || at.head !== before.head) return undefined;
  const holder = cur && cur !== branch ? inMain(repo).find((t) => t.branch === cur) : undefined;
  const makeCopy = async (t: Tab) => { const dir = await copyDirFor(t, repo, cur!); await copyOfMain(t, repo, dir, at.head); return dir; };
  const [out] = await together([holder ? makeCopy(holder) : "", cur === branch ? undefined : fetchLfs(repo, at.head, at.tip)]);

  const stamp = new Date().toISOString().replace(/[:.]/g, "-"), dirs = [repo, from, out].filter((d): d is string => !!d), gits = await Promise.all(dirs.map(gitDirOf));
  const held: HeldFolder[] = [], key = projectKey(repo);
  let v: Move | undefined, came: Came | JumpError | undefined;
  await pauseGit(repo); // the project's background git reads wait
  moving.add(key); // whoever is free now stays so until the folders are what the tabs are told of
  try {
    const got = await Promise.allSettled(dirs.map((d, i) => holdFolder(d, gits[i])));
    for (const g of got) if (g.status === "fulfilled" && typeof g.value !== "string") held.push(g.value);
    for (const g of got) if (g.status === "rejected") throw g.reason; else if (typeof g.value === "string") return no(g.value);
    const busy = heldUp(x, repo, by); // somebody may have begun while the move was being prepared
    if (busy) return busy;
    const note: MoveNote = { repo, stamp, branch, locks: held.map((f) => path.join(f.gd, "index.lock")), copy: out || undefined };
    v = { x, repo, branch, stamp, from, at, cur, holder, main: held[0], old: from ? held[1] : undefined, copy: out ? held.at(-1) : undefined, kept: [], touched: false, half: false, aside: [], loose, note };
    noteMove(note);
    came = await carry(v);
  } catch (e) {
    log(`jump failed: ${e}`);
    if (!(e instanceof Moved)) came = failed(v, e);
  } finally {
    for (const f of held) { f.release(); emptyBin(f.gd); }
    if (v) {
      if (!v.touched) await Promise.all(v.kept.map((k) => G.git(repo, ["update-ref", "-d", k.ref])));
      const half = v.touched && (v.half || v.kept.length > 0); // cutMoves.ts goes on with it
      noteMove(half ? { ...v.note, half } : v.note, !half);
    }
    resumeGit(repo);
    if (!came || isNo(came)) moving.delete(key);
  }
  if (!came || isNo(came)) return came;
  log(`jump: ${branch} -> main folder${out ? `, ${cur} -> ${came.stuck ? "git stash" : out}` : ""}${came.aside ? `; set aside: ${came.aside.files} files "${came.aside.label}"` : ""}`);
  try { await tellOthers(v!, came, out); } catch (e) { log(`jump: ${e}`); } finally { moving.delete(key); }
  const end = Promise.all([afterMove(v!), ...dirs.map((d) => settleIndex(d).catch((e) => log(`index of ${d}: ${e}`)))]).finally(() => { if (ending.get(key) === end) ending.delete(key); });
  ending.set(key, end);
  await Promise.race([end, sleep(20_000)]);
  return { from, late: came.late, own: holder === x && !came.stuck ? out : undefined, aside: came.aside };
}

/** What the folders' part of a move came to. stuck: the work of the branch that left is in git stash under this name, its copy
 *  could not take it; loose: the branch that keeps the commits the main folder stood on; subs: work in submodules waits for the
 *  branch that left. */
interface Came { late: string[]; aside?: Took["aside"]; stuck?: string; loose?: string; subs?: boolean }

async function carry(v: Move): Promise<Came | JumpError> {
  const { repo, branch, at, cur, holder, main: m, old, copy } = v, already = cur === branch;
  const steady = async () => { if ((await spotOf(repo, branch, v.from)).all !== at.all) throw new Moved(); };
  const name = (b: string, t?: Tab) => tr("main.stashTab", { branch: b, title: t ? titleOf(t) : projectName(repo), stamp: v.stamp });
  const label = already ? name(branch) : holder ? name(cur!, holder) : tr("main.stashForeignLabel", { branch, stamp: v.stamp });
  const [ours, theirs, text] = await together([readState(m), old ? readState(old) : undefined, G.gitOk(repo, ["rev-parse", `${at.tip}^{tree}`]).then((o) => o.trim()), steady()]);
  await together([keep(v, m, ours, "main", label), theirs ? keep(v, old!, theirs, "copy", name(branch, v.x)) : undefined]);

  // What the folder is to hold: the branch with its work. On that branch already, its own changes stay and the work of the copy
  // joins them; where the two do not go together the copy's is there and the folder's own is set aside.
  let to = already ? ours.tree : text, index = already ? ours.index : text;
  const clash = new Set<string>();
  if (theirs && isDirtyState(theirs)) {
    if (theirs.base === to) to = theirs.tree;
    else { const j = await joinTrees(repo, theirs.base, to, theirs.tree, "theirs"); to = j.tree; for (const p of j.clash) clash.add(p); }
    if (theirs.base === index) index = theirs.index;
    else { const j = await joinTrees(repo, theirs.base, index, theirs.index, "theirs"); index = j.tree; for (const p of j.clash) clash.add(p); }
    if (clash.size && !already) return no(tr("main.copyBehind", { branch, dir: v.from! }), [...clash].slice(0, 200).join("\n")); // (its copy stood on older commits)
  }

  const [leaving, flags] = await together([already ? [] : leavingSubmodules(m, ours.head, at.tip, ours.nested), m.thin ? "" : m.ok(["ls-files", "-v", "-z"])]);
  if (typeof leaving === "string") return no(tr("main.jumpSubmodule", { path: leaving, branch }));
  // files the person has hidden from git (skip-worktree, assume-unchanged) stay as they are
  const hidden = flags.split("\0").filter((l) => /^[a-zS] /.test(l)), leave = hidden.map((l) => l.slice(2));

  const back: (() => void)[] = [], own = cur ?? looseName(ours.head);
  let started = false, inSubs = false;
  try {
    for (const s of leaving) if (await keepSubmodule(`${repo}/${s.p}`, own, s.own)) inSubs = true;
    // what was written meanwhile goes along: again until the folder holds still for the time of one look (an editor may never)
    for (let i = 0; i < 6; i++) {
      const [more] = await together([readAgain(m, ours.index, ours.tree), steady()]);
      if (more.tree === ours.tree) break;
      if (already) { const j = await joinTrees(repo, ours.tree, to, more.tree); to = j.tree; for (const p of j.clash) clash.add(p); }
      ours.tree = more.tree;
      await keep(v, m, ours, "main", label);
    }
    const bare = ({ head, base, index: i, tree }: WorkState): WorkState => ({ head, base, index: i, tree });
    noteMove(v.note = { ...v.note, laying: { cur, ours: bare(ours), to, index, hidden }, old: old && theirs ? { dir: old.dir, s: bare(theirs) } : undefined });
    started = v.touched = true;
    for (const s of leaving) if (s.gone) back.unshift(moveOut(m, s.p));
    const r = await layState(m, ours.tree, to, { leave: new Set(leave), kept: v.aside, moved: () => noteMove(v.note = { ...v.note, aside: v.aside }) });
    if (r.held.length) throw new HeldFiles(repo, r.held);
    if (screenshotPath && process.env.FOCUS_SELFTEST_JUMP_FAIL === "after-checkout") throw new Error("test failure after checkout");
    await showStaged(m, to, index);
    await hide(m, hidden);
    if (!already) await G.gitOk(repo, ["symbolic-ref", "-m", `focus: jump to ${branch}`, "HEAD", `refs/heads/${branch}`]);
    try { await m.swap(); } catch (e) {
      if (!already && (await G.git(repo, cur ? ["symbolic-ref", "HEAD", `refs/heads/${cur}`] : ["update-ref", "--no-deref", "HEAD", ours.head])).code !== 0) v.half = true; // the branch is there: so stay its files
      throw e;
    }
  } catch (e) {
    log(`jump failed: ${e instanceof Error ? e.message : e}${started && !v.half ? "; putting back" : ""}`);
    if (v.half) throw e;
    if (started) {
      const left = await giveUp(m, ours.tree, to, leave, v.aside);
      for (const fn of back) try { fn(); } catch (u) { left.push(String(u)); }
      if (left.length) log(`not put back: ${left.join(", ")}`);
      v.half = v.touched = left.length > 0;
      v.note = { ...v.note, aside: v.aside };
    }
    if (leaving.length) { const bad = await fillSubmodules(repo, ours.head, own, true).catch((u) => [String(u)]); if (bad.length) log(`submodules of ${repo}: ${bad.join("; ")}`); } // what waited in them
    throw e;
  }
  if (already && !clash.size) await placed(v, "main"); // it is in the folder, joined with what came
  noteMove(v.note = { ...v.note, done: true });

  // The main folder is done. What follows does not undo it: work that does not get to its place stays in git stash.
  const came: Came = { late: [], subs: inSubs };
  await Promise.all([
    old && theirs ? leaveCopy(old, theirs, branch).then((late) => { came.late = late; }).catch((e) => log(`the former copy ${old.dir}: ${e}`)).then(() => placed(v, "copy")) : undefined,
    copy && holder ? fillCopy(copy, ours, cur!, v.aside).catch((e) => { log(`${cur}: its work did not get into ${copy.dir}: ${e}`); if (isDirtyState(ours)) came.stuck = label; }) : undefined,
  ]);
  try {
    if (came.stuck) await toStash(m, ours, label);
    else if (!(copy && holder) && isDirtyState(ours) && (!already || clash.size)) {
      const files = already ? clash : new Set([...(await between(repo, ours.base, ours.tree)), ...(await between(repo, ours.base, ours.index))].map((c) => c.p));
      came.aside = { sha: await toStash(m, ours, label), label, files: files.size };
    }
    await placed(v, "main");
  } catch (e) { log(`"${label}" is not in git stash yet: ${e}`); } // git keeps it: cutMoves.ts puts it there
  if (!cur) came.loose = await looseOf(repo, ours.head, inSubs);
  return came;
}

/** Why the move did not happen, in the person's words. */
function failed(v: Move | undefined, e: unknown): JumpError {
  const details = e instanceof Error ? e.message : String(e), said = v?.aside.length ? " " + asideWord(v) : "";
  return { message: tr(v?.half ? "main.jumpHalf" : e instanceof HeldFiles ? "main.jumpFailedHeld" : "main.jumpFailedHuman", { branch: v?.branch ?? "" }) + said, details };
}
/** Of the files that lay in the way and belong to no branch: where they are now. */
const asideWord = (v: Move) => tr("main.movedAside", { files: v.aside.slice(0, 8).map((k) => k.p).join(", ") + (v.aside.length > 8 ? ` +${v.aside.length - 8}` : ""), path: path.join(v.main.common, KEPT) });

/** The other tabs of the project: where their branch is now, whose branch took the folder they look at. */
async function tellOthers(v: Move, came: Came, out: string) {
  const { x, repo, branch, holder } = v, title = titleOf(x);
  if (holder && holder !== x && !came.stuck) {
    await setPlace(holder, { ...holder, project: out, thin: true });
    tellMoved(holder, tr("main.jumpedOut", { branch: holder.branch ?? "", path: out, other: branch, title }));
  }
  const aside = came.stuck ?? came.aside?.label, said = aside ? tr("main.mainTakenStash", { label: aside }) : "", taken = tr("main.mainTaken", { branch, title });
  await moveGhosts(repo, x, (t) => `${t === holder ? taken : switchedOut(t)} ${said || tr("main.workStays")}`);
  for (const t of inMain(repo)) if (t !== x && !t.branch) tellMoved(t, taken + (said ? " " + said : ""));
  if (came.stuck && holder === x) tellMoved(x, said);
  if (came.subs) tellMoved(holder ?? x, tr("main.subsWait", { branch: v.cur ?? came.loose ?? "" }));
  for (const b of [came.loose, v.loose]) if (b) tellMoved(x, tr("main.looseKept", { branch: b }));
  if (v.aside.length) tellMoved(x, asideWord(v));
}

/** The branch being in place: the submodules it has are filled, LFS files left as pointers get their content; what did not work
 *  is told in the tab. */
async function afterMove({ x, repo, branch }: Move) {
  const bad = await fillSubmodules(repo, `refs/heads/${branch}`, branch).catch((e) => [String(e)]);
  if (bad.length) { log(`submodules of ${repo}: ${bad.join("; ")}`); win?.webContents.send("tab-jump", x.id, "", { message: tr("main.submoduleNotFilled"), details: bad.join("\n") }); }
  void healLfs(repo, x);
}
