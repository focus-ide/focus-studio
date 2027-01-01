// The case of a run: what the user said, the versions of the work, the remarks on it and what became of each. All of it is read out of the run itself - its parcels, its
// chats, its notes: nothing is kept twice, so nothing can differ after a restart. Every thing of a "for each" has a case of its own inside of that of the run. Plain rules over
// plain data, like engine.ts; its words for the AIs are in caseWords.ts.
import type { FlowCall, FlowChecked, FlowFile, FlowGiven, FlowMeasure, FlowNote, FlowPoint, FlowRemark, FlowRun, FlowScheme, FlowStep } from "../../flowTypes";
import type { Found, Report } from "../tools/toolReport";
import { type Part, partsOf } from "./each";
import { before, callOf, type Gift, givenOf, parcelOf, seesOnly, squareOf, waysOut } from "./engine";
import { above, CODE, doneBy } from "./graph";
import { wrongFlag } from "./watch";

/** Whose case a part of the run belongs to: "" - the run's own, else that of one thing, its square and its name (no name of a thing holds a |). After a return, or with its list given anew, a thing goes
 *  through its small scheme once more: that is another run, the case goes on. */
export const thingOf = (p: Part): string => (p.call ? `${p.call.square}|${p.sub!.key.toLowerCase()}` : "");
const same = (a = "", b = "") => a.toLowerCase() === b.toLowerCase();

// ---- the user's words ----

/** Something the user said while the run went on. no: its number in the run; by: the AI of the chat that passed it on, "" - the user; thing: said in the case of a thing; item: said to the run
 *  about one thing; called: that thing; square, call: where. */
export interface Word { no: number; by: string; quote?: string; text: string; files?: FlowFile[]; at: number; thing: string; item?: string; called?: string; square?: string; stage?: string; call?: number; given?: number }
/** Their own words, or such as were passed on word for word: only these allow something. */
export const isUsers = (w: Pick<Word, "by" | "quote">) => !w.by || !!w.quote;

