// A branch on its way to a folder, from the asking to the answer: the project's tabs show it, and an AI that asks for the main
// folder meanwhile is told of it at once.
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { sleep } from "../core/processes";
import type { BranchWay, WayWait } from "../../bridge";
import { titleOf } from "../tabs/tabTitle";
import { type Tab, tabs } from "../tabs/tabs";
import { currentBranch } from "./git";
import type { MoveAnswer } from "./jump";

interface Way { key: string; way: BranchWay; told: Set<string> }
const ways = new Set<Way>();
/** The tab's own (of two at once the one to the main folder: its steps are the long ones). */
const wayOf = (tab: string) => { const own = [...ways].filter((w) => w.way.tab === tab); return own.find((w) => w.way.main) ?? own[0]; };

/** To the main folder: one at a time in a project. (One that still waits for somebody has not begun.) */
export const wayToMain = (repo: string) => [...ways].find((w) => w.key === projectKey(repo) && w.way.main && w.way.step !== "wait")?.way;

/** All the project's tabs are told of a move to the main folder: its folders change. Of one that waits, and of a branch that only gets a
 *  folder of its own, the tab it is of. */
function tell({ key, way, told }: Way, over?: "done" | "not") {
  const waits = way.step === "wait", others = waits ? [...told].filter((id) => id !== way.tab) : [];
  if (others.length) win?.webContents.send("branch-way", others, way, "not");
  for (const id of others) told.delete(id);
  for (const t of way.main && !waits ? tabs.values() : []) if (t.repo && projectKey(t.repo) === key) told.add(t.id);
  win?.webContents.send("branch-way", [...told], way, over ?? ""); // (one that has left the project meanwhile hears of the end too)
}

let count = 0;
export async function onItsWay<T>(x: Tab, repo: string, branch: string, main: boolean, fn: () => Promise<T>, done: (r: T) => boolean): Promise<T> {
  const mine: Way = { key: projectKey(repo), told: new Set([x.id]), way: { id: ++count, tab: x.id, title: titleOf(x), branch, main, at: Date.now(), step: "" } };
  ways.add(mine);
  tell(mine);
  let ok = false;
  try { const r = await fn(); ok = done(r); return r; } finally {
    ways.delete(mine);
    tell(mine, ok ? "done" : "not");
  }
}
/** What of it goes on now, when it is something that may last. */
export function wayStep(tab: string, step: BranchWay["step"]) {
  const w = wayOf(tab);
  if (!w || w.way.step === step) return;
  w.way = { ...w.way, step, wait: undefined, stopping: undefined };
  tell(w);
}
/** It waits for somebody. stopping: he is being stopped. */
export function wayWaits(tab: string, wait: WayWait, stopping: boolean) {
  const w = wayOf(tab), was = w && JSON.stringify(w.way);
  if (!w) return;
  w.way = { ...w.way, step: "wait", wait, stopping };
  if (JSON.stringify(w.way) !== was) tell(w);
}

/** A wait that is told of only when it lasts longer than a moment. */
export async function stepIfLong<T>(tab: string, step: BranchWay["step"], wait: Promise<T>): Promise<T> {
  const say = setTimeout(() => wayStep(tab, step), 400);
  try { return await wait; } finally { clearTimeout(say); if (wayOf(tab)?.way.step === step) wayStep(tab, ""); }
}

const WAIT_MS = 8000; // most moves are over by then: the AI is answered with what came of it
const NOW: Record<BranchWay["step"], string> = {
  "": "saving the uncommitted work", last: "waiting for the end of the move before it", lock: "waiting for another git program to let the folder go", net: "asking origin",
  fetch: "downloading the branch's large files, that may take minutes", copy: "making a folder for the branch that leaves", files: "changing the files",
  held: "waiting for a program that holds a file", back: "it did not work, the files are being put back", subs: "filling the submodules", wait: "waiting until nobody writes in the main folder",
};
/** What an AI is answered that wants the main folder while a branch is on its way there; undefined: none is. */
export async function underWay(repo: string, x: Tab): Promise<MoveAnswer | undefined> {
  const w = wayToMain(repo), who = (o: BranchWay) => (o.tab === x.id ? "this tab" : `tab "${o.title}"`);
  if (!w) return undefined;
  const not = "Your request was NOT started: the folders are not what they were when you asked.";
  for (const end = Date.now() + WAIT_MS; wayToMain(repo)?.id === w.id && Date.now() < end; ) await sleep(150);
  const now = wayToMain(repo);
  if (!now) return { text: `While you asked, ${who(w)} was switching the project's main folder to branch '${w.branch}'. That is over now, the main folder is on '${(await currentBranch(repo)) ?? "no branch"}'. ` +
    `${not} Look again, and ask once more only if it is still needed.` };
  return { text: `A branch is being switched in this project right now: ${who(now)} takes branch '${now.branch}' into the main folder, for ${Math.round((Date.now() - now.at) / 1000)} s already (now: ${NOW[now.step]}). ` +
    `${not} Do not write into the project's files until it is over (a note about it comes to the chat). Go on with something else or tell the user, and ask once more later only if it is still needed.` };
}
