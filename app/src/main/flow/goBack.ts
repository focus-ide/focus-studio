// Going back: from any place of a run the user returns to an earlier part of the work, and everything from there on is made once more. No arrow of the scheme tells of it. What was remarked there is not lost: whoever makes
// that part again hears first what was wrong the last time. Or all of it is forgotten, when the remarks themselves led astray. Plain rules over plain data, like engine.ts.
import type { FlowArrow, FlowCall, FlowCame, FlowGiven, FlowPassed, FlowPoint, FlowRun, FlowScheme, FlowSquare } from "../../flowTypes";
import { isUsers, pointsOf, type Word, wordsOf } from "./case";
import { beside } from "./files";
import { arrives, callFor, givenOf, lastNo, settle, squareOf } from "./engine";
import { CODE, EACH, makerOf, reach, stagesAround, stagesInOrder, watchedBy, withThen } from "./graph";

const forward = (s: FlowScheme) => withThen(s.arrows.filter((a) => !a.context)).filter((a) => !a.back);
/** The squares of a part of the work: of a stage those in it, else the one of this id. */
const within = (s: FlowScheme, to: string): string[] => (s.stages?.some((x) => x.name === to) ? s.squares.filter((q) => stagesAround(s, q.stage).includes(to)).map((q) => q.id) : s.squares.some((q) => q.id === to) ? [to] : []);
/** Whether what a square did still stands: nothing above it was called since. Else the work went back there, or took another way, and has not come to it again. */
function stands(r: FlowRun, up: FlowArrow[], id: string): boolean {
  const last = Math.max(0, ...r.calls.filter((c) => c.square === id && !c.off).map((c) => c.id)), over = reach(up, id);
  return !!last && !r.calls.some((c) => c.id > last && c.square !== id && over.has(c.square));
}
/** Where the work entered a part of it. */
function entries(s: FlowScheme, r: FlowRun, to: string): string[] {
  const ways = forward(s), up = ways.map((a) => ({ ...a, from: a.to, to: a.from })), here = within(s, to).filter((id) => stands(r, up, id));
  return here.filter((id) => !here.some((x) => x !== id && reach(ways, x).has(id)));
}
/** Who looks on at what these squares make. */
const watching = (s: FlowScheme, squares: Set<string>) => (s.watchers ?? []).filter((w) => s.squares.some((q) => squares.has(q.id) && (q.each?.all === w.watches || s.arrows.some((a) => a.from === q.id && a.parcel === w.watches)))).map((w) => w.id);

/** A call that is not over is called off, with all that goes on inside of it. */
function callOff(c: FlowCall, now: number): FlowCall[] {
  if (c.state === "done") return [];
  Object.assign(c, { state: "done", off: true, doneAt: now, trouble: undefined, place: undefined });
  return [c, ...(c.subs ?? []).flatMap((x) => { if (x.run?.state !== "running") return []; Object.assign(x.run, { state: "stopped", endAt: now }); return x.run.calls.flatMap((y) => callOff(y, now)); })];
}