type Said = { on: { word?: number }; w: Omit<Word, "no"> };
function said(s: FlowScheme, r: FlowRun): Said[] {
  const inside = partsOf(s, r).flatMap((p): Said[] => {
    const thing = thingOf(p), at = (square: string) => ({ thing, ...(p.sub ? { called: p.sub.key } : {}), square, ...(squareOf(p.s, square)?.stage ? { stage: squareOf(p.s, square)!.stage } : {}) });
    const marks = (g: FlowGiven) => (parcelOf(p.s, g.parcel)?.content.pick && g.files.length ? ` (marked: ${g.files.map((f) => f.name).join(", ")})` : "");
    const given = p.r.givens.filter((g) => g.from !== "start" && squareOf(p.s, g.from)?.who === "" && (g.text.trim() || g.quote?.trim() || g.along?.length));
    return [...given.map((g): Said => ({ on: g, w: { by: g.by ?? "", ...(g.quote ? { quote: g.quote } : {}), text: `${g.text}${marks(g)}`.trim(), ...(g.along ? { files: g.along } : {}), at: g.at, ...at(g.from), ...(g.call ? { call: g.call } : {}), given: g.no } })),
      ...Object.entries(p.r.chats ?? {}).flatMap(([id, chat]) => chat.says.filter((x) => !x.from).map((x): Said => ({ on: x, w: { by: "", text: x.text, ...(x.files ? { files: x.files } : {}), at: x.at, ...at(id), ...(x.call ? { call: x.call } : {}) } })))];
  });
  return [...inside, ...(r.notes ?? []).map((n): Said => ({ on: n, w: { by: n.by, ...(n.quote ? { quote: n.quote } : {}), text: n.text, ...(n.files ? { files: n.files } : {}), at: n.at, thing: n.thing ?? "", ...(n.item ? { item: n.item, called: n.item } : {}), ...(n.stage ? { stage: n.stage } : {}) } }))];
}
/** All that the user said, in its order. One count for the whole run; what has no number yet gets the next one, the earlier first (so runs of an earlier Focus are read like any other). */
export function wordsOf(s: FlowScheme, r: FlowRun): Word[] {
  const all = said(s, r).sort((a, b) => a.w.at - b.w.at);
  let last = Math.max(0, ...[...all.map((x) => x.on), ...(r.gone ? [...r.gone.givens, ...r.gone.notes] : [])].map((x) => x.word ?? 0));
  for (const x of all) x.on.word ??= ++last;
  return all.map((x) => ({ no: x.on.word!, ...x.w })).sort((a, b) => a.no - b.no);
}
const counted = (r: FlowRun) => (r.ord = (r.ord ?? 0) + 1);
/** Words to the run, or of one thing of it; their number comes back. (What was said before and has none yet gets its own first.) */
export function tell(s: FlowScheme, r: FlowRun, n: Omit<FlowNote, "at" | "ord" | "word">, now = Date.now()): number {
  wordsOf(s, r);
  const note: FlowNote = { ...n, at: now, ord: counted(r) };
  (r.notes ??= []).push(note);
  wordsOf(s, r);
  return note.word!;
}
/** Those that hold for a part of the run: a thing knows what was said of it and to the whole run, not what was said of another one; the run knows all. */
export function wordsFor(s: FlowScheme, r: FlowRun, p: Part): Word[] {
  const thing = thingOf(p);
  return wordsOf(s, r).filter((w) => !thing || w.thing === thing || (!w.thing && (!w.item || same(w.item, p.sub!.key))));
}
/** Said in the chat of the very square of a call. */
export const saidThere = (p: Part, c: FlowCall, w: Word): boolean => w.given === undefined && !!w.square && w.square === c.square && w.thing === thingOf(p);
/** Those a participant of a call may know: one that sees only what it was handed knows what was said in the chat of its own square. All that Focus tells it of the user's words goes through here and through reaches(). */
export const wordsAt = (s: FlowScheme, r: FlowRun, p: Part, c: FlowCall): Word[] => wordsFor(s, r, p).filter((w) => !seesOnly(p.s, c) || saidThere(p, c, w));
/** What was said since a participant took up its call, or was told of it last. What it made without knowing that is not taken yet. (A call of an earlier Focus tells nothing of that.) */
export const newsFor = (s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, who: string): Word[] => (c.basis ? wordsAt(s, r, p, c).filter((w) => w.no > (c.basis![who] ?? 0)) : []);
/** Words that reach a call while it is under way: those to all, or to its thing, and those in the chat of its own square. What was said at another part of the work comes with the next call. */
export const reaches = (p: Part, c: FlowCall, w: Word): boolean => saidThere(p, c, w) || (!seesOnly(p.s, c) && !w.square && !w.stage && (!w.thing || w.thing === thingOf(p)));
/** It has them now: with the call itself, or with the refusal that named them. Not when they were just typed to it: it may be giving at that very moment. */
export function knows(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, who: string): number {
  const last = wordsAt(s, r, p, c).at(-1)?.no ?? 0;
  (c.basis ??= {})[who] = last;
  return last;
}
/** Up to which of them a participant knew before this call. */
export const knewBefore = (r: FlowRun, c: FlowCall, who: string) => Math.max(0, ...r.calls.filter((x) => x !== c && x.id < c.id).map((x) => x.basis?.[who] ?? 0));

// ---- the versions of the work ----

/** again: given once more with the very files of the one before, so no new version. */
export interface Version { no: number; g: FlowGiven; p: Part; again?: true }
/** The same files, whatever they are called. (Of words alone nothing is said: the work they speak of may lie elsewhere.) */
function sameFiles(a: FlowGiven, b: FlowGiven): boolean {
  const prints = (g: FlowGiven) => g.files.map((f) => `${f.role ?? ""}|${f.print ?? ""}`).sort();
  return !!a.files.length && a.files.length === b.files.length && [...a.files, ...b.files].every((f) => f.print) && prints(a).join() === prints(b).join();
}
/** Every giving of a parcel in a case, whoever made it, with the number of its version, from 1. */
export function versionsOf(s: FlowScheme, r: FlowRun, thing: string, parcel: string): Version[] {
  const all = partsOf(s, r).filter((p) => thingOf(p) === thing).flatMap((p) => p.r.givens.filter((g) => g.parcel === parcel).map((g) => ({ g, p })));
  let no = 0;
  return all.map((x, i) => (i && sameFiles(all[i - 1].g, x.g) ? { no, ...x, again: true as const } : { no: ++no, ...x }));
}
const versionOf = (s: FlowScheme, r: FlowRun, p: Part, g: FlowGiven) => versionsOf(s, r, thingOf(p), g.parcel).find((v) => v.p.r === p.r && v.g.no === g.no)?.no ?? 0;
/** The parcels that remarks speak of in a scheme: its works. */
export const worksOf = (s: FlowScheme): string[] => [...new Set(s.parcels.flatMap((x) => x.content.review ?? []))];
const newest = (l: FlowGiven[]) => l.reduce<FlowGiven | undefined>((a, b) => (!a || b.no > a.no ? b : a), undefined);
/** The version that lies before a call: the newest of what came and what it is shown, else the one that what lies there speaks of, else the one that was there when it was made. A newer one that comes
 *  later is not it. */
