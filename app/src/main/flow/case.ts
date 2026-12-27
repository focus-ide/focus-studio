// The case of a run: what the user said, the versions of the work, the remarks on it and what became of each. All of it is read out of the run itself - its parcels, its
// chats, its notes: nothing is kept twice, so nothing can differ after a restart. Every thing of a "for each" has a case of its own inside of that of the run. Plain rules over
// plain data, like engine.ts; its words for the AIs are in caseWords.ts.
import type { FlowCall, FlowFate, FlowFile, FlowGiven, FlowPoint, FlowRemark, FlowRun, FlowScheme, FlowStep } from "../../flowTypes";
import { type Part, partsOf } from "./each";
import { before, type Gift, givenOf, parcelOf, squareOf, waysOut } from "./engine";
import { above, CODE, doneBy } from "./graph";

/** Whose case a part of the run belongs to: "" - the run's own, else that of one thing, its square and its name (no name of a thing holds a |). After a return a thing goes through its small scheme anew: that is another run, the case goes on. */
export const thingOf = (p: Part): string => (p.call ? `${p.call.square}|${p.sub!.key}` : "");
const same = (a = "", b = "") => a.toLowerCase() === b.toLowerCase();

// ---- the user's words ----

/** Something the user said while the run went on. no: its number in the run; by: the AI of the chat that passed it on, "" - the user; thing: said in the case of a thing; item: said to the run
 *  about one thing; square, call: where. */
export interface Word { no: number; by: string; quote?: string; text: string; files?: FlowFile[]; at: number; thing: string; item?: string; square?: string; stage?: string; call?: number; given?: number }
/** Their own words, or such as were passed on word for word: only these allow something. */
export const isUsers = (w: Pick<Word, "by" | "quote">) => !w.by || !!w.quote;

type Said = { on: { word?: number }; w: Omit<Word, "no"> };
function said(s: FlowScheme, r: FlowRun): Said[] {
  const inside = partsOf(s, r).flatMap((p): Said[] => {
    const thing = thingOf(p), at = (square: string) => ({ thing, square, ...(squareOf(p.s, square)?.stage ? { stage: squareOf(p.s, square)!.stage } : {}) });
    const given = p.r.givens.filter((g) => g.from !== "start" && squareOf(p.s, g.from)?.who === "" && (g.text.trim() || g.along?.length));
    return [...given.map((g): Said => ({ on: g, w: { by: g.by ?? "", ...(g.quote ? { quote: g.quote } : {}), text: g.text, ...(g.along ? { files: g.along } : {}), at: g.at, ...at(g.from), ...(g.call ? { call: g.call } : {}), given: g.no } })),
      ...Object.entries(p.r.chats ?? {}).flatMap(([id, chat]) => chat.says.filter((x) => !x.from).map((x): Said => ({ on: x, w: { by: "", text: x.text, ...(x.files ? { files: x.files } : {}), at: x.at, ...at(id), ...(x.call ? { call: x.call } : {}) } })))];
  });
  return [...inside, ...(r.notes ?? []).map((n): Said => ({ on: n, w: { by: n.by, ...(n.quote ? { quote: n.quote } : {}), text: n.text, ...(n.files ? { files: n.files } : {}), at: n.at, thing: "", ...(n.item ? { item: n.item } : {}) } }))];
}
/** All that the user said, in its order. One count for the whole run; what has no number yet gets the next one, the earlier first (so runs of an earlier Focus are read like any other). */
export function wordsOf(s: FlowScheme, r: FlowRun): Word[] {
  const all = said(s, r).sort((a, b) => a.w.at - b.w.at);
  let last = Math.max(0, ...all.map((x) => x.on.word ?? 0));
  for (const x of all) x.on.word ??= ++last;
  return all.map((x) => ({ no: x.on.word!, ...x.w })).sort((a, b) => a.no - b.no);
}
/** Those that hold for a part of the run: a thing knows what was said of it and to the whole run, not what was said of another one; the run knows all. */
export function wordsFor(s: FlowScheme, r: FlowRun, p: Part): Word[] {
  const thing = thingOf(p);
  return wordsOf(s, r).filter((w) => !thing || w.thing === thing || (!w.thing && (!w.item || same(w.item, p.sub!.key))));
}
/** What was said since a participant took up its call, or was told of it last. What it made without knowing that is not taken yet. (A call of an earlier Focus tells nothing of that.) */
export const newsFor = (s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, who: string): Word[] => (c.basis ? wordsFor(s, r, p).filter((w) => w.no > (c.basis![who] ?? 0)) : []);
/** It has them now: with the call itself, or with the refusal that named them. Not when they were just typed to it: it may be giving at that very moment. */
export function knows(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, who: string): number {
  const last = wordsFor(s, r, p).at(-1)?.no ?? 0;
  (c.basis ??= {})[who] = last;
  return last;
}
/** Up to which of them a participant knew before this call. */
export const knewBefore = (r: FlowRun, c: FlowCall, who: string) => Math.max(0, ...r.calls.filter((x) => x !== c && x.id < c.id).map((x) => x.basis?.[who] ?? 0));