/** The user goes back. off: the calls that were called off; squares: all that is made anew. A string: why it cannot be. */
export function goBack(s: FlowScheme, r: FlowRun, to: string, o: { must?: number[]; words?: number[]; word?: number; msg?: number; forget?: boolean } = {}, now = Date.now()): { off: FlowCall[]; squares: string[] } | string {
  if (r.state !== "running") return "The run is not going on.";
  const first = entries(s, r, to), ways = forward(s);
  if (!first.length) return within(s, to).length ? `The work has not come to "${to}" yet.` : `There is no part "${to}" in this scheme.`;
  const below = new Set([...first, ...first.flatMap((id) => [...reach(ways, id)])]);
  below.delete("end");
  const squares = [...below, ...watching(s, below)], all = new Set(squares), upto = lastNo(r), outside = (c: { given: number }) => !all.has(givenOf(r, c.given)?.from ?? "");
  /** What came to a call, not by a return. */
  const on = (c: FlowCall) => c.came.filter((x) => { const a = s.arrows.find((y) => y.id === x.arrow); return !a || !(x.over !== undefined ? a.backThen : a.back); });
  // with what the work came to the beginning of that part the last time
  const came = new Map(first.map((id) => { const calls = r.calls.filter((c) => c.square === id), its = calls.filter((c) => on(c).some((x) => arrives(s, x))).at(-1); return [id, its ? on(its) : calls.at(-1)!.came] as const; }));
  const open = r.calls.filter((c) => all.has(c.square) && c.state !== "done"), since = Math.min(...r.calls.filter((c) => first.includes(c.square)).map((c) => c.at));
  // what had come to them from elsewhere waits for them once more: nobody gives it again. Of what earlier calls had, the last by every arrow
  for (const id of below) {
    const has = [...(first.includes(id) ? [] : open.filter((c) => c.square === id).flatMap((c) => c.came)), ...(r.boxes[id] ?? [])].filter(outside), had = new Map<string, FlowCame[]>();
    if (!first.includes(id)) for (const c of r.calls) if (c.square === id && !open.includes(c)) { const its = on(c).filter(outside); for (const { arrow } of its) had.set(arrow, its.filter((x) => x.arrow === arrow)); }
    const left = [...[...had].flatMap(([arrow, its]) => (has.some((x) => x.arrow === arrow) ? [] : its)), ...has];
    if (left.length) r.boxes[id] = left; else delete r.boxes[id];
  }
  const off = open.flatMap((c) => callOff(c, now));
  for (const a of s.arrows) if (below.has(a.from)) delete r.counts[a.id];
  if (o.forget) {
    const gone = (r.gone ??= { givens: [], calls: [], notes: [] }), its = (g: FlowGiven) => all.has(g.from);
    gone.word = Math.max(gone.word ?? 0, ...wordsOf(s, r).map((w) => w.no));
    gone.givens.push(...r.givens.filter(its));
    gone.calls.push(...r.calls.filter((c) => all.has(c.square)));
    gone.notes.push(...(r.notes ?? []).filter((n) => n.at >= since && n.word !== o.word));
    r.givens = r.givens.filter((g) => !its(g));
    r.calls = r.calls.filter((c) => !all.has(c.square));
    if (r.notes) r.notes = r.notes.filter((n) => n.at < since || n.word === o.word);
    for (const id of squares) delete r.chats?.[id];
  }
  (r.backs ??= []).push({ at: now, to, squares, upto, ...(o.word ? { word: o.word } : {}), ...(o.msg ? { msg: o.msg } : {}), must: o.forget ? [] : o.must ?? [], words: o.forget ? [] : o.words ?? [], ...(o.forget ? { forget: true as const } : {}) });
  r.seeks = undefined;
  for (const id of first) {
    const left = r.boxes[id] ?? [];
    delete r.boxes[id];
    r.calls.push(callFor(s, r, squareOf(s, id)!, [...came.get(id)!, ...left.filter((x) => !came.get(id)!.some((y) => y.given === x.given))], now));
  }
  settle(s, r, now);
  return { off, squares };
}

// ---- what was said of each part ----

const watcherOf = (s: FlowScheme, x: FlowPoint): FlowSquare | undefined => s.watchers?.find((w) => w.id === x.from);
/** What those who look on found and nobody has settled. */
export const handsUp = (s: FlowScheme, r: FlowRun, all = pointsOf(s, r)): FlowPoint[] => all.filter((x) => !x.thing && (x.state === "open" || x.state === "disputed") && !!watcherOf(s, x));
/** All of it that is behind, in its order. */
export function passedIn(s: FlowScheme, r: FlowRun): FlowPassed[] {
  const points = handsUp(s, r), words = wordsOf(s, r).filter((w) => isUsers(w) && !w.thing), at = (x: FlowPoint) => { const w = watcherOf(s, x)!; return makerOf(s, watchedBy(s, w)); };
  const parts = s.stages ? stagesInOrder(s).map(({ name, no }) => ({ to: name, name, no, own: s.squares.filter((q) => q.stage === name) })) : s.squares.filter((q) => q.who && !q.code).map((q, i) => ({ to: q.id, name: q.what, no: String(i + 1), own: [q] }));
  return parts.flatMap((p) => {
    const ids = p.own.map((q) => q.id), calls = r.calls.filter((c) => ids.includes(c.square) && !c.off), first = entries(s, r, p.to)[0];
    if (!p.own.some((q) => q.who) || !first) return [];
    return [{ to: p.to, no: p.no, name: p.name, ...(calls.some((c) => c.state !== "done") ? { now: true as const } : {}),
      points: points.filter((x) => ids.includes(at(x)?.id ?? "")).map((x) => ({ id: x.id, what: x.what, ...(x.where ? { where: x.where } : {}), why: x.steps[0].why ?? "", by: x.by, from: x.from })),
      words: words.filter((w) => w.square && ids.includes(w.square) && (w.quote ?? w.text).trim()).map((w) => ({ no: w.no, text: (w.quote ?? w.text).trim() })) }];
  });
}

