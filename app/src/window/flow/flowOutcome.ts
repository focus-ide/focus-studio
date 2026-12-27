// What a run came to: the work that was accepted, the other things it made as they were last, how it got there and what those who checked it
// said last. Plain rules over plain data, nothing is drawn here (flowResult.ts does that).
import type { FlowCall, FlowFile, FlowGiven, FlowParcel, FlowRun, FlowScheme, FlowSquare } from "../../flowTypes.js";
import { cameOut, type Stage, stagesOf } from "./flowStages.js";

/** One thing to look at: a file, or the words of a parcel. */
export interface Item { parcel: string; label: string; given: FlowGiven; file?: FlowFile }
/** A part of the way: a stage, or a square of the user when there are none. rounds: how often its work was done; picked: which of how many the
 *  user chose; returned: how often they sent the work back, said: with what words the last time; over: the checks were out of rounds. */
export interface Step { name: string; rounds: number; picked?: { nos: number[]; of: number }; returned: number; said?: string; over?: true }
export interface Outcome { items: Item[]; steps: Step[]; words: { q: FlowSquare; given: FlowGiven }[]; calls: number; ms: number }

/** What a run is about, for its result: the beginning of the task's words. */
export function runTitle(r: FlowRun): string {
  const line = (r.givens[0]?.text ?? "").split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
  return line.length <= 60 ? line : `${line.slice(0, 60).replace(/\s+\S*$/, "")}…`;
}

const content = (s: FlowScheme, name: string) => s.parcels.find((p) => p.name === name)?.content;
const holds = (g: FlowGiven) => !!g.text || g.files.length > 0;
const lastOf = (r: FlowRun, name: string) => r.givens.filter((g) => g.parcel === name).at(-1);
const callOf = (r: FlowRun, g: FlowGiven) => r.calls.find((c) => c.id === g.call);
/** The parcel sends the work back, whatever else it says. */
const returns = (s: FlowScheme, name: string) => { const l = s.arrows.filter((a) => a.parcel === name && !a.context); return !!content(s, name)?.revise || (l.length > 0 && l.every((a) => a.back)); };
/** Squares that judge what others made: they lead into a join, or can send it back. */
function checks(s: FlowScheme, q: FlowSquare) {
  const join = (id: string) => !!s.squares.find((x) => x.id === id)?.code?.join;
  return !!q.who && !q.each && (join(q.id) || s.arrows.some((a) => a.from === q.id && !a.context && (a.back || join(a.to))));
}

/** The work a parcel speaks of: itself when it holds something that was made; a mere sign, a word of a judge: what came to the one who gave it. */
function workOf(s: FlowScheme, r: FlowRun, g: FlowGiven, seen = new Set<number>()): FlowGiven | undefined {
  if (seen.has(g.no)) return undefined;
  seen.add(g.no);
  const q = s.squares.find((x) => x.id === g.from), judged = !!q && (!q.who || checks(s, q));
  if (g.files.length || (g.text && !judged)) return g.from === "start" ? undefined : g;
  const c = callOf(r, g), before = c ? [...c.came.map((x) => x.given), ...c.shows].flatMap((no) => r.givens.find((x) => x.no === no) ?? []) : [];
  // a model or a clip rather than the pictures taken of it; else the latest that holds files, else the latest words
  const works = before.sort((a, b) => b.no - a.no).flatMap((x) => workOf(s, r, x, seen) ?? []), of = (kind: string) => works.find((x) => x.files.some((f) => f.kind === kind));
  return of("model") ?? of("video") ?? works.find((x) => x.files.length) ?? works[0] ?? (holds(g) ? g : undefined);
}

const RANK = ["model", "video", "image", "audio", "any", "code"];
const byKind = (l: FlowFile[]) => [...l].sort((a, b) => RANK.indexOf(a.kind) - RANK.indexOf(b.kind));
/** A parcel's things, a file each; the words of one without files. picked: which numbers they had where they were chosen from. */
function thingsOf(r: FlowRun, g: FlowGiven): Item[] {
  const from = g.of === undefined ? undefined : r.givens.find((x) => x.no === g.of), nos = new Map(from?.files.map((f, i) => [f.path, i + 1]) ?? []);
  if (!g.files.length) return g.text ? [{ parcel: g.parcel, label: g.parcel, given: g }] : [];
  return byKind(g.files).map((file) => ({ parcel: g.parcel, given: g, file, label: nos.has(file.path) ? `${g.parcel} №${nos.get(file.path)}` : g.files.length === 1 ? g.parcel : file.role ?? file.name.replace(/\.[^.]*$/, "") }));
}

/** Which parcels make up the result besides the main one, when the scheme does not say: what was made last under each name. Not among them: the
 *  input, what sent the work back, the words of those who judge, and a series of which something was chosen. */
