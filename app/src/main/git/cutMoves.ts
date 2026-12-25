// A move of branches cut short (the computer went off, Focus was killed) or half done (a program held files): the project's folders
// are put in order at the next start or the next move, before any tab takes its place, and the project's tab says what became of it.
import * as fs from "fs";
import * as path from "path";
import { postToChat } from "../chat/chatMessages";
import { projectKey } from "../core/folders";
import { log, T0 } from "../core/log";
import { sleep } from "../core/processes";
import { tr } from "../core/strings";
import type { Tab } from "../tabs/tabs";
import * as G from "./git";
import { gitProcessesOn } from "./indexLock";
import { fillAgain, leaveAgain, looseName, looseOf, unfillCopy } from "./branchCopies";
import { cutMoves as cut, type MoveNote, noteMove } from "./repoLock";
import { fillSubmodules } from "./submodules";
import { emptyBin, giveUp, type HeldFolder, HeldFiles, hide, holdFolder, isDirtyState, type Kept, KEPT, showStaged, stateOf, toStash } from "./workState";

// Those that could not be put in order (a program holds a file): why, and when it was tried. The note stays, they are tried
// again when a tab takes its place, at a jump and at the next start.
const stuck = new Map<string, { why: string; at: number }>();

let going: Promise<void> = Promise.resolve();
export const undoCutMoves = () => (going = going.then(async () => {
  for (const n of cut().filter((x) => x.locks && Date.now() - (stuck.get(x.stamp)?.at ?? 0) > 20_000)) try {
    await undoCut(n);
    stuck.delete(n.stamp);
  } catch (e) {
    log(`the move to ${n.branch} in ${n.repo}, cut short: ${e}`);
    stuck.set(n.stamp, { why: e instanceof Error ? e.message : String(e), at: Date.now() });
  }
}).catch((e) => log(`moves: ${e}`)));
/** A project whose main folder is not in order yet: what is said of it, and why. */
export function stuckMove(repo: string): { message: string; details: string } | undefined {
  const n = cut().find((x) => x.locks && projectKey(x.repo) === projectKey(repo));
  return n && { message: tr(n.half ? "main.jumpHalf" : "main.moveStuck", { branch: n.branch }), details: stuck.get(n.stamp)?.why ?? "" };
}

async function undoCut(n: MoveNote) {
  if (!fs.existsSync(n.repo)) return; // (a drive that is not there now)
  if (n.subs) { const bad = await fillAll(n, false); noteMove({ ...n, locks: undefined, subs: undefined, unfilled: bad }, !bad.length); return; }
  const own = n.run === T0, l = n.laying, kept: Kept[] = n.aside ?? [], outKept: Kept[] = n.copyAside ?? [];
  const work = async <T>(dir: string, fn: (c: HeldFolder) => Promise<T>) => {
    const c = await holdFolder(dir);
    if (typeof c === "string") throw new Error(c);
    try { return await fn(c); } finally { c.release(); emptyBin(c.gd); }
  };
  if (!own) {
    if (l) for (const end = Date.now() + 20_000; Date.now() < end && (await gitProcessesOn(n.repo)); ) await sleep(500); // git started by the Focus that is no more
    for (const lock of n.locks ?? []) try { if (fs.statSync(lock).mtimeMs < T0) fs.rmSync(lock, { force: true }); } catch { /* gone */ } // its own, left behind
  }
  const f = await holdFolder(n.repo);
  if (typeof f === "string") throw new Error(f);
  let over: MoveNote["over"] = l ? undefined : "back", stashed = false; // cut short before anything was touched
  try {
    const [on, head] = await Promise.all([G.currentBranch(n.repo), G.gitOk(n.repo, ["rev-parse", "HEAD"]).then((o) => o.trim())]);
    if (l && !n.done && on === l.cur && head === l.ours.head) {
      const left = await giveUp(f, l.ours.tree, l.to, new Set(l.hidden.map((h) => h.slice(2))), kept);
      if (left.length) { noteMove({ ...n, aside: kept, copyAside: outKept }); throw new HeldFiles(n.repo, left); }
      await itsIndex(f, l.ours.tree, l.ours.index, l.hidden);
      if (n.copy && fs.existsSync(n.copy)) await work(n.copy, (c) => unfillCopy(c, l.ours, outKept)).catch((e) => log(`the copy ${n.copy}: ${e}`));
      over = "back";
    } else if (l && on === n.branch) { // the branch is there, its files too; the folder's index may still be the former branch's
      if (!n.done) await itsIndex(f, l.to, l.index, l.hidden);
      over = "done";
    } // else somebody has put the folder on another branch since: it stays as it is
    if (over !== "back") stashed = await theCopies(f, n, work, outKept);
    if (over === "done" && l && !l.cur) await looseOf(n.repo, l.ours.head, false);
    const names = (await G.git(n.repo, ["for-each-ref", "--format=delete %(refname)", ref(n)])).out;
    if (names.trim()) await G.git(n.repo, ["update-ref", "--stdin"], undefined, names);
  } finally {
    f.release();
    emptyBin(f.gd);
  }
  const bad = await fillAll(n, over === "back");
  kept.push(...outKept);
  log(`a move to ${n.branch} was cut short in ${n.repo}: ${over === "back" ? "undone" : over ? "brought to its end" : "the folder is on another branch, left as it is"}${kept.length ? `; moved out of the way: ${kept.map((k) => k.at).join(", ")}` : ""}`);
  noteMove({ ...n, laying: undefined, locks: undefined, half: undefined, over, aside: kept, copyAside: undefined, unfilled: bad }, own && !stashed && !bad.length);
}
/** What was taken out of the submodules goes back, those of the branch that is there now are filled. What was not. */
async function fillAll(n: MoveNote, undone: boolean): Promise<string[]> {
  const [at, head] = await Promise.all([G.currentBranch(n.repo), G.gitOk(n.repo, ["rev-parse", "HEAD"])]);
  const bad = await fillSubmodules(n.repo, head.trim(), at ?? looseName(head), undone).catch((e) => [String(e)]);
  if (bad.length) log(`submodules of ${n.repo}: ${bad.join("; ")}`);
  return bad;
}
const ref = (n: MoveNote, name?: string) => `refs/focus/moves/${n.stamp}${name ? `/${name}` : ""}`;
/** The folder's index is that of a state whose files lie in it. */
async function itsIndex(f: HeldFolder, tree: string, index: string, hidden: string[]) {
  await f.ok(["read-tree", tree]);
  await f.run(["update-index", "-q", "--refresh"]);
  await showStaged(f, tree, index);
  await hide(f, hidden);
  await f.swap();
}
/** The rest of a move whose branch is in the main folder: its former copy is emptied, the branch that was there gets its own
 *  copy with its work. What does not get to its place is in git stash from now on (true). */