// ---- the versions of the work ----

export interface Version { no: number; g: FlowGiven; p: Part }
/** Every version of a parcel in a case, whoever made it, from 1. */
export const versionsOf = (s: FlowScheme, r: FlowRun, thing: string, parcel: string): Version[] => partsOf(s, r).filter((p) => thingOf(p) === thing)
  .flatMap((p) => p.r.givens.filter((g) => g.parcel === parcel).map((g) => ({ g, p }))).map((x, i) => ({ no: i + 1, ...x }));
const versionOf = (s: FlowScheme, r: FlowRun, p: Part, g: FlowGiven) => versionsOf(s, r, thingOf(p), g.parcel).find((v) => v.p.r === p.r && v.g.no === g.no)?.no ?? 0;
/** The parcels that remarks speak of in a scheme: its works. */
export const worksOf = (s: FlowScheme): string[] => [...new Set(s.parcels.flatMap((x) => x.content.review ?? []))];
/** The version that lies before a call: the newest of what came and what it is shown, else the one that was there when it was made. A newer one that comes later is not it. */
export function workAt(r: FlowRun, c: FlowCall, parcel: string): FlowGiven | undefined {
  const here = before(r, c).filter((g) => g.parcel === parcel);
  return here.reduce<FlowGiven | undefined>((a, b) => (!a || b.no > a.no ? b : a), undefined) ?? r.givens.filter((g) => g.parcel === parcel && g.at <= c.at).at(-1);
}
const makes = (s: FlowScheme, square: string, work: string) => s.arrows.some((a) => a.from === square && a.parcel === work);
/** Which works a call is about: what its square makes, what it speaks of in remarks, what lies before it. */
export function worksFor(p: Part, c: FlowCall): string[] {
  const all = worksOf(p.s), own = waysOut(p.s, c.square).flatMap((w) => [w.parcel.name, ...(w.parcel.content.review ? [w.parcel.content.review] : [])]), laid = before(p.r, c).map((g) => g.parcel);
  const near = all.filter((w) => own.includes(w) || laid.includes(w));
  return near.length ? near : all.filter((w) => p.r.givens.some((g) => g.parcel === w)).slice(-1);
}
/** The version a call judges: that of the work its remarks are for, else of one that lies before it and is not its own. */
export function judged(p: Part, c: FlowCall): FlowGiven | undefined {
  const of = waysOut(p.s, c.square).flatMap((w) => w.parcel.content.review ?? []), near = worksFor(p, c).filter((w) => !makes(p.s, c.square, w));
  return [...of, ...near].flatMap((w) => workAt(p.r, c, w) ?? [])[0];
}

// ---- the remarks ----

type Kind = FlowStep["kind"];
/** As what a square speaks of a work: a program, the user, the one who makes it, one who judges it. Of a remark on the whole series a thing's own participants are authors. */
function kindOf(p: Part, square: string, work: string, ofRun = false): Kind {
  const q = squareOf(p.s, square);
  return q?.who === CODE && !q.code?.join ? "program" : q && !q.who ? "user" : makes(p.s, square, work) || (ofRun && !!p.call) ? "author" : "judge";
}
/** Is a number worse than another one? Without a way it is only known to be another: somebody has to look. */
const worse = (now?: number, was?: number, way?: FlowRemark["worse"]) => now !== undefined && was !== undefined && now !== was && (way === "more" ? now > was : way === "less" ? now < was : true);
const closed = (f: FlowFate) => f !== "open";
/** The last word on a remark that counts. */
const last = (x: FlowPoint) => x.steps.filter((y) => !y.late).at(-1)!;

