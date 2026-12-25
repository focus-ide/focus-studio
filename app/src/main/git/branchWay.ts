// A branch on its way to a folder, from the asking to the answer: the project's tabs show it, and an AI that asks for the main
// folder meanwhile is told of it at once.
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import type { BranchWay } from "../../bridge";
import { titleOf } from "../tabs/tabTitle";
import { type Tab, tabs } from "../tabs/tabs";
import type { MoveAnswer } from "./jump";

const ways = new Map<string, { key: string; way: BranchWay }>(); // by tab

/** To the main folder: one at a time in a project. */
export const wayToMain = (repo: string) => [...ways.values()].find((w) => w.key === projectKey(repo) && w.way.main)?.way;

/** All the project's tabs are told of a move to the main folder: its folders change. Of a branch that only gets a folder of its
 *  own, the tab it is of. */
function tell(key: string, way: BranchWay, over?: "done" | "not") {
  const ids = way.main ? [...tabs.values()].filter((t) => t.id === way.tab || (t.repo && projectKey(t.repo) === key)).map((t) => t.id) : [way.tab];
  win?.webContents.send("branch-way", ids, way, over ?? "");
}

export async function onItsWay<T>(x: Tab, repo: string, branch: string, main: boolean, fn: () => Promise<T>, done: (r: T) => boolean): Promise<T> {
  const mine = { key: projectKey(repo), way: { tab: x.id, title: titleOf(x), branch, main, at: Date.now(), step: "" as const } as BranchWay };
  ways.set(x.id, mine);
  tell(mine.key, mine.way);
  let ok = false;
  try { const r = await fn(); ok = done(r); return r; } finally {
    if (ways.get(x.id) === mine) ways.delete(x.id);
    tell(mine.key, mine.way, ok ? "done" : "not");
  }
}
/** What of it goes on now, when it is something that may last. */
export function wayStep(tab: string, step: BranchWay["step"]) {
  const w = ways.get(tab);
  if (!w || w.way.step === step) return;
  w.way = { ...w.way, step };
  tell(w.key, w.way);
}

/** What an AI is answered that wants the main folder while a branch is on its way there; undefined: none is. */
export function underWay(repo: string, x: Tab): MoveAnswer | undefined {
  const w = wayToMain(repo);
  if (!w) return undefined;
  return { text: `A branch is being switched in this project right now: ${w.tab === x.id ? "this tab" : `tab "${w.title}"`} takes branch '${w.branch}' into the main folder ` +
    `(began ${Math.max(1, Math.round((Date.now() - w.at) / 1000))} s ago, it usually takes a few seconds). Your request was NOT started. Do not touch the project's files meanwhile; ` +
    `wait about 10 seconds (sleep), then look again and ask once more only if it is still needed: the main folder will be on '${w.branch}' then.` };
}
