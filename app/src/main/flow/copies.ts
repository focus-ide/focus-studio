// The runs of a scheme that stand side by side in a tab, its copies: what each is called, which number it has, how it stands. Plain rules over plain data.
import type { FlowCall, FlowCopy, FlowGiven, FlowRun, FlowScheme } from "../../flowTypes";
import { squareOf } from "./engine";
import { aiNamed, allAis } from "./graph";

const LONG = 28;

/** A participant's name in a copy: "Ann-2"; of several copies of the participant itself "Ann-2.3". */
export function nameIn(s: FlowScheme, name: string, copy: number): string {
  const one = aiNamed(allAis(s), name);
  return one && one.name !== name ? `${one.name}-${copy}.${name.slice(one.name.length + 1)}` : `${name}-${copy}`;
}
/** What a copy is called: as it was named, else by the beginning of its task, or its first file. */
export function titleOf(title: string, text: string, files: string[], no: number): string {
  const line = title.trim() || (text.split("\n").find((x) => x.trim()) ?? files[0]?.replace(/\.[^.]*$/, "") ?? "").trim(), plain = line.replace(/\s+/g, " ").replace(/[.,:;!?]+$/, "");
  if (plain.length <= LONG) return plain || String(no);
  const cut = plain.slice(0, LONG), end = cut.lastIndexOf(" ");
  return `${(end > LONG / 2 ? cut.slice(0, end) : cut).replace(/[.,:;!?]+$/, "")}…`;
}
/** The least number nobody has. */
export const freeNumber = (taken: number[]) => { let n = 1; while (taken.includes(n)) n++; return n; };

/** The calls that are not done, with the scheme each belongs to; those inside of a "for each" too. */
const open = (s: FlowScheme, r: FlowRun, thing?: string): { s: FlowScheme; c: FlowCall; thing?: string }[] => r.calls.filter((c) => c.state !== "done").flatMap((c) => {
  const each = squareOf(s, c.square)?.each;
  return [{ s, c, thing }, ...(each ? (c.subs ?? []).flatMap((x) => (x.run?.state === "running" ? open(each.scheme, x.run, x.key) : [])) : [])];
});
/** What waits for the user in a run; of a "for each" with the thing it is about, square: its step alone then. */
export const waitsOf = (s: FlowScheme, r: FlowRun): FlowCopy["waits"] => (r.state !== "running" ? [] : open(s, r).flatMap(({ s: s_, c, thing }) => {
  const q = squareOf(s_, c.square);
  return q && !q.who && c.state === "open" ? [{ call: c.id, what: thing ? `${thing}: ${q.what}` : q.what, since: c.askedAt ?? c.at, ...(thing ? { square: q.what } : {}) }] : [];
}));
/** A "for each" does something by itself as soon as the run goes on: it has room for a thing nobody has begun, or all of them are through and what came of them is given. */
const moves = (s: FlowScheme, r: FlowRun): boolean => r.calls.some((c) => {
  const each = c.state === "done" ? undefined : squareOf(s, c.square)?.each, subs = c.subs ?? [], going = subs.filter((x) => x.run?.state === "running");
  return !!each && (c.state !== "open" || !going.length || (going.length < each.atOnce && subs.some((x) => !x.run)) || going.some((x) => moves(each.scheme, x.run!)));
});
/** All that is open in a run waits for the user: when it goes on, nobody is started and no limit is spent. (Not one with a time set for the answer: when that is over, others begin.) */
export function onlyWaits(s: FlowScheme, r: FlowRun): boolean {
  const all = open(s, r).flatMap(({ s: s_, c }) => squareOf(s_, c.square) ?? []).filter((q) => !q.each);
  return (r.state === "running" || r.state === "cut") && all.length > 0 && all.every((q) => !q.who && !q.wait && !q.lead) && !moves(s, r);
}
/** How a run stands, in the few words of its tab. */
export function copyOf(s: FlowScheme, r: FlowRun, copy: number, title: string, workers: string[]): FlowCopy {
  const on = r.calls.filter((c) => c.state !== "done"), waits = waitsOf(s, r), at = on.find((c) => c.state === "open") ?? on[0], q = at && squareOf(s, at.square);
  const hides = (g: FlowGiven) => r.state !== "done" && r.state !== "stopped" && !!s.parcels.find((p) => p.name === g.parcel)?.content.hidden; // (it stays with Focus until the run is over)
  const made = r.givens.filter((g) => g.from !== "start" && !hides(g) && g.files.some((f) => f.kind === "model" || f.kind === "image")), last = made.filter((g) => g.files.some((f) => f.kind === "model")).at(-1) ?? made.at(-1);
  const now = r.state === "running" ? open(s, r).filter(({ s: s_, c }) => !squareOf(s_, c.square)?.each) : [], place = now.every(({ c }) => c.state === "waiting") ? now.find(({ c }) => c.place)?.c.place!.kind : undefined;
  return { no: r.no, copy, title, state: r.state, ...(r.time ? { time: r.time.all } : {}), ...(last ? { made: last.files } : {}), doing: q?.stage ?? q?.what ?? "", waits, workers, ...(now.some(({ c }) => c.trouble) ? { stands: true as const } : {}), ...(place ? { place } : {}) };
}