/** A parcel that is not in the run yet: what would the remarks be with it. */
export interface Coming { p: Part; g: FlowGiven }
/** All remarks of a run with what became of each, in the order they were made. hide: parcels that are not to be known of. */
export function pointsOf(s: FlowScheme, r: FlowRun, hide?: (p: Part, g: FlowGiven) => boolean, coming?: Coming): FlowPoint[] {
  const out = new Map<number, FlowPoint>();
  const all = partsOf(s, r).flatMap((p) => p.r.givens.filter((g) => (g.points || g.checked) && !hide?.(p, g)).map((g) => ({ at: g.at, run: () => told(s, r, out, p, g) })));
  const notes = (r.notes ?? []).filter((n) => n.on && isUsers(n)).map((n) => ({ at: n.at, run: () => {
    const x = out.get(n.on!.id);
    if (x) put(x, { state: n.on!.state, kind: "user", who: "", from: "", at: n.at, version: Math.max(x.version, versionsOf(s, r, x.thing, x.work).filter((v) => v.g.at <= n.at).length), ...(n.text.trim() ? { why: n.text } : {}), ...(n.word ? { word: n.word } : {}) });
  } }));
  for (const e of [...all, ...notes].sort((a, b) => a.at - b.at)) e.run();
  if (coming) told(s, r, out, coming.p, coming.g);
  return [...out.values()].sort((a, b) => a.id - b.id);
}
/** What a parcel says of the work. */
function told(s: FlowScheme, r: FlowRun, out: Map<number, FlowPoint>, p: Part, g: FlowGiven) {
  const on = (g.of !== undefined && givenOf(p.r, g.of)) || g, version = versionOf(s, r, p, on) || versionsOf(s, r, thingOf(p), on.parcel).length + 1, thing = thingOf(p), q = squareOf(p.s, g.from), who = q ? doneBy(q) : "";
  for (const m of g.points ?? []) {
    const x = out.get(m.id!), kind = kindOf(p, g.from, x?.work ?? on.parcel, !!x && !x.thing), step = { kind, who, from: g.from, at: g.at, version: x && x.thing !== thing ? x.version : version, ...(m.why ? { why: m.why } : {}), ...(m.word ? { word: m.word } : {}) };
    if (g.by && kind === "user" && !g.quote) continue; // (in the user's place an AI decides nothing of a remark)
    if (!x) {
      const { id, what, state: _, why: _w, word: _n, ...rest } = m, at = { ...step, state: "open" as const, ...(m.value !== undefined ? { value: m.value } : {}) };
      out.set(id!, { ...rest, id: id!, what: what ?? "", thing, work: on.parcel, by: who, state: "open", version, steps: [at] });
    } else if (kind === "program") again(x, m, step);
    else if (kind === "author") { if (m.state === "disputed") put(x, { ...step, state: "disputed" }); else if (m.state === "fixed") x.claim = m.why || "-"; }
    else if (m.state) put(x, { ...step, state: m.state });
  }
  // what a check that was really done does not name any more is mended; one that was not done says nothing
  if (g.checked) for (const x of out.values()) if (x.check !== undefined && x.thing === thing && x.work === on.parcel && x.state !== "fixed" && version >= x.version && !g.points?.some((m) => m.id === x.id)
    && g.checked.some((y) => y.check === x.check && (!y.item || same(y.item, x.item)))) put(x, { state: "fixed", kind: "program", who, from: g.from, at: g.at, version });
}
/** A program finds what it found before. What was settled, or is disputed, stays so for as long as it did not get worse. */
function again(x: FlowPoint, m: FlowRemark, step: Omit<FlowStep, "state">) {
  if (step.version < x.version) return;
  const was = last(x), got = worse(m.value, was.value ?? x.value, m.worse ?? x.worse), { id: _, state: _s, why: _w, word: _n, ...now } = m;
  Object.assign(x, now, { version: step.version, claim: undefined });
  if (x.state === "fixed" || (closed(x.state) && got)) put(x, { ...step, state: "open" });
}
/** Something is said of a remark: the last word counts, but a late one, and one against another who looked at the same version and left it open. What the user let be only the user takes up again. */
function put(x: FlowPoint, step: FlowStep) {
  const was = last(x), held = step.kind === "judge" && step.state !== "open" && x.steps.some((y) => y.kind === "judge" && y.state === "open" && y.version === step.version && y.from !== step.from);
  const late = step.version < was.version || held || (step.kind === "judge" && step.state === "open" && was.kind === "user" && was.state === "allowed");
  x.steps.push({ ...step, ...(x.value !== undefined ? { value: x.value } : {}), ...(late ? { late: true as const } : {}) });
  if (late) return;
  x.state = step.state;
  x.version = Math.max(x.version, step.version);
  x.claim = undefined;
}