export function workAt(r: FlowRun, c: FlowCall, parcel: string): FlowGiven | undefined {
  const laid = before(r, c), its = (l: FlowGiven[]) => newest(l.filter((g) => g.parcel === parcel));
  return its(laid) ?? its(laid.flatMap((g) => (g.of !== undefined && givenOf(r, g.of)) || [])) ?? r.givens.filter((g) => g.parcel === parcel && g.at <= c.at).at(-1);
}
const makes = (s: FlowScheme, square: string, work: string) => s.arrows.some((a) => a.from === square && a.parcel === work);
/** Which works a call is about: what its square makes, what it speaks of in remarks, what lies before it. */
export function worksFor(p: Part, c: FlowCall): string[] {
  const all = worksOf(p.s), own = waysOut(p.s, c.square).flatMap((w) => [w.parcel.name, ...(w.parcel.content.review ? [w.parcel.content.review] : [])]), laid = before(p.r, c).map((g) => g.parcel);
  const near = all.filter((w) => own.includes(w) || laid.includes(w));
  return near.length ? near : all.filter((w) => p.r.givens.some((g) => g.parcel === w)).slice(-1);
}
/** Of which works the remarks of a call may be: those its parcels are for, else what lies before it and is not its own. */
function judges(p: Part, c: FlowCall): string[] {
  const of = waysOut(p.s, c.square).flatMap((w) => w.parcel.content.review ?? []);
  return [...new Set(of.length ? of : worksFor(p, c).filter((w) => !makes(p.s, c.square, w)))];
}
/** The version a call judges: of the work that the parcel it gives is for, if that says it. */
export function judged(p: Part, c: FlowCall, parcel = ""): FlowGiven | undefined {
  const review = parcelOf(p.s, parcel)?.content.review;
  return (review ? [review] : judges(p, c)).flatMap((w) => workAt(p.r, c, w) ?? [])[0];
}

// ---- the remarks ----

/** Stands for all the checks a program has. */
export const EVERY = "*";

type Kind = FlowStep["kind"];
/** As what a square speaks of a work: a program, the user, the one who makes it, one who judges it. Of a remark on the whole series a thing's own participants are authors. */
export function kindOf(p: Part, square: string, work: string, ofRun = false): Kind {
  const q = squareOf(p.s, square);
  return q?.who === CODE && !q.code?.join ? "program" : q && !q.who ? "user" : makes(p.s, square, work) || (ofRun && !!p.call) ? "author" : "judge";
}
/** Did a thing get worse than it was? What is only known to be another, or was not measured this time, somebody has to look at. */
function beyond(now: FlowMeasure, was: FlowMeasure, way?: FlowRemark["worse"]): boolean {
  if ((now.count ?? 1) > (was.count ?? 1)) return true;
  if (now.value === undefined || was.value === undefined) return now.value !== was.value || (now.cause ?? "") !== (was.cause ?? "");
  return way === "more" ? now.value > was.value : way === "less" ? now.value < was.value : now.value !== was.value;
}
const measure = (x: FlowMeasure): FlowMeasure => ({ ...(x.value !== undefined ? { value: x.value } : {}), ...(x.count ? { count: x.count } : {}), ...(x.cause ? { cause: x.cause } : {}) });

