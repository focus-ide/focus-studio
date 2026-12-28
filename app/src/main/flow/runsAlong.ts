// The unfinished runs of a tab's workflows when the tab goes into an archive (tabs/tabArchive.ts): the conversations of their participants go along as
// those of the chat's AIs do; in the new place what of them has come is kept. Plain files, the tab need not be open. No electron here.
import * as fs from "fs";
import * as path from "path";
import type { FlowRun, FlowScheme } from "../../flowTypes";
import type { MemberKind } from "../../tabTypes";
import { newest, writeSafe } from "../core/safeFile";
import { aiOfSeat } from "./graph";

/** A run as run.ts keeps it, as far as it matters here. */
interface Kept { title?: string; name?: string; run: FlowRun; scheme: FlowScheme; talks?: Record<string, { session?: string; sub?: string }>; folder?: Record<string, string> }

/** The folder of the runs, from the tab's. */
export const RUNS = "workflow/runs";
function unfinished(dir: string): { at: string; d: Kept }[] {
  const root = path.join(dir, RUNS);
  let all: string[] = [];
  try { all = fs.readdirSync(root).filter((n) => /^\d+$/.test(n)); } catch { /* the tab has none */ }
  return all.flatMap((n) => {
    const at = path.join(root, n);
    try {
      const d = JSON.parse(fs.readFileSync(newest(path.join(at, "run.json")), "utf8")) as Kept;
      return d.run.state === "done" || d.run.state === "stopped" ? [] : [{ at, d }];
    } catch { return []; } // not a run's folder
  });
}

/** The names of the tab's runs that are not over. */
export const unfinishedRuns = (dir: string) => unfinished(dir).map(({ d }) => d.title || d.name || String(d.run.no));

/** How many runs of the tab are not over, and the conversations of their participants. (One with memory of a call alone has none to go on with.) */
export function runsOf(dir: string): { n: number; talks: { kind: MemberKind; id: string; sub?: string }[] } {
  const all = unfinished(dir);
  return { n: all.length, talks: all.flatMap(({ d }) => Object.entries(d.talks ?? {}).flatMap(([seat, { session, sub }]) => {
    const ai = aiOfSeat(d.scheme, seat);
    return session && ai && ai.memory !== "call" ? [{ kind: ai.kind, id: session, sub }] : [];
  })) };
}

/** The tab has come to a new place. own: the conversations that are there for it: a participant without one begins anew. The subscriptions are those of the other
 *  computer. Nobody is to write into the copy of the scheme's folder: an archive does not keep that. */
export function settleRuns(dir: string, own: Set<string>) {
  for (const { at, d } of unfinished(dir)) try {
    d.talks = Object.fromEntries(Object.entries(d.talks ?? {}).flatMap(([seat, { session }]) => (session && own.has(session) ? [[seat, { session }]] : [])));
    writeSafe(path.join(at, "run.json"), JSON.stringify(d, null, 1));
    for (const f of Object.keys(d.folder ?? {})) {
      const file = path.join(at, "folder", f);
      if (!f.split(/[\\/]/).includes("..") && fs.existsSync(file)) fs.chmodSync(file, fs.statSync(file).mode & ~0o222);
    }
  } catch { /* it stays as it came: a conversation that is not here is seen when its participant is called */ }
}
