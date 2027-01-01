// Whether anything leads into the folders for tries of a run is found out in a process of its own (tidyAside.ts): every file that stays is read whole there, and all that was said in the tab.
import type { FlowRun, FlowScheme } from "../../flowTypes";
import { type Known, planTidy, stillFree, tabSpoken, type Tidy } from "./tidy";

/** home: the tab's folder; dir, s, r: the run; live: the runs on view as they are now; more: other words of the tab; known: what was read in the files before; again: what was found free, to be held once more against what was said by now. */
export interface TidyOrder { home: string; dir: string; s: FlowScheme; r: FlowRun; live: FlowRun[]; more: string[]; known: Known; again?: Tidy }
export interface TidyAnswer { plan?: Tidy; known?: Known; error?: string }

export async function lookOver(o: TidyOrder): Promise<TidyAnswer> {
  try {
    const told = await tabSpoken(o.home, o.live, o.more);
    return { plan: o.again ? stillFree(o.again, o.dir, told) : await planTidy(o.dir, o.s, o.r, told, false, o.known), known: o.known };
  }
  catch (e) { return { error: e instanceof Error ? e.stack ?? e.message : String(e) }; }
}
process.parentPort?.on("message", ({ data }: { data: TidyOrder }) => void lookOver(data).then((a) => process.parentPort.postMessage(a)));