/** A parcel that is not in the run yet: what would the remarks be with it. */
export interface Coming { p: Part; g: FlowGiven }
/** All remarks of a run with what became of each, in the order they were made. hide: parcels that are not to be known of. */
export function pointsOf(s: FlowScheme, r: FlowRun, hide?: (p: Part, g: FlowGiven) => boolean, coming?: Coming): FlowPoint[] {
  const out = new Map<number, FlowPoint>();
  const all = partsOf(s, r).flatMap((p) => p.r.givens.filter((g) => (g.points || g.checked || g.of !== undefined) && !hide?.(p, g)).map((g) => ({ ord: g.ord, at: g.at, run: () => told(s, r, out, p, g) })));
  const notes = (r.notes ?? []).filter(isUsers).flatMap((n) => (n.on ?? []).map((on) => ({ ord: n.ord, at: n.at, run: () => {
    const x = out.get(on.id), why = on.why ?? (n.quote?.trim() || n.text.trim());
    if (x) put(x, { state: on.state, kind: "user", who: "", from: "", at: n.at, version: on.version ?? x.version, ...(why ? { why } : {}), ...(n.word ? { word: n.word } : {}) });
  } })));
  for (const e of [...all, ...notes].sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0) || a.at - b.at)) e.run();
  if (coming) told(s, r, out, coming.p, coming.g);
  return [...out.values()].sort((a, b) => a.id - b.id);
}
/** What a parcel says of the work. */
function told(s: FlowScheme, r: FlowRun, out: Map<number, FlowPoint>, p: Part, g: FlowGiven) {
  const thing = thingOf(p), q = squareOf(p.s, g.from), who = q ? doneBy(q) : "", c = callOf(p.r, g.call ?? 0), main = (g.of !== undefined && givenOf(p.r, g.of)) || g;
  const versions = new Map<FlowGiven, number>(), versionAt = (on: FlowGiven) => { if (!versions.has(on)) versions.set(on, versionOf(s, r, p, on) || (versionsOf(s, r, thing, on.parcel).at(-1)?.no ?? 0) + 1); return versions.get(on)!; };
  /** The giving of a work this call had before it. */
  const lay = (work: string) => (work === main.parcel || !c ? main : workAt(p.r, c, work) ?? main);
  const beside = (from: string) => from !== g.from && !above(p.s, from).includes(g.from) && !above(p.s, g.from).includes(from);
  const there = new Set(out.keys());
  for (const m of g.points ?? []) {
    const x = out.get(m.id!), on = lay(x && x.thing === thing ? x.work : main.parcel), version = x && x.thing !== thing ? x.version : versionAt(on), kind = kindOf(p, g.from, x?.work ?? on.parcel, !!x && !x.thing);
    const step = { kind, who, from: g.from, at: g.at, version, look: on.at, ...(m.why ? { why: m.why } : {}), ...(m.word ? { word: m.word } : {}) };
    if ((g.term || (g.by && !g.quote)) && kind === "user") continue; // (in the user's place neither an AI nor the time that is over decides anything of a remark)
    if (!x) {
      const { id, what, state: _, why: _w, word: _n, ...rest } = m;
      out.set(id!, { ...rest, id: id!, what: what ?? "", thing, work: on.parcel, from: g.from, by: who, state: "open", version, steps: [{ ...step, state: "open", ...measure(m) }], seen: kind === "program" ? [{ version, at: g.at, ...measure(m) }] : [] });
    } else if (kind === "program") again(x, m, step);
    else if (kind === "author") { if (m.state === "disputed") put(x, { ...step, state: "disputed" }); else if (m.state === "fixed") x.claim = m.why || "-"; }
    else if (m.state) put(x, { ...step, state: m.state }, beside);
  }
  for (const x of out.values()) if (x.thing === thing && x.from === g.from && there.has(x.id) && !g.points?.some((m) => m.id === x.id)) {
    // what a check that was really done does not name any more is mended; one that was not done says nothing
    if (x.check !== undefined) { if (g.checked?.some((y) => (y.check === x.check || y.check === EVERY) && (!y.item || same(y.item, x.item)) && (y.key === undefined || y.key === x.key)) && x.work === main.parcel && x.state !== "fixed" && versionAt(main) >= x.version) put(x, { state: "fixed", kind: "program", who, from: g.from, at: g.at, version: versionAt(main), look: main.at }); }
    // a judge who looks once more and does not name a remark of its own leaves it as it is, whatever another one beside it says
    else if (x.steps[0].kind === "judge" && g.of !== undefined) {
      const on = lay(x.work), was = last(x);
      // (one that sees only what it was handed does not know what it said before: each time it names all it sees, and what it said of an earlier version has had its day)
      if ((q?.sees || q?.watches) && versionAt(on) > x.version && x.state === "open") { put(x, { state: "fixed", kind: "judge", who, from: g.from, at: g.at, version: versionAt(on), look: on.at }); continue; }
      (x.quiet ??= []).push(on.at);
      if (was.kind === "judge" && was.state !== "open" && was.look === on.at && beside(was.from)) put(x, { state: "open", kind: "judge", who, from: g.from, at: g.at, version: versionAt(on), look: on.at });
    }
  }
}
/** A program finds what it found before. What was let be, or is disputed, stays so for as long as it did not get worse, or has another cause now; that holds too when it was mended in between. */
function again(x: FlowPoint, m: FlowRemark, step: Omit<FlowStep, "state">) {
  x.seen = [...x.seen, { version: step.version, at: step.at, ...measure(m) }].sort((a, b) => a.version - b.version);
  if (step.version < x.version) return;
  const { id: _, state: _s, why: _w, word: _n, ...now } = m;
  Object.assign(x, { limit: undefined, value: undefined, count: undefined, cause: undefined, hard: undefined }, now, { version: step.version, claim: undefined });
  if (x.state === "disputed" && !beyond(m, last(x), x.worse)) return;
  const kept = x.kept && !beyond(m, x.kept, x.worse) ? x.kept : undefined, state = kept?.state ?? "open";
  if (x.state !== state) put(x, { ...step, state, ...(kept?.why ? { why: kept.why } : {}), ...(kept?.word ? { word: kept.word } : {}) });
}
/** The last word on a remark that counts. */
const last = (x: FlowPoint) => x.steps.filter((y) => !y.late).at(-1)!;
/** One who judges beside the giver of a step left the remark open when it looked at the same work. */
function heldOpen(x: FlowPoint, step: FlowStep, beside: (from: string) => boolean): boolean {
  const mine = new Map(x.steps.filter((y) => y.kind === "judge" && !y.late && y.look === step.look).map((y) => [y.from, y.state]));
  if (step.look !== undefined && x.quiet?.includes(step.look) && !mine.has(x.from)) mine.set(x.from, "open");
  return [...mine].some(([from, state]) => state === "open" && beside(from));
}
/** Something is said of a remark: the last word counts, but a late one, and one against another who looked at the same work beside it and left it open. A fact is closed by its own check, or by the user
 *  who says why. What the user let be only the user takes up again. */