const pointWords = (x: FlowPoint, plain: boolean, of = "") => `  ${plain ? "-" : `${x.id}.`} ${of}${x.what}${x.where ? `. Where: ${x.where}` : ""}${x.steps[0].why ? `\n     ${x.steps[0].why.replace(/\n/g, "\n     ")}` : ""}`;
const wordWords = (w: Word) => `  #${w.no}: ${w.quote ? `"${w.quote}"${w.text && w.text !== w.quote ? ` - ${w.text}` : ""}` : w.text}${w.files?.length ? `\n  files with it:\n${beside(w.files)}` : ""}`;
/** What a call begins with when its square makes a part of the work once more, or those who look on have spoken of what it made. "": nothing of that. c: of one thing of a "for each" the call of the whole, one: its own; only: it sees only what it is handed. */
export function againWords(s: FlowScheme, r: FlowRun, c: FlowCall, { only = false, one = undefined as FlowCall | undefined } = {}): string {
  const q = squareOf(s, c.square)!, back = (r.backs ?? []).filter((b) => b.squares.includes(q.id) && !r.calls.some((x) => x !== c && x.square === q.id && x.id < c.id && x.at >= b.at && !x.off)).at(-1);
  if (q.watches || !q.who || (one && one.n > 1)) return "";
  // what a program put together of their work is theirs too, when it stands in the same part
  const makes = (x: FlowPoint) => s.arrows.some((a) => a.from === q.id && a.parcel === x.work), theirs = (x: FlowPoint) => { const by = makerOf(s, x.work); return !!q.stage && by?.stage === q.stage && (by.who === CODE || by.who === EACH); };
  const points = handsUp(s, r).filter((x) => makes(x) || theirs(x)), name = (x: FlowPoint) => (makes(x) && !one ? "" : `of [${x.work}]: `), must = new Set((r.backs ?? []).flatMap((b) => b.must));
  const has = points.filter((x) => must.has(x.id)), notes = points.filter((x) => !must.has(x.id)), words = wordsOf(s, r), to = back && stagesAround(s, q.stage).includes(back.to) ? true : back?.to === q.id;
  const now = back?.word && to ? words.filter((w) => w.no === back.word) : [], said = back ? words.filter((w) => back.words.includes(w.no) && (w.square === q.id || (!!q.stage && w.stage === q.stage))) : [];
  const made = back && !back.forget && r.givens.some((g) => g.from === q.id);
  const out = [
    ...(back ? [to ? `THE USER CAME BACK TO THIS PART OF THE WORK from a later one. It is made once more, and after it everything that follows.${back.forget ? " What was made and said from here on is forgotten, and that is meant so: begin with what lies before you now, do not look for the earlier tries." : ""}`
      : `An earlier part of the work was made anew because the user went back there, so this one is made once more too, by what came now.${made ? " Of your earlier work keep what still fits; what the new one changes, change." : ""}`] : []),
    ...(now.length ? [`What they say with it, it stands above all else:\n${now.map(wordWords).join("\n")}`] : []),
    ...(said.length || has.length ? ["THE LAST TIME THIS WAS WRONG HERE. It must be mended, see to it first of all:", ...said.map(wordWords), ...has.map((x) => pointWords(x, only || !!one, name(x))), ...(one && has.length ? ["This is said of the whole: what is about your part is yours to mend."] : has.length && !only ? ["With your parcel say what you did about each of these numbers: points: [{ id, state: \"fixed\" or \"disputed\", why }]."] : [])] : []),
    ...(notes.length ? [`For your information: this was noted by those who looked on. The user has not asked for it${back ? "" : ", nobody waits for it"}: mend what you see to be true while you are at that place, and let the rest be:`, ...notes.map((x) => pointWords(x, only || !!one, name(x)))] : []),
  ];
  return out.join("\n");
}
/** How a part of the work is called to the lead, for "go back". */
export const partNames = (s: FlowScheme, r: FlowRun): string => passedIn(s, r).map((p) => `${p.no}. "${p.to}"`).join(", ") || "none";
