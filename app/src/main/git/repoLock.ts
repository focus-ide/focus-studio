// One move of branches at a time per repository, and the note of a move that a switched-off computer cut short.
import { app } from "electron";
import * as path from "path";
import { projectKey } from "../core/folders";
import { log, T0 } from "../core/log";
import { sleep } from "../core/processes";
import { readJson, writeSafe } from "../core/safeFile";
import type { WorkState } from "./workState";

const repoLocks = new Map<string, Promise<unknown>>();

/** One worktree operation per repository at a time (git locks .git/worktrees). */
export function withRepoLock<T>(repo: string, fn: () => Promise<T>): Promise<T> {
  const key = projectKey(repo);
  const run = (repoLocks.get(key) ?? Promise.resolve()).catch(() => undefined).then(fn);
  repoLocks.set(key, run);
  repoWork++;
  void run.catch(() => undefined).then(() => { repoWork--; });
  return run;
}
export let repoWork = 0; // such operations asked for and not over
/** Branches on the move are let arrive before Focus ends (up to a minute). */
export async function repoWorkOver() {
  for (const end = Date.now() + 60_000; repoWork > 0 && Date.now() < end; ) await sleep(100);
}

// A move of branches is noted in this file while it goes. A note found later is of a move cut short (the computer went off):
// what it says is what cutMoves.ts puts the main folder in order by.
export interface MoveNote {
  repo: string; stamp: string; branch: string; run?: number;
  locks?: string[]; // the index.lock files Focus holds
  /** The main folder's files are being changed: its branch and state before, the trees its files and its index are to be, the
   *  files left alone (hidden from git by the person). */
  laying?: { cur?: string; ours: WorkState; to: string; index: string; leave: string[] };
  done?: boolean;   // the main folder has the branch: the work that was in it is on its way
  back?: boolean;   // cut short and undone
  aside?: string[]; // files that lay in the way then
}
const movesFile = () => path.join(app.getPath("userData"), "moves.json");
export const moveNotes = (): MoveNote[] => readJson<MoveNote[]>(movesFile(), Array.isArray).value ?? [];
export function noteMove(n: MoveNote, over = false, run = T0 as number | undefined) {
  try { writeSafe(movesFile(), JSON.stringify([...moveNotes().filter((x) => x.stamp !== n.stamp), ...(over ? [] : [{ ...n, run }])])); } catch (e) { log(`moves: ${e}`); }
}