function put(x: FlowPoint, step: FlowStep, beside: (from: string) => boolean = () => false) {
  const { kind, state } = step, of = x.seen.filter((y) => y.version <= step.version).at(-1), closes = state !== "open" && state !== "disputed";
  const late = (kind !== "user" && step.version < x.version) || (kind === "judge" && (state === "open" ? last(x).kind === "user" && last(x).state === "allowed" : heldOpen(x, step, beside)))
    || (!!x.hard && closes && kind !== "program" && !(kind === "user" && state === "allowed" && step.why));
  x.steps.push({ ...step, ...(of ? measure(of) : {}), ...(late ? { late: true as const } : {}) });
  if (late) return;
  x.state = state;
  x.claim = undefined;
  if (kind !== "program") {
    if (state === "allowed" || state === "nofault") x.kept = { state, ...(of ? measure(of) : {}), ...(step.why ? { why: step.why } : {}), ...(step.word ? { word: step.word } : {}) };
    else if (state === "open" && (kind === "user" || x.kept?.state === "nofault")) x.kept = undefined;
  }
  // it was let be as it was in an earlier version: a newer one that is worse stays open
  const now = x.seen.at(-1);
  if (now && kind !== "program" && x.kept?.state === state && now.version > step.version && beyond(now, x.kept, x.worse)) put(x, { state: "open", kind: "program", who: x.by, from: x.from, at: step.at, version: now.version });
  x.version = Math.max(x.version, step.version);
}
/** Which version of the work a remark was last looked at in, by a moment: what the user had before them when they spoke of it. */
export const lookedAt = (s: FlowScheme, r: FlowRun, id: number, at: number): number | undefined => {
  const x = pointsOf(s, r).find((y) => y.id === id);
  return x && Math.max(x.steps[0].version, ...x.steps.filter((y) => y.at <= at).map((y) => y.version), ...x.seen.filter((y) => y.at <= at).map((y) => y.version));
};

