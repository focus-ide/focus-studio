// A move of branches the computer cut short (it went off, Focus was killed): the main folder is put in order at the next start,
// before any tab takes its place, and the project's next tab says what became of the move.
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
import { type MoveNote, moveNotes, noteMove } from "./repoLock";
import { fillSubmodules, looseName } from "./submodules";
import { emptyBin, type HeldFolder, HeldFiles, holdFolder, isDirtyState, type Kept, KEPT, putBack, showStaged, stateOf, toStash } from "./workState";

// Those that could not be put in order (a program holds a file): why, and when it was tried. The note stays, they are tried
// again when a tab takes its place, at a jump and at the next start.
const stuck = new Map<string, { why: string; at: number }>();
const cut = () => moveNotes().filter((n) => n.run !== T0); // (of this run: still going)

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
/** A project whose main folder is not in order yet. */
export function stuckMove(repo: string): { branch: string; why: string } | undefined {
  const n = cut().find((x) => x.locks && projectKey(x.repo) === projectKey(repo));
  return n && { branch: n.branch, why: stuck.get(n.stamp)?.why ?? "" };
}

async function undoCut(n: MoveNote) {
  if (!fs.existsSync(n.repo)) return; // (a drive that is not there now)
  if (n.laying) for (const end = Date.now() + 20_000; Date.now() < end && (await gitProcessesOn(n.repo)); ) await sleep(500); // git started by the Focus that is no more
  for (const lock of n.locks ?? []) try { if (fs.statSync(lock).mtimeMs < T0) fs.rmSync(lock, { force: true }); } catch { /* gone */ } // its own, left behind
  const f = await holdFolder(n.repo);
  if (typeof f === "string") throw new Error(f);
  const l = n.laying, kept: Kept[] = [];
  let back = !l && !n.done; // cut short before anything was touched
  try {
    if (l && (l.cur === n.branch || (await G.currentBranch(n.repo)) !== n.branch)) {
      const left = await putBack(f, l.ours.tree, l.to, { leave: new Set(l.leave), kept });
      if (left.length) throw new HeldFiles(n.repo, left);
      back = true;
    } else if (l) await itsIndex(f, l); // the branch is there, its files too; the folder's index may still be the former branch's
    // work that did not get to its place is in git stash from now on
    for (const ref of (await G.git(n.repo, ["for-each-ref", "--format=%(refname)", `refs/focus/moves/${n.stamp}`])).out.split(/\r?\n/).filter(Boolean)) {
      const s = back || ref.endsWith("/copy") ? undefined : await stateOf(n.repo, ref); // (that of the copy is in the main folder)
      if (s && isDirtyState(s)) await toStash(f, s, s.label);
      await G.git(n.repo, ["update-ref", "-d", ref]);
    }
  } finally {
    f.release();
    emptyBin(f.gd);
  }
  // what was taken out of the submodules goes back, those of the branch that is there now are filled
  const [at, head] = await Promise.all([G.currentBranch(n.repo), G.gitOk(n.repo, ["rev-parse", "HEAD"])]);
  const bad = await fillSubmodules(n.repo, head.trim(), at ?? looseName(head)).catch((e) => [String(e)]);
  if (bad.length) log(`submodules of ${n.repo}: ${bad.join("; ")}`);
  log(`a move to ${n.branch} was cut short in ${n.repo}: ${back ? "undone" : "its work is in git stash"}${kept.length ? `; moved out of the way: ${kept.map((k) => k.at).join(", ")}` : ""}`);
  noteMove({ ...n, laying: undefined, locks: undefined, back, aside: kept.map((k) => k.p) }, false, n.run);
}
async function itsIndex(f: HeldFolder, l: NonNullable<MoveNote["laying"]>) {
  await f.ok(["read-tree", l.to]);
  await f.run(["update-index", "-q", "--refresh"]);
  await showStaged(f, l.to, l.index);
  await f.swap();
}

export async function tellCutMoves(t: Tab) {
  await undoCutMoves();
  for (const n of t.repo ? cut().filter((x) => projectKey(x.repo) === projectKey(t.repo!)) : []) {
    if (n.locks) { postToChat(t.id, "focus", tr("main.moveStuck", { branch: n.branch }) + ` (${stuck.get(n.stamp)?.why ?? ""})`); continue; }
    const left = (await G.git(n.repo, ["stash", "list", "--format=%gs"])).out.split(/\r?\n/).filter((l) => l.includes(n.stamp)).map((l) => l.replace(/^On [^:]*: /, ""));
    noteMove(n, true);
    log(`a move to ${n.branch} was cut short in ${path.basename(n.repo)}; ${left.length} stash entries`);
    const said = n.aside?.length ? " " + tr("main.movedAside", { files: n.aside.slice(0, 8).join(", "), path: path.join(n.repo, ".git", KEPT) }) : "";
    if (left.length) postToChat(t.id, "focus", tr("main.moveCut", { branch: n.branch, list: left.map((l) => `«${l}»`).join(", ") }) + said);
    else if (n.back) postToChat(t.id, "focus", tr("main.moveUndone", { branch: n.branch }) + said);
  }
}
