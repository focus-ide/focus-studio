// A move to the main folder waits while somebody writes there: outside the repository's lock, shown in the tab with a way out, and
// it goes on by itself.
import { ipcMain } from "electron";
import type { WayWait } from "../../bridge";
import { quitting, win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { sleep } from "../core/processes";
import { tr } from "../core/strings";
import { stopTurn } from "../members/autopause";
import { tellMoved } from "../tabs/tabPlace";
import { type Tab, tabs } from "../tabs/tabs";
import { type AtWork, atWork } from "./atWork";
import { wayStep, wayWaits } from "./branchWay";
import { commandIn } from "./commandsAt";
import type { MoveAnswer } from "./jump";
import { closing } from "./repoLock";

const LOOK_MS = 300;
const STOP_MS = 15_000; // (a second Esc soon after the first opens Claude's list of earlier messages)

/** Somebody writes in the main folder: nothing was touched, the move can begin once he is done. */
export class Held { constructor(readonly now: AtWork) {} }
/** A move that waited is not wanted any more. other: the branch that goes to the main folder in its place. */
export class Dropped extends Error { constructor(readonly why: "cancel" | "other" | "again" | "elsewhere" | "gone", readonly other = "") { super(`the move was dropped: ${why}`); } }

/** Who writes in the project's main folder this very moment. */
export function heldUp(x: Tab, repo: string, by?: string): AtWork | undefined {
  const c = commandIn([repo]);
  if (c) return { wait: { key: `step:${c.title}:${c.at}`, title: c.title, here: false, ai: "", what: "step", cmd: c.what, at: c.at, stops: false } };
  return atWork([...tabs.values()].filter((t) => t.repo && projectKey(t.repo) === projectKey(repo)), repo, x, by);
}

interface Wait { tab: string; key: string; now: AtWork; stopAt?: number; drop(why: Dropped): void }
const waits = new Set<Wait>();
const stopping = (w: Wait) => Date.now() - (w.stopAt ?? 0) < STOP_MS;

/**
 * The move, as soon as it can be. by: the AI that asked. When the move has to wait its call is answered at once (waits), so what goes
 * on later is nobody's call: that AI is one like the others then. Throws Dropped.
 */
export async function whenFree<T extends object | undefined>(x: Tab, repo: string, by: string | undefined, go: (by?: string) => Promise<T | Held>, waits?: (w: WayWait) => void): Promise<T> {
  const place = () => JSON.stringify([x.project, x.repo, x.branch, x.review, x.reviewRef]), was = place();
  for (;;) {
    const r = await go(by);
    if (!(r instanceof Held)) return r;
    log(`move [${x.id}] waits: ${JSON.stringify(r.now.wait)}`);
    waits?.(r.now.wait);
    by = undefined;
    await free(x, repo, r.now, () => place() === was);
  }
}
async function free(x: Tab, repo: string, first: AtWork, same: () => boolean) {
  let drop: Wait["drop"] = () => undefined;
  const dropped = new Promise<never>((_, no) => { drop = no; }), w: Wait = { tab: x.id, key: projectKey(repo), now: first, drop };
  dropped.catch(() => undefined);
  waits.add(w);
  try {
    for (let now: AtWork | undefined = first; now; now = heldUp(x, repo)) {
      if (now.wait.key !== w.now.wait.key) w.stopAt = undefined;
      w.now = now;
      wayWaits(x.id, now.wait, stopping(w));
      await Promise.race([sleep(LOOK_MS), dropped]);
      if (closing || quitting || !tabs.has(x.id)) throw new Dropped("gone");
      if (!same()) throw new Dropped("elsewhere");
    }
    wayStep(x.id, "");
  } finally { waits.delete(w); }
}

/** A new move of tab X: the one of its that waits is over, and to the main folder (main: that branch) whatever other waits in the project. */
export async function dropWaits(x: Tab, repo: string, main?: string) {
  for (const w of waits) if (w.tab === x.id) w.drop(new Dropped("again")); else if (main && w.key === projectKey(repo)) w.drop(new Dropped("other", main));
  await new Promise((r) => setImmediate(r)); // it is off the window by then
}

/**
 * A move an AI asked for: it is answered when the move is over, or at once when that has to wait. run: the move, with what is to be
 * called then; waiting: that answer; what comes of it later stands in the chat, and an error is shown to the person.
 */
export function answered(x: Tab, branch: string, run: (waits: (w: WayWait) => void) => Promise<MoveAnswer>, waiting: (why: string) => string): Promise<MoveAnswer> {
  return new Promise((answer, fail) => {
    let gone = false;
    const later = (r: MoveAnswer) => {
      if (r.there || !tabs.has(x.id)) return; // the move itself told of it
      tellMoved(x, r.error?.message ?? r.text);
      if (r.error) win?.webContents.send("tab-jump", x.id, r.error);
    };
    run((w) => { gone = true; answer({ text: waiting(waitWords(w)) }); }).then((r) => (gone ? later(r) : answer(r)), (e) => {
      if (e instanceof Dropped) droppedWord(x, branch, e, true);
      else if (gone) { log(`move [${x.id}]: ${e}`); later({ text: tr("main.openFailed", { branch, why: e instanceof Error ? e.message : String(e) }) }); }
      else fail(e);
    });
  });
}
/** What the tab hears of a move that was dropped. asked: an AI was told that it waits. */
export function droppedWord(x: Tab, branch: string, { why, other }: Dropped, asked: boolean) {
  log(`move [${x.id}] to ${branch} dropped: ${why}`);
  if (!tabs.has(x.id) || why === "gone" || why === "again" || (!asked && why !== "other")) return;
  tellMoved(x, tr(why === "other" ? "main.waitOffOther" : "main.waitOff", { branch, other }));
}

const DOES: Record<WayWait["what"], string> = { edit: "changes a file", run: "runs a command", build: "runs a build", test: "runs tests", turn: "is in the middle of its turn", asks: "waits for the user's answer in the middle of its turn", step: "a workflow runs a program" };
/** What it waits for, for an AI. */
function waitWords(w: WayWait): string {
  const s = w.at ? Math.round((Date.now() - w.at) / 1000) : 0;
  return `in ${w.here ? "this tab" : `the tab "${w.title}"`} ${w.ai ? `${w.ai} ` : ""}${DOES[w.what]}${w.what === "turn" || w.what === "asks" ? "" : " in the project's main folder"}` +
    `${w.cmd ? ` (${w.cmd}${s >= 3 ? `, for ${s} s already` : ""})` : ""}`;
}

export function registerWaitIpc() {
  ipcMain.on("way-cancel", (_e, id: string) => cancelWait(String(id)));
  ipcMain.on("way-stop", (_e, id: string, key: string) => stopHolder(String(id), String(key)));
}
/** The person's word on the move of a tab that waits. */
export function cancelWait(id: string) { for (const w of waits) if (w.tab === id) w.drop(new Dropped("cancel")); }
/** The one it waits for is stopped, as Stop does it; the move goes on once that is over. key: the one the person saw. */
export function stopHolder(id: string, key: string) {
  const w = [...waits].find((o) => o.tab === id);
  if (!w?.now.ai || w.now.wait.key !== key || stopping(w)) return;
  w.stopAt = Date.now();
  log(`move [${id}]: the person stops ${key}`);
  stopTurn(w.now.ai);
  wayWaits(id, w.now.wait, true);
}