/** What others say of the very version a judge looks at, while it has not spoken itself: they stand beside it, neither above nor below; what was brought together of their words too. */
export function hiddenFrom(p: Part, c: FlowCall): (x: Part, g: FlowGiven) => boolean {
  const up = new Set(above(p.s, c.square)), had = new Set(before(p.r, c).map((g) => g.no));
  return (x, g) => c.state !== "done" && x.r === p.r && g.of !== undefined && g.from !== c.square && (!squareOf(p.s, g.from)?.watches || !!squareOf(p.s, c.square)?.watches) && !had.has(g.no) && !up.has(g.from) && !above(p.s, g.from).includes(c.square)
    && !!squareOf(p.s, g.from)?.who && (squareOf(p.s, g.from)!.who !== CODE || !!squareOf(p.s, g.from)!.code?.join) && workAt(p.r, c, givenOf(p.r, g.of)?.parcel ?? "")?.no === g.of;
}
/** A remark of one who only looks on. */
export const byWatcher = (s: FlowScheme, x: Pick<FlowPoint, "from" | "thing">): boolean => !x.thing && !!s.watchers?.some((w) => w.id === x.from);
/** The remarks a call has to do with: on its works, and those on the whole series that name its thing. Of what those who look on remarked only the one who made that work hears; they themselves look at each version afresh. */
export function pointsFor(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall): FlowPoint[] {
  const thing = thingOf(p), works = worksFor(p, c);
  if (squareOf(p.s, c.square)?.watches) return [];
  return pointsOf(s, r, hiddenFrom(p, c)).filter((x) => !byWatcher(s, x) || (!p.call && makes(p.s, c.square, x.work))).filter((x) => (x.thing === thing && works.includes(x.work)) || (!!thing && !x.thing && !!x.item && same(x.item, p.sub!.key)));
}

/** Why remarks cannot be taken; undefined: they can. Nobody has to speak of every one: what is not named stays as it was. parcel: with which they are given; quoted: words of the user are there for them. */
export function wrongPoints(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, list: FlowRemark[], { parcel = "", quoted = true } = {}): string | undefined {
  if (!list.length) return undefined;
  if (seesOnly(p.s, c) && list.some((m) => m.id !== undefined)) return "You have no numbers of remarks here: a new one goes without id, what you did about the work say in the text.";
  if (squareOf(p.s, c.square)?.watches) { for (const m of list) { const no = m.id !== undefined ? "You look at each version afresh: a remark goes without id." : wrongFlag(m.what, m.why); if (no) return no; } return judged(p, c, parcel) ? undefined : "The work you look at is not there."; }
  const seen = pointsFor(s, r, p, c), words = wordsFor(s, r, p), named = (l: FlowPoint[]) => l.map((x) => x.id).join(", ") || "none", of = judged(p, c, parcel), works = judges(p, c);
  if (!seen.length && !worksOf(p.s).length) return "This workflow keeps no remarks: say it in the text of your parcel.";
  for (const m of list) {
    if (m.id === undefined) {
      if (!of || kindOf(p, c.square, of.parcel) === "author") return "A new remark comes from one who looks at the work of another. Say what you think in the text.";
      if (!m.what?.trim()) return "A remark says what is wrong: points: [{ what, where }].";
      if (works.length > 1 && !parcelOf(p.s, parcel)?.content.review) return `Of which work is it${seesOnly(p.s, c) ? "" : `: ${works.map((w) => `[${w}]`).join(" or ")}`}? Give a new remark with the parcel that is for the remarks on it.`;
      continue;
    }
    const x = seen.find((y) => y.id === m.id);
    if (!x) return `There is no remark ${m.id} here. Open: ${named(seen.filter((y) => y.state === "open" || y.state === "disputed"))}.`;
    const kind = kindOf(p, c.square, x.work, !x.thing), can = kind === "author" ? ["fixed", "disputed"] : kind === "user" ? ["allowed", "open"] : x.hard ? ["open"] : ["fixed", "nofault", "allowed", "open"];
    if (x.hard && kind === "judge" && m.state !== "open") return `Remark ${m.id} is a fact that a check found: it is closed by that check, or by the user who says why it is right as it is. What you think of it say in the text, or with state "open" and why.`;
    if (!m.state || !can.includes(m.state)) return `Remark ${m.id}: state is one of ${can.join(", ")}.`;
    if (kind === "user" && !quoted) return `Remark ${m.id}: only the user lets it be, in words of their own.`;
    if (m.state === "allowed" && kind === "judge") {
      const w = words.find((y) => y.no === m.word);
      if (!w || !isUsers(w)) return `Remark ${m.id}: "allowed" is the user's word. word: the number of what they said that lets it be; if they said nothing like it, leave it open and write what you advise.`;
    }
    if (["disputed", "nofault"].includes(m.state) && !m.why?.trim()) return `Remark ${m.id}: say why.`;
    if (m.state === "allowed" && x.hard && !m.why?.trim()) return `Remark ${m.id} is a fact, not an opinion: why is it right as it is?`;
    if (m.state === "open" && kind === "judge" && last(x).kind === "user" && x.state === "allowed") return `The user let remark ${m.id} be. If it is something else now, make a new remark of it.`;
  }
  return undefined;
}

