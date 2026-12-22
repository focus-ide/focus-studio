// One move of branches at a time per repository, and the note of a move that a switched-off computer cut short.
import { app } from "electron";
import * as path from "path";
import { postToChat } from "../chat/chatMessages";
import { projectKey } from "../core/folders";
import { log, T0 } from "../core/log";
import { sleep } from "../core/processes";
import { readJson, writeSafe } from "../core/safeFile";
import { tr } from "../core/strings";
import type { Tab } from "../tabs/tabs";
import * as G from "./git";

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

// A move of branches holds uncommitted work in git's stash until its last step. Its note in this file goes at its end: one
// found later is of a move cut short (the computer went off), and the project's next tab says where the work is.
interface MoveNote { repo: string; stamp: string; branch: string; run?: number }
const movesFile = () => path.join(app.getPath("userData"), "moves.json");
const moveNotes = (): MoveNote[] => readJson<MoveNote[]>(movesFile(), Array.isArray).value ?? [];
export function noteMove(n: MoveNote, over = false) {
  try { writeSafe(movesFile(), JSON.stringify([...moveNotes().filter((x) => x.stamp !== n.stamp), ...(over ? [] : [{ ...n, run: T0 }])])); } catch (e) { log(`moves: ${e}`); }
}
export async function tellCutMoves(t: Tab) {
  for (const n of t.repo ? moveNotes().filter((x) => x.run !== T0 && projectKey(x.repo) === projectKey(t.repo!)) : []) { // (of this run: still going)
    const left = (await G.git(n.repo, ["stash", "list", "--format=%gs"])).out.split(/\r?\n/).filter((l) => l.includes(n.stamp)).map((l) => l.replace(/^On [^:]*: /, ""));
    noteMove(n, true);
    log(`a move to ${n.branch} was cut short in ${n.repo}; ${left.length} stash entries`);
    if (left.length) postToChat(t.id, "focus", tr("main.moveCut", { branch: n.branch, list: left.map((l) => `«${l}»`).join(", ") }));
  }
}
