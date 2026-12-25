// A branch on its way to a folder, from the asking to the answer: the project's tabs show it, and an AI that asks for the main
// folder meanwhile is told of it at once.
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { sleep } from "../core/processes";
import type { BranchWay } from "../../bridge";
import { titleOf } from "../tabs/tabTitle";
import { type Tab, tabs } from "../tabs/tabs";
import { currentBranch } from "./git";
import type { MoveAnswer } from "./jump";

const ways = new Map<string, { key: string; way: BranchWay; told: Set<string> }>(); // by tab

/** To the main folder: one at a time in a project. */
export const wayToMain = (repo: string) => [...ways.values()].find((w) => w.key === projectKey(repo) && w.way.main)?.way;

/** All the project's tabs are told of a move to the main folder: its folders change. Of a branch that only gets a folder of its
 *  own, the tab it is of. */
function tell({ key, way, told }: { key: string; way: BranchWay; told: Set<string> }, over?: "done" | "not") {
  for (const t of way.main ? tabs.values() : []) if (t.repo && projectKey(t.repo) === key) told.add(t.id);
  win?.webContents.send("branch-way", [...told], way, over ?? ""); // (one that has left the project meanwhile hears of the end too)
}

export async function onItsWay<T>(x: Tab, repo: string, branch: string, main: boolean, fn: () => Promise<T>, done: (r: T) => boolean): Promise<T> {
  const mine = { key: projectKey(repo), told: new Set([x.id]), way: { tab: x.id, title: titleOf(x), branch, main, at: Date.now(), step: "" as const } as BranchWay };
  ways.set(x.id, mine);
  tell(mine);
  let ok = false;
  try { const r = await fn(); ok = done(r); return r; } finally {
    if (ways.get(x.id) === mine) ways.delete(x.id);
    tell(mine, ok ? "done" : "not");
  }
}
/** What of it goes on now, when it is something that may last. */
export function wayStep(tab: string, step: BranchWay["step"]) {
  const w = ways.get(tab);
  if (!w || w.way.step === step) return;
  w.way = { ...w.way, step };
  tell(w);
}

/** A wait that is told of only when it lasts longer than a moment. */
export async function stepIfLong<T>(tab: string, step: BranchWay["step"], wait: Promise<T>): Promise<T> {
  const say = setTimeout(() => wayStep(tab, step), 400);
  try { return await wait; } finally { clearTimeout(say); if (ways.get(tab)?.way.step === step) wayStep(tab, ""); }
}

const WAIT_MS = 8000; // most moves are over by then: the AI is answered with what came of it
const NOW: Record<BranchWay["step"], string> = {
  "": "saving the uncommitted work", last: "waiting for the end of the move before it", lock: "waiting for another git program to let the folder go", net: "asking origin",
  fetch: "downloading the branch's large files, that may take minutes", copy: "making a folder for the branch that leaves", files: "changing the files",
  held: "waiting for a program that holds a file", back: "it did not work, the files are being put back", subs: "filling the submodules",
};
/** What an AI is answered that wants the main folder while a branch is on its way there; undefined: none is. */
export async function underWay(repo: string, x: Tab): Promise<MoveAnswer | undefined> {
  const w = wayToMain(repo);
  if (!w) return undefined;
  const who = w.tab === x.id ? "this tab" : `tab "${w.title}"`, not = "Your request was NOT started: the folders are not what they were when you asked.";
  for (const end = Date.now() + WAIT_MS; wayToMain(repo)?.at === w.at && Date.now() < end; ) await sleep(150);
  const now = wayToMain(repo);
  if (now?.at !== w.at) return { text: `While you asked, ${who} was switching the project's main folder to branch '${w.branch}'. That is over now, the main folder is on '${(await currentBranch(repo)) ?? "no branch"}'. ` +
    `${not} Look again, and ask once more only if it is still needed.` };
  return { text: `A branch is being switched in this project right now: ${who} takes branch '${w.branch}' into the main folder, for ${Math.round((Date.now() - w.at) / 1000)} s already (now: ${NOW[now.step]}). ` +
    `${not} Do not write into the project's files until it is over (a note about it comes to the chat). Go on with something else or tell the user, and ask once more later only if it is still needed.` };
}