function others(s: FlowScheme, given: (name: string) => boolean): string[] {
  const by = (name: string, who: (q: FlowSquare) => boolean) => s.squares.some((q) => who(q) && s.arrows.some((a) => a.from === q.id && a.parcel === name));
  const choice = (p: FlowParcel) => !!p.content.pick && !p.content.revise && by(p.name, (q) => !checks(s, q)), chosen = new Set(s.parcels.flatMap((p) => (choice(p) && p.content.of && given(p.name) ? [p.content.of] : [])));
  return s.parcels.filter((p) => p.name !== s.input && !chosen.has(p.name) && !returns(s, p.name)
    && (p.content.files || p.content.folder || p.content.roles || choice(p) || (p.content.text && !p.content.pick && by(p.name, (q) => !!q.who && !checks(s, q))))).map((p) => p.name);
}
/** What a finished run is going to show, by the names of its parcels: before it is there. */
export function expected(s: FlowScheme): string[] {
  if (s.result) return [s.result.main, ...(s.result.also ?? [])];
  const all = others(s, () => true).filter((n) => s.arrows.some((a) => a.parcel === n)).reverse(), files = all.filter((n) => { const c = content(s, n)!; return c.files || c.pick || c.folder || c.roles; });
  // first what the last one looks at
  const last = s.arrows.filter((a) => a.to === "end").flatMap((a) => [a.parcel, ...(s.squares.find((q) => q.id === a.from)?.shows ?? [])]), first = (n: string) => Number(!last.includes(n));
  return (files.length ? files : all).sort((a, b) => first(a) - first(b));
}

const nosOf = (r: FlowRun, g: FlowGiven): Step["picked"] => {
  const from = r.givens.find((x) => x.no === g.of), nos = from ? g.files.map((f) => from.files.findIndex((x) => x.path === f.path) + 1).filter((n) => n > 0) : [];
  return from && nos.length && from.files.length > 1 ? { nos, of: from.files.length } : undefined;
};
function step(s: FlowScheme, r: FlowRun, name: string, squares: FlowSquare[], stage?: Stage): Step | undefined {
  const ids = new Set(squares.map((q) => q.id)), calls = r.calls.filter((c) => ids.has(c.square) && c.state === "done"), users = new Set(squares.filter((q) => !q.who).map((q) => q.id));
  if (!calls.length) return undefined;
  const own = r.givens.filter((g) => users.has(g.from)), sent = own.filter((g) => s.arrows.some((a) => a.from === g.from && a.parcel === g.parcel && a.back && !a.context));
  const chosen = own.filter((g) => content(s, g.parcel)?.pick && !content(s, g.parcel)?.revise).at(-1), picked = chosen && nosOf(r, chosen);
  const said = sent.map((g) => g.text.trim()).filter(Boolean).at(-1);
  return { name, rounds: Math.max(...calls.filter((c) => !users.has(c.square) || !stage).map((c) => c.n), 1), ...(picked ? { picked } : {}), returned: sent.length, ...(said ? { said } : {}), ...(stage && cameOut(stage, s, r)?.over ? { over: true as const } : {}) };
}

const aiCalls = (s: FlowScheme, l: FlowCall[]): number => l.reduce((n, c) => {
  const q = s.squares.find((x) => x.id === c.square);
  return n + (!q || !q.who || q.code ? 0 : q.each ? (c.subs ?? []).reduce((m, x) => m + (x.run ? aiCalls(q.each!.scheme, x.run.calls) : 0), 0) : 1);
}, 0);

/** Of a finished run. */
export function outcomeOf(s: FlowScheme, r: FlowRun): Outcome {
  const end = r.givens.at(-1)!, named = s.result && lastOf(r, s.result.main), first = named && holds(named) ? named : workOf(s, r, end);
  const more = (s.result?.also ?? others(s, (n) => !!lastOf(r, n)?.files.length)).flatMap((n) => lastOf(r, n) ?? []).filter((g) => g !== first && holds(g)).sort((a, b) => (s.result?.also ? 0 : b.no - a.no));
  const seen = new Set<string>(), items = [...(first ? [first] : []), ...more].flatMap((g) => thingsOf(r, g)).filter(({ file: f }) => {
    // the same file goes from hand to hand, sometimes as a copy
    if (!f) return true;
    const keys = [f.path.toLowerCase(), `${f.name.toLowerCase()} ${f.size}`];
    return !(f.size && keys.some((k) => seen.has(k))) && !!keys.map((k) => seen.add(k));
  });
  const stages = stagesOf(s)?.stages, steps = (stages ? stages.map((x) => step(s, r, x.name, x.squares, x)) : s.squares.filter((q) => !q.who).map((q) => step(s, r, q.what, [q]))).flatMap((x) => x ?? []);
  const words = s.squares.filter((q) => checks(s, q) && !q.code).flatMap((q) => { const given = r.givens.filter((g) => g.from === q.id && g.text.trim()).at(-1); return given && given !== first ? [{ q, given }] : []; })
    .sort((a, b) => b.given.no - a.given.no).filter((x, i, l) => l.findIndex((y) => y.q.who === x.q.who) === i); // each of them once
  return { items, steps, words, calls: aiCalls(s, r.calls), ms: Math.max(0, (r.endAt ?? r.at) - r.at) };
}