/** What an error says, without what is another one each time: times, addresses, paths and the lines in them; the numbers it speaks of stay. By it a failure is known to be the same. */
export const causeOf = (text = ""): string => says(text)
  .replace(/(?:file:\/+)?(?:[A-Za-z]:)?(?:[\\/][^\s\\/:"'()]+){2,}(?::\d+){0,2}|[\w.-]+(?:[\\/][\w.-]+)*[\\/][\w-]+\.\w+(?::\d+){0,2}|[\w-]+\.[a-z]\w{0,4}:\d+(?::\d+)?/g, "")
  .replace(/\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z?)?|\b\d{1,2}:\d\d(?::\d\d)?(?:\.\d+)?|\b\d+(?:[.,]\d+)?\s?(?:ms|s|sec|seconds?|min|minutes?)(?![\p{L}\d])|\b0x[\da-f]+/giu, "")
  .replace(/\(\s*\)|\[\s*\]/g, "").replace(/\s+/g, " ").trim().slice(0, 300);

/** Its first line; one that ends with a colon says it in the next. */
function says(text: string): string { const all = text.split(/\r?\n/).filter((l) => l.trim()); return all.slice(0, Math.max(1, all.findIndex((l) => !/:\s*$/.test(l)) + 1)).join(" "); }

/** Where a finding lies, by names that stay from version to version: the words for the place, else the names in it; no coordinates, no folders, and of a single file not what it is called. */
function placeOf(f: Found, files: string[]): string {
  const bare = (x: string) => x.replace(/^.*[\\/]/, ""), names = Object.values(f.where ?? {}).flat().filter((x): x is string => typeof x === "string").map(bare);
  const at = f.place ?? names.join(", "), one = files.length === 1 ? bare(files[0]) : "";
  return (one ? at.split(one).join("") : at).replace(/-?\d+(?:\.\d+)?(?:\s*[,×x]\s*-?\d+(?:\.\d+)?)+(?:\s*px)?|-?\d+\.\d+|\d+\s*(?:px|%)/g, "").replace(/\s+/g, " ").replace(/^[\s:,.;()]+|[\s:,.;()]+$/g, "");
}
/** The answer of a precise tool as remarks; mere numbers are none. checked: the checks that looked at all there is. say: a finding in words; files: what the tool was handed; gate: a gate asked it, there
 *  what is to be mended is a fact. */
export function remarksOf(r: Pick<Report, "tool" | "found" | "unchecked" | "seen" | "settings">, say: (f: Found) => string, files: string[], gate = false): { points: FlowRemark[]; checked: FlowChecked[]; missed?: true } {
  const partly = new Set([...r.unchecked.map((u) => u.check), ...Object.entries(r.seen ?? {}).flatMap(([id, x]) => (x.done < x.of ? [id] : []))]), named = (check: string) => `${r.tool}.${check}`;
  const points = r.found.filter((f) => f.as !== "fact").map((f: Found & { key?: string; worse?: FlowRemark["worse"] }): FlowRemark => {
    const value = f.measured ?? f.n, side = f.worse ? f.worse : f.measured === undefined ? "more" : f.limit === undefined || f.limit === f.measured ? undefined : f.measured > f.limit ? "more" : "less", error = f.vars?.said ?? f.vars?.error ?? f.vars?.message;
    return { what: say(f), ...(f.place ? { where: f.place } : {}), check: named(f.check), key: f.key ?? placeOf(f, files), ...(f.measured !== undefined && f.n && f.n > 1 ? { count: f.n } : {}), ...(value !== undefined ? { value, ...(side ? { worse: side } : {}) } : {}), ...(f.limit !== undefined ? { limit: f.limit } : {}), ...(f.unit ? { unit: f.unit } : {}),
      ...(value === undefined && error ? { cause: String(error) } : {}), ...(gate && f.as === "fault" ? { hard: true as const } : {}) };
  });
  return { points, checked: Object.entries(r.settings.checks).filter(([id, c]) => c.on && !partly.has(id)).map(([id]) => ({ check: named(id) })), ...(partly.size ? { missed: true as const } : {}) };
}

const known = (m: Pick<FlowRemark, "check" | "item" | "key">) => [m.check ?? "", (m.item ?? "").toLowerCase(), m.key ?? ""].join("|");
/** Findings of a program: what one check finds several times at one place is one remark, as bad as the worst of them. (By their order they cannot be told apart from version to version.) */
function merged(points: FlowRemark[]): FlowRemark[] {
  const out = new Map<string, FlowRemark>();
  for (const m of points) {
    const now = { ...m, check: m.check ?? "", key: m.key ?? [m.what, m.where].map((x) => causeOf(x).replace(/\d+(?:[.,]\d+)*/g, "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" | "), cause: causeOf(m.cause) || (m.key === undefined && m.value === undefined ? causeOf(m.what) : "") || undefined }, was = out.get(known(now)); // (words alone: they are the cause themselves, so other numbers in them are another cause)
    const one = !was ? now : { ...(beyond({ value: now.value }, { value: was.value }, now.worse ?? "more") ? now : was), count: (was.count ?? 1) + (now.count ?? 1), hard: was.hard || now.hard, cause: [...new Set([was.cause, now.cause].filter(Boolean))].sort().join("; ") || undefined, where: [...new Set([was.where, now.where].filter(Boolean))].slice(0, 4).join("; ") || undefined };
    out.set(known(now), one);
  }
  return [...out.values()].map((m) => JSON.parse(JSON.stringify(m)));
}
/** Of the places a program names as checked only those with a remark: a thousand tests that passed are nothing to keep. */
const namedBefore = (s: FlowScheme, r: FlowRun, c: FlowCall, l: FlowChecked[]) => { const keys = new Set(pointsOf(s, r).filter((x) => x.from === c.square).map((x) => x.key)); return l.filter((y) => y.key === undefined || keys.has(y.key)); };
/** A gift with what the case keeps of it: the version it speaks of, the numbers of its remarks - a finding of a program that was there before has its number already - and up to which of the user's
 *  words it was made. It counts what it is given for: nothing may come between this and the giving. */
export function entered(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, g: Gift, basis?: number): Gift {
  g = { ...g, ...(g.checked?.some((y) => y.key !== undefined) ? { checked: namedBefore(s, r, c, g.checked) } : {}) };
  const of = judged(p, c, g.parcel), speaks = !parcelOf(p.s, g.parcel)?.content.pick && !worksOf(p.s).includes(g.parcel) && !!of, its = { ...(speaks ? { of: of!.no } : {}), ...(basis !== undefined ? { basis } : {}), ord: counted(r) };
  if (!g.points?.length) return { ...g, ...its };
  const thing = thingOf(p), old = pointsOf(s, r).filter((x) => x.key !== undefined && x.from === c.square && x.thing === thing && x.work === of?.parcel), gate = !!squareOf(p.s, c.square)!.gate;
  let id = Math.max(0, ...[...partsOf(s, r).flatMap((x) => x.r.givens), ...(r.gone?.givens ?? [])].flatMap((y) => y.points ?? []).map((x) => x.id ?? 0));
  if (!of || kindOf(p, c.square, of.parcel) !== "program") return { ...g, points: g.points.map(({ hard: _, check: _c, key: _k, ...m }) => ({ ...m, id: m.id ?? ++id })), ...its };
  return { ...g, points: merged(g.points).map(({ hard, ...m }) => ({ ...m, ...(hard && gate ? { hard } : {}), id: old.find((x) => known(x) === known(m))?.id ?? ++id })), ...its };
}

/** Where a gate sends the work: back when it found a fact this time that is open: its author does not dispute it, the user did not allow it. What is disputed goes on to those who judge, with it all
 *  that was said; so does what was found earlier and not looked at this time (left): the author can do nothing about it. What another gate found that one looks at again. g: a gift that entered() made. */
export function gateWay(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, g: Gift): { parcel: string; open: FlowPoint[]; left: FlowPoint[] } {
  const gate = squareOf(p.s, c.square)!.gate!, of = givenOf(p.r, g.of ?? 0);
  const coming: FlowGiven = { no: 0, parcel: g.parcel, from: c.square, call: c.id, text: g.text ?? "", files: [], round: 0, at: Date.now(), of: g.of, points: g.points, checked: g.checked, ord: g.ord };
  const all = pointsOf(s, r, undefined, { p, g: coming }).filter((x) => x.hard && x.state === "open" && x.from === c.square && x.thing === thingOf(p) && x.work === of?.parcel), open = all.filter((x) => g.points?.some((m) => m.id === x.id));
  return { parcel: open.length ? gate.back : gate.on, open, left: all.filter((x) => !open.includes(x)) };
}