async function theCopies(f: HeldFolder, n: MoveNote, work: (dir: string, fn: (c: HeldFolder) => Promise<unknown>) => Promise<unknown>, kept: Kept[]): Promise<boolean> {
  const on = await G.currentBranch(n.repo);
  if (n.old && (n.done || on === n.branch)) await work(n.old.dir, (c) => leaveAgain(c, n.old!.s, n.branch)).catch((e) => log(`the former copy ${n.old!.dir}: ${e}`));
  const l = n.laying, s = l?.label && isDirtyState(l.ours) ? { ...l.ours, label: l.label } : await stateOf(n.repo, ref(n, "main")); // (the latter: of an older Focus)
  if (n.copy && l?.cur && on !== l.cur) try {
    if ((await G.currentBranch(n.copy)) !== l.cur) await work(n.copy, (c) => fillAgain(c, l.ours, l.cur!, kept));
    return false;
  } catch (e) { log(`${l.cur}: its work did not get into ${n.copy}: ${e}`); }
  if (s) await toStash(f, s, s.label);
  return !!s;
}

export async function tellCutMoves(t: Tab) {
  await undoCutMoves();
  for (const n of t.repo ? cut().filter((x) => projectKey(x.repo) === projectKey(t.repo!)) : []) {
    if (n.locks) { const w = stuckMove(n.repo); if (w) postToChat(t.id, "focus", `${w.message} (${w.details})`); continue; }
    const left = (await G.git(n.repo, ["stash", "list", "--format=%gs"])).out.split(/\r?\n/).filter((l) => l.includes(n.stamp)).map((l) => l.replace(/^On [^:]*: /, ""));
    noteMove(n, true);
    log(`a move to ${n.branch} was cut short in ${path.basename(n.repo)}; ${left.length} stash entries`);
    const empty = n.unfilled?.length ? `${tr("main.submoduleNotFilled")} (${n.unfilled.slice(0, 5).join("; ")})` : "";
    const said = (n.aside?.length ? " " + tr("main.movedAside", { files: n.aside.slice(0, 8).map((k) => k.p).join(", "), path: path.join(n.repo, ".git", KEPT) }) : "") + (empty && " " + empty);
    if (left.length) postToChat(t.id, "focus", tr("main.moveCut", { branch: n.branch, list: left.map((l) => `«${l}»`).join(", ") }) + said);
    else if (n.over) postToChat(t.id, "focus", tr(n.over === "back" ? "main.moveUndone" : "main.moveEnded", { branch: n.branch }) + said);
    else if (empty) postToChat(t.id, "focus", empty);
  }
}