/** What others say of the very version a judge looks at, while it has not spoken itself: they stand beside it, neither above nor below. */
export function hiddenFrom(p: Part, c: FlowCall): (x: Part, g: FlowGiven) => boolean {
  const up = new Set(above(p.s, c.square)), had = new Set(before(p.r, c).map((g) => g.no));
  return (x, g) => c.state !== "done" && x.r === p.r && g.of !== undefined && g.from !== c.square && !had.has(g.no) && !up.has(g.from) && !above(p.s, g.from).includes(c.square)
    && !!squareOf(p.s, g.from)?.who && squareOf(p.s, g.from)!.who !== CODE && workAt(p.r, c, givenOf(p.r, g.of)?.parcel ?? "")?.no === g.of;
}
/** The remarks a call has to do with: on its works, and those on the whole series that name its thing. */
export function pointsFor(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall): FlowPoint[] {
  const thing = thingOf(p), works = worksFor(p, c);
  return pointsOf(s, r, hiddenFrom(p, c)).filter((x) => (x.thing === thing && works.includes(x.work)) || (!!thing && !x.thing && !!x.item && same(x.item, p.sub!.key)));
}

/** Why remarks cannot be taken; undefined: they can. Nobody has to speak of every one: what is not named stays as it was. */
export function wrongPoints(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, list: FlowRemark[], quoted = true): string | undefined {
  const seen = pointsFor(s, r, p, c), words = wordsFor(s, r, p), named = (l: FlowPoint[]) => l.map((x) => x.id).join(", ") || "none";
  for (const m of list) {
    if (m.id === undefined) {
      const of = judged(p, c);
      if (!of || kindOf(p, c.square, of.parcel) === "author") return "A new remark comes from one who looks at the work of another. Say what you think in the text.";
      if (!m.what?.trim()) return "A remark says what is wrong: points: [{ what, where }].";
      continue;
    }
    const x = seen.find((y) => y.id === m.id);
    if (!x) return `There is no remark ${m.id} here. Open: ${named(seen.filter((y) => y.state === "open" || y.state === "disputed"))}.`;
    const kind = kindOf(p, c.square, x.work, !x.thing), can = kind === "author" ? ["fixed", "disputed"] : kind === "user" ? ["allowed", "open"] : ["fixed", "nofault", "allowed", "open"];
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

/** A gift with what the case keeps of it: the version it speaks of, the numbers of its remarks - a finding of a program that was there before has its number already - and up to which of the
 *  user's words it was made. */
export function entered(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, g: Gift, basis?: number): Gift {
  const of = judged(p, c), speaks = !parcelOf(p.s, g.parcel)?.content.pick && !worksOf(p.s).includes(g.parcel) && !!of, thing = thingOf(p), keys = new Set<string>();
  if (!g.points?.length && !g.checked) return { ...g, ...(speaks ? { of: of!.no } : {}), ...(basis !== undefined ? { basis } : {}) };
  const all = pointsOf(s, r), old = all.filter((x) => x.key && x.thing === thing && x.work === of?.parcel), given = partsOf(s, r).flatMap((x) => x.r.givens.flatMap((y) => y.points ?? []));
  let id = Math.max(0, ...given.map((x) => x.id ?? 0));
  const program = !!of && kindOf(p, c.square, of.parcel) === "program";
  const points = (g.points ?? []).map((m) => {
    if (m.id !== undefined || !program) return { ...m, id: m.id ?? ++id };
    let key = m.key ?? [m.what, m.where].filter(Boolean).join(" | ");
    for (let n = 2; keys.has(`${m.check}|${m.item}|${key}`); n++) key = `${m.key ?? m.what} (${n})`;
    keys.add(`${m.check}|${m.item}|${key}`);
    return { ...m, check: m.check ?? "", key, id: old.find((x) => x.check === (m.check ?? "") && x.key === key && same(x.item, m.item))?.id ?? ++id };
  });
  return { ...g, points, ...(speaks ? { of: of!.no } : {}), ...(basis !== undefined ? { basis } : {}) };
}

/** Where a gate sends the work: back while a fact that its author does not dispute and the user did not allow is open. What is disputed goes on to those who judge, with it all that was said.
 *  g: a gift that entered() made. */
export function gateWay(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, g: Gift): { parcel: string; open: FlowPoint[] } {
  const gate = squareOf(p.s, c.square)!.gate!, of = givenOf(p.r, g.of ?? 0);
  const coming: FlowGiven = { no: 0, parcel: g.parcel, from: c.square, call: c.id, text: g.text ?? "", files: [], round: 0, at: Date.now(), of: g.of, points: g.points, checked: g.checked };
  const open = pointsOf(s, r, undefined, { p, g: coming }).filter((x) => x.hard && x.state === "open" && x.thing === thingOf(p) && x.work === of?.parcel);
  return { parcel: open.length ? gate.back : gate.on, open };
}
