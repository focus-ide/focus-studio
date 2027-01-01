// One move of branches at a time per repository, and the note of a move that a switched-off computer cut short.
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { projectKey } from "../core/folders";
import { log, T0 } from "../core/log";
import { sleep } from "../core/processes";
import { readJson, writeSafe } from "../core/safeFile";
import type { Kept, WorkState } from "./workState";

const repoLocks = new Map<string, Promise<unknown>>(), queued = new Map<string, number>();
/** Something of that kind goes on in the project now. */
export const repoBusy = (repo: string) => (queued.get(projectKey(repo)) ?? 0) > 0;

/** One worktree operation per repository at a time (git locks .git/worktrees). */
export function withRepoLock<T>(repo: string, fn: () => Promise<T>): Promise<T> {
  const key = projectKey(repo);
  const run = (repoLocks.get(key) ?? Promise.resolve()).catch(() => undefined).then(fn);
  repoLocks.set(key, run);
  repoWork++;
  queued.set(key, (queued.get(key) ?? 0) + 1);
  void run.catch(() => undefined).then(() => { repoWork--; queued.set(key, queued.get(key)! - 1); });
  return run;
}
/** Projects whose folders are changing hands right now (their keys): no AI of theirs starts a turn meanwhile. */
export const moving = new Set<string>();
export let repoWork = 0; // such operations asked for and not over
export let closing = false; // Focus is about to end: a move that waits does not begin any more
/** Branches on the move are let arrive before Focus ends (up to a minute). */
export async function repoWorkOver() {
  closing = true;
  for (const end = Date.now() + 60_000; repoWork > 0 && Date.now() < end; ) await sleep(100);
}

// A move of branches is noted in this file while it goes. A note found later is of a move cut short (the computer went off):
// what it says is what cutMoves.ts puts the main folder in order by.
export interface MoveNote {
  repo: string; stamp: string; branch: string;
  run?: number; pid?: number; at?: number; // the Focus it is of, and when it began
  locks?: string[]; // the index.lock files Focus holds
  /** The main folder's files are being changed: its branch and state before, the trees its files and its index are to be, the
   *  files hidden from git by the person ("S path"), left alone; label: what its work is called if it comes to git stash. */
  laying?: { cur?: string; ours: WorkState; to: string; index: string; hidden: string[]; label?: string };
  old?: { dir: string; s: WorkState }; // the copy the branch leaves, and its work
  copy?: string;    // the copy for the branch that was in the main folder
  done?: boolean;   // the main folder has the branch: the work that was in it is on its way
  half?: boolean;   // it failed, and not everything could be put back: tried again at the next occasion
  over?: "back" | "done"; // cut short, and put in order since: undone, brought to its end
  aside?: Kept[];   // files that lay in the way, moved out of it
  copyAside?: Kept[]; // those of the copy
  subs?: boolean;   // it is over, but for the submodules of the main folder
  unfilled?: string[]; // those that could not be filled, in git's words
}
const movesFile = () => path.join(app.getPath("userData"), "moves.json");
// A file moved out of the way is noted in the same moment, by a line in a list beside it: there may be thousands of them.
const keptFile = (stamp: string) => path.join(app.getPath("userData"), `moves-${stamp}.jsonl`);
/** One more of n.aside, or of n.copyAside (copy). */
export function noteKept(n: MoveNote, k: Kept, copy: boolean) {
  try { fs.appendFileSync(keptFile(n.stamp), JSON.stringify({ ...k, copy }) + "\n"); } catch (e) { log(`moves: ${e}`); }
}
function withKept(n: MoveNote): MoveNote {
  let text = "";
  try { text = fs.readFileSync(keptFile(n.stamp), "utf8"); } catch { return n; }
  const aside = [...(n.aside ?? [])], copyAside = [...(n.copyAside ?? [])];
  for (const l of text.split("\n")) try {
    const { copy, ...k } = JSON.parse(l) as Kept & { copy: boolean }, to = copy ? copyAside : aside;
    if (fs.existsSync(k.at) && !to.some((x) => x.at === k.at)) to.push(k);
  } catch { /* the end of the list, or a line cut short */ }
  return { ...n, aside, copyAside };
}
export const moveNotes = (): MoveNote[] => readJson<MoveNote[]>(movesFile(), Array.isArray).value ?? [];
export function noteMove(n: MoveNote, over = false) {
  const note: MoveNote = { run: T0, pid: process.pid, at: Date.now(), ...n };
  try {
    if (writeSafe(movesFile(), JSON.stringify([...moveNotes().filter((x) => x.stamp !== n.stamp), ...(over ? [] : [note])]))) fs.rmSync(keptFile(n.stamp), { force: true }); // the note has them all
  } catch (e) { log(`moves: ${e}`); }
}
/** Notes of moves nobody is at any more: of a Focus that is gone (a second one may be at work on the same data), or half done. */
export const cutMoves = () => moveNotes().filter((n) => (n.run === T0 ? n.half : !lives(n))).map(withKept);
function lives(n: MoveNote): boolean {
  if (!n.pid || n.pid === process.pid || Date.now() - (n.at ?? 0) > 600_000) return false; // (the number may be another program's by now)
  try { process.kill(n.pid, 0); return true; } catch { return false; }
}
