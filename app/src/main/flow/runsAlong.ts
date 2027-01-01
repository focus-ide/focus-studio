// The unfinished runs of a tab's workflows when the tab goes into an archive (tabs/tabArchive.ts): the conversations of their participants go along as
// those of the chat's AIs do; in the new place what of them has come is kept. Plain files, the tab need not be open. No electron here.
import * as fs from "fs";
import * as path from "path";
import type { FlowAi, FlowCall, FlowRun, FlowScheme } from "../../flowTypes";
import type { MemberKind } from "../../tabTypes";
import { inFolder } from "../core/folders";
import { newest, writeSafe } from "../core/safeFile";
import { nameIn, noProject } from "../tabs/importGuards";
import { filesOf } from "./each";
import { castOf } from "./engine";
import { ahead, aiAt, aiOfSeat } from "./graph";
import { seal } from "./store";

/** A run as run.ts keeps it, as far as it matters here. */
interface Kept { title?: string; name?: string; run: FlowRun; scheme: FlowScheme; talks?: Record<string, { session?: string; sub?: string }>; folder?: Record<string, string> }

/** The folder of the runs, from the tab's. */
export const RUNS = "workflow/runs";
function foldersIn(dir: string): string[] {
  const root = path.join(dir, RUNS);
  try { return fs.readdirSync(root).filter((n) => /^\d+$/.test(n)).map((n) => path.join(root, n)); } catch { return []; } // the tab has none
}
function kept(dir: string): { at: string; d: Kept }[] {
  return foldersIn(dir).flatMap((at) => {
    try {
      const d = JSON.parse(fs.readFileSync(newest(path.join(at, "run.json")), "utf8")) as Kept;
      return Array.isArray(d.run?.calls) ? [{ at, d }] : [];
    } catch { return []; } // not a run's folder
  });
}
export const unfinished = (dir: string) => kept(dir).filter(({ d }) => d.run.state !== "done" && d.run.state !== "stopped");

const nameOfRun = ({ d }: { d: Kept }) => d.title || d.name || String(d.run.no);
/** The names of the tab's runs that are not over. */
export const unfinishedRuns = (dir: string) => unfinished(dir).map(nameOfRun);

/** The AIs a run may still call: those of the squares it can come to from where it stands. One that is nowhere (it was cut between two steps) may call any. */
function wanted({ scheme: s, run: r }: Kept): Set<FlowAi> {
  const now = [...r.calls.filter((c) => c.state !== "done").map((c) => c.square), ...Object.entries(r.boxes ?? {}).filter(([, l]) => l.length).map(([id]) => id)];
  const at = now.length ? ahead(s, now) : new Set(s.squares.map((q) => q.id));
  return new Set(s.squares.filter((q) => at.has(q.id)).flatMap((q) => [...castOf(q).map((n) => aiAt(s, q, n)), ...(q.each?.scheme.squares ?? []).flatMap((x) => castOf(x).map((n) => aiAt(s, q, n, q.each!.scheme)))]).filter((a) => a !== undefined));
}
/** The names of the tab's runs that are not over, and the conversations of their participants; done: of one the work cannot come to any more. (One with memory of a call alone has none to go on with.) */
export function runsOf(dir: string): { names: string[]; talks: { kind: MemberKind; id: string; sub?: string; done?: true }[] } {
  const all = unfinished(dir);
  return { names: all.map(nameOfRun), talks: all.flatMap(({ d }) => { const still = wanted(d); return Object.entries(d.talks ?? {}).flatMap(([seat, { session, sub }]) => {
    const ai = aiOfSeat(d.scheme, seat);
    return session && ai && ai.memory !== "call" ? [{ kind: ai.kind, id: session, sub, ...(still.has(ai) ? {} : { done: true as const }) }] : [];
  }); }) };
}

/** A run out of an archive names files of the tab's folder (or of its project) alone: one that lies elsewhere, or on another computer, is as one that is gone, and so is a project that is none. */
function ownFiles(at: string, dir: string) {
  const file = newest(path.join(at, "run.json")), here = (p: string) => path.resolve(dir, path.sep === "/" ? p.replace(/\\/g, "/") : p);
  let changed = false;
  const gone = (p: string) => { changed = true; return path.join(path.relative(dir, at), "elsewhere", nameIn(p)); }, out = (p: string) => !inFolder(dir, here(p));
  const d = JSON.parse(fs.readFileSync(file, "utf8"), (k, v) => (typeof v === "string" ? ((k === "path" && out(v)) || (/^(project|repo|at)$/.test(k) && noProject(here(v), dir)) ? gone(v) : v)
    : k === "refs" && Array.isArray(v) ? v.map((x) => (typeof x === "string" && out(x) ? gone(x) : x)) : v));
  if (changed) rewrite(at, d);
}
/** By the time of its file it is told when a run ended: that stays. */
function rewrite(at: string, d: object) {
  const file = path.join(at, "run.json"), when = fs.statSync(newest(file)).mtime;
  writeSafe(file, JSON.stringify(d, null, 1));
  fs.utimesSync(file, when, when);
}

/** The tab has come to a new place. own: the conversations that are there for it: a participant without one begins anew. The subscriptions are those of the other
 *  computer. Nobody is to write into the copy of the scheme's folder: an archive does not keep that. */
export function settleRuns(dir: string, own: Set<string>) {
  for (const at of foldersIn(dir)) try { ownFiles(at, dir); } catch { /* not a run's folder */ }
  // the folders in which AIs worked apart are the other computer's, or another tab's here: what an AI had made there came along (apart.ts)
  const alone = (calls: FlowCall[] = []): boolean => calls.map((c) => { const had = !!c.apart; delete c.apart; return [had, ...(c.subs ?? []).map((x) => alone(x.run?.calls))].some(Boolean); }).some(Boolean);
  for (const { at, d } of kept(dir)) try { if ([alone(d.run.calls), alone(d.run.gone?.calls)].some(Boolean)) rewrite(at, d); } catch { /* one that is not understood stays as it came */ }
  // what a run was given is not to be written to here either
  for (const { at, d } of kept(dir)) try { seal(filesOf(d.scheme, d.run).map((f) => ({ ...f, path: path.resolve(dir, path.sep === "/" ? f.path.replace(/\\/g, "/") : f.path) })), at); } catch { /* one that is not understood stays as it came */ }
  for (const { at, d } of unfinished(dir)) try {
    d.talks = Object.fromEntries(Object.entries(d.talks ?? {}).flatMap(([seat, { session }]) => (session && own.has(session) ? [[seat, { session }]] : [])));
    writeSafe(path.join(at, "run.json"), JSON.stringify(d, null, 1));
    for (const f of Object.keys(d.folder ?? {})) {
      const file = path.join(at, "folder", f);
      if (!f.split(/[\\/]/).includes("..") && fs.existsSync(file)) fs.chmodSync(file, fs.statSync(file).mode & ~0o222);
    }
  } catch { /* it stays as it came: a conversation that is not here is seen when its participant is called */ }
}
