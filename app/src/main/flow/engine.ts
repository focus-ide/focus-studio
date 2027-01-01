// The course of a workflow's run: where each parcel goes and who is called next. Plain rules over plain data: it starts no
// programs and knows nothing of terminals and the window (run.ts does that part), so a run can be played without any AI.
import type { FlowArrow, FlowCall, FlowCame, FlowFile, FlowGiven, FlowParcel, FlowRole, FlowRun, FlowScheme, FlowSquare } from "../../flowTypes";
import { above, circleOf, CODE, EACH, EXPERT, seatOf, stagesAround } from "./graph";

/** What a participant gives. picked: which files of the parcel it chose from, from 1; what else a parcel keeps for the case of the run is put to it there (case.ts). */
export interface Gift extends Partial<Pick<FlowGiven, "of" | "term" | "by" | "quote" | "basis" | "points" | "checked" | "missed" | "ord" | "unadvised" | "absent">> { parcel: string; text?: string; files?: FlowFile[]; picked?: number[]; along?: FlowFile[] }

export const squareOf = (s: FlowScheme, id: string): FlowSquare | undefined => s.squares.find((q) => q.id === id) ?? s.watchers?.find((q) => q.id === id);
/** The AIs a square needs, the one who gives first; none: the user's, one of code, a "for each", that of an expert. */
export const castOf = (q: FlowSquare): string[] => q.team ?? (q.who && ![CODE, EACH, EXPERT].includes(q.who) ? [q.who] : []);
export const parcelOf = (s: FlowScheme, name: string): FlowParcel | undefined => s.parcels.find((p) => p.name === name);
export const givenOf = (r: FlowRun, no: number): FlowGiven | undefined => r.givens.find((g) => g.no === no) ?? r.above?.find((g) => g.no === no) ?? r.gone?.givens.find((g) => g.no === no);
export const lastOf = (r: FlowRun, parcel: string): FlowGiven | undefined => r.givens.filter((g) => g.parcel === parcel).at(-1) ?? r.above?.find((g) => g.parcel === parcel);
export const callOf = (r: FlowRun, id: number): FlowCall | undefined => r.calls.find((c) => c.id === id);
/** The parcels a square may give, each once, with the arrow that names its button. */
export function waysOut(s: FlowScheme, square: string): { parcel: FlowParcel; button?: string }[] {
  const out = new Map<string, { parcel: FlowParcel; button?: string }>();
  for (const a of s.arrows) if (a.from === square) {
    const has = out.get(a.parcel);
    if (!has) out.set(a.parcel, { parcel: parcelOf(s, a.parcel)!, ...(a.button ? { button: a.button } : {}) }); else has.button ??= a.button;
  }
  const gives = s.watchers?.find((w) => w.id === square)?.gives;
  if (gives) out.set(gives, { parcel: parcelOf(s, gives)! });
  return [...out.values()];
}

/** The work enters the block: the run begins with its input. */
export function begin(s: FlowScheme, no: number, input: { text: string; files: FlowFile[]; along?: FlowFile[] }, now = Date.now(), inner: Pick<FlowRun, "first" | "step" | "above"> = {}): FlowRun {
  const r: FlowRun = { no, state: "running", at: now, ...inner, givens: [], calls: [], counts: {}, boxes: {} };
  const roles = parcelOf(s, s.input)?.content.roles, sorted = roles && rolesOf(roles, input.files);
  hand(s, r, { parcel: s.input, from: "start", text: input.text, files: Array.isArray(sorted) ? sorted : input.files, ...(input.along?.length ? { along: input.along } : {}) }, now);
  settle(s, r, now);
  return r;
}

/** Which one of its name from this square the next parcel is. */
export const roundOf = (r: FlowRun, parcel: string, from: string) => r.givens.filter((x) => x.parcel === parcel && x.from === from).length + 1;
/** The numbers of a run's calls go on from it, so that an answer to a call of another run finds none here: run 3 has 301, 302... */
const firstCall = (r: FlowRun) => r.first ?? r.no * 100 + 1;
/** ... up to the first one of the next run, which may be at work beside it: then far above. */
export function nextCall(r: FlowRun): number {
  const all = [...r.calls, ...(r.gone?.calls ?? [])], last = all.length ? Math.max(...all.map((c) => c.id)) : undefined, next = last === undefined ? firstCall(r) : last + (r.step ?? 1);
  return r.first === undefined && next === (r.no + 1) * 100 + 1 ? r.no * 100_000 + 101 : next;
}

/** Something newer went the way to the one who made this (the user's words and the task are nobody's work), and it was not made anew: a build that failed since, say. It is not what the last work came to. */
export function overtaken(s: FlowScheme, r: FlowRun, g: FlowGiven): boolean {
  if (!squareOf(s, g.from)?.who || r.givens.some((x) => x.parcel === g.parcel && x.no > g.no)) return false;
  const up = above(s, g.from), leads = (x: FlowGiven) => s.arrows.some((a) => a.from === x.from && a.parcel === x.parcel && !a.back && (a.to === g.from || up.includes(a.to)));
  return r.givens.some((x) => x.no > g.no && up.includes(x.from) && leads(x));
}
/** The last givings of every name that were overtaken. */
const staleIn = (s: FlowScheme, r: FlowRun, l: FlowGiven[]) => { const all = [...new Map(l.map((g) => [g.parcel, g])).values()].filter((g) => overtaken(s, r, g)).map((g) => g.no); return all.length ? { stale: all } : {}; };

/** The number of the last parcel there was, of what is forgotten too: no number comes twice. */
export const lastNo = (r: FlowRun) => Math.max(0, ...r.givens.map((g) => g.no), ...(r.gone?.givens ?? []).map((g) => g.no));
/** A parcel goes by every arrow of its name, and calls those who look on. */
function hand(s: FlowScheme, r: FlowRun, g: Omit<FlowGiven, "no" | "round" | "at">, now: number): FlowGiven {
  const given: FlowGiven = { ...g, no: lastNo(r) + 1, round: roundOf(r, g.parcel, g.from), at: now };
  r.givens.push(given);
  for (const a of s.arrows) if (a.from === g.from && a.parcel === g.parcel) {
    let to = [a.to], over: number | undefined;
    if (a.rounds !== undefined) {
      const n = r.counts[a.id] = (r.counts[a.id] ?? 0) + 1;
      if (n >= a.rounds) { to = [a.then!, ...(a.thenAlso ?? [])]; over = n; }
    }
    for (const x of to) if (x === "end") { r.state = "done"; r.endAt = now; } else (r.boxes[x] ??= []).push({ given: given.no, arrow: a.id, ...(over ? { over } : {}) });
  }
  if (r.state === "done") Object.assign(r, staleIn(s, r, r.givens)); else for (const w of s.watchers ?? []) if (w.watches === given.parcel) watch(s, r, w, given, now);
  return given;
}

const arrowOf = (s: FlowScheme, id: string): FlowArrow | undefined => s.arrows.find((a) => a.id === id);
/** What came wakes its square: it is not just brought along. */
export const arrives = (s: FlowScheme, c: FlowCame) => c.over !== undefined || !arrowOf(s, c.arrow)?.context;

/** What lies before a square that is called now. */
function laid(s: FlowScheme, r: FlowRun, q: FlowSquare): Pick<FlowCall, "shows" | "old" | "stale"> {
  const shows = [...new Set([...(q.showsAll ?? []).flatMap((p) => r.givens.filter((g) => g.parcel === p)), ...q.shows.flatMap((p) => lastOf(r, p) ?? [])])];
  const old = shows.filter((g) => !q.showsAll?.includes(g.parcel) && g.from !== "start" && above(s, g.from).some((u) => r.givens.some((x) => x.from === u && x.no > g.no)));
  return { shows: shows.map((g) => g.no), ...(old.length ? { old: old.map((g) => g.no) } : {}), ...staleIn(s, r, r.givens) };
}
export const callFor = (s: FlowScheme, r: FlowRun, q: FlowSquare, came: FlowCame[], now: number): FlowCall => ({ id: nextCall(r), square: q.id, n: [...(r.gone?.calls ?? []), ...r.calls].filter((c) => c.square === q.id).length + 1, came, ...laid(s, r, q), state: "waiting", at: now });
/** One who looks on is called with a new version of what it watches. One that waits for its turn still gets the newest: nobody looks at what is not there any more. One that came to grief over the last one leaves it be:
 *  nobody comes to help it, and it would look at nothing more. (At a limit it goes on by itself.) */
function watch(s: FlowScheme, r: FlowRun, w: FlowSquare, g: FlowGiven, now: number) {
  const came = [{ given: g.no, arrow: "" }], was = r.calls.find((c) => c.square === w.id && c.state === "waiting"), stuck = r.calls.find((c) => c.square === w.id && c.state === "open" && c.trouble && c.trouble.k !== "limit");
  if (stuck) Object.assign(stuck, { state: "done", off: true, doneAt: now, trouble: undefined, place: undefined });
  if (was) { delete was.old; delete was.stale; delete was.trouble; Object.assign(was, laid(s, r, w), { came, at: now }); } else r.calls.push(callFor(s, r, w, came, now));
}

/** Calls every square whose time has come: something that wakes it lies before it, and above it nobody works or is about to, so all
 *  that could come in this round has come. */
export function settle(s: FlowScheme, r: FlowRun, now: number) {
  if (r.state !== "running") return;
  const busy = (id: string) => r.calls.some((c) => c.square === id && c.state !== "done"), due = (id: string) => (r.boxes[id] ?? []).some((c) => arrives(s, c));
  const ready = s.squares.filter((q) => due(q.id) && !busy(q.id) && !above(s, q.id).some((u) => busy(u) || due(u)));
  for (const q of ready) {
    const came = r.boxes[q.id];
    delete r.boxes[q.id];
    // a circle entered anew counts from zero: what wakes one of its squares comes from outside of it, or returns to its beginning
    // by another arrow than its valve. What another judge of the same work returns is no new entrance: of two circles, neither of which lies in the other, each goes on counting
    const by = came.filter((c) => arrives(s, c)).map((c) => ({ over: c.over !== undefined, a: arrowOf(s, c.arrow)! }));
    for (const v of s.arrows) if (v.rounds !== undefined && r.counts[v.id]) {
      const circle = circleOf(s, v);
      const beside = (x: { over: boolean; a: FlowArrow }) => { const own = x.a.rounds !== undefined && !x.over ? circleOf(s, x.a) : undefined; return !!own && [...circle].some((id) => !own.has(id)); };
      if (circle.has(q.id) && by.some((x) => (!circle.has(x.a.from) && !beside(x)) || (v.to === q.id && (x.over || x.a.rounds === undefined)))) delete r.counts[v.id];
    }
    r.calls.push(callFor(s, r, q, came, now));
  }
}

/** Nothing goes on in a stage, and nothing is on its way down to it: its AIs have done what they were there for, unless the work is returned. */
export function restsAt(s: FlowScheme, r: FlowRun, stage: string): boolean {
  const goes = (id: string) => r.calls.some((c) => c.square === id && c.state !== "done") || (r.boxes[id] ?? []).some((c) => arrives(s, c));
  return !s.squares.some((q) => stagesAround(s, q.stage).includes(stage) && [q.id, ...above(s, q.id)].some(goes));
}

/** The calls to make now: an AI does one at a time, in the order they came; the user's all stand open. */
export function toAsk(s: FlowScheme, r: FlowRun): FlowCall[] {
  if (r.state !== "running") return [];
  const need = (c: FlowCall) => { const q = squareOf(s, c.square)!; return q.expert ? [q.id] : (q.team ?? [q.who]).map((n) => seatOf(s, q, n)); };
  const taken = new Set(r.calls.filter((c) => c.state === "open").flatMap(need)), out: FlowCall[] = [];
  for (const c of r.calls) if (c.state === "waiting") {
    const all = need(c);
    if (all[0] && all.some((who) => taken.has(who))) continue;
    for (const who of all) taken.add(who);
    out.push(c);
  }
  return out;
}

const many = ([lo, hi]: [number, number]) => (lo === hi ? `exactly ${lo}` : lo === 0 ? `up to ${hi}` : `${lo} to ${hi}`);
const byName = (parcel: string) => `[${parcel}]`;
/** What a parcel is to hold, in words. called: how the parcels it speaks of are called to the reader. */
export function holds(p: FlowParcel, called = byName): string {
  const c = p.content, kind = `${c.kind && c.kind !== "any" ? ` (${c.kind})` : ""}${c.series ? ", a series: each is one thing, named by its file without the extension" : ""}`;
  if (c.folder) return [...(c.text ? ["a text"] : []), "one folder, read where it lies"].join(" and ");
  if (c.roles) return [...(c.text ? ["a text"] : []), `files: ${c.roles.map((x) => `${x.role} - ${many(x.count)}${x.name ? ` named ${x.name}` : x.ext ? ` ${x.ext}` : x.kind && x.kind !== "any" ? ` (${x.kind})` : ""}`).join("; ")}`].join(" and ");
  const parts = [...(c.text ? ["a text"] : []), ...(c.review ? [`points: remarks on ${called(c.review)}`] : []), ...(c.files ? [`${many(c.files)} file(s)${kind}`] : []), ...(c.pick ? [`pick: ${many(c.pick)} of the files of ${called(c.of ?? "")} by their numbers${c.revise ? ", those to be made again" : ""}`] : [])];
  return parts.join(" and ") || "nothing, its name says it all";
}

const fits = (x: FlowRole, f: FlowFile) => (!x.name || f.name.toLowerCase() === x.name.toLowerCase()) && (!x.ext || f.name.toLowerCase().endsWith(x.ext.toLowerCase())) && (!x.kind || x.kind === "any" || f.kind === x.kind);
/** Which file has which role; a string: what does not fit. */
export function rolesOf(roles: FlowRole[], files: FlowFile[]): FlowFile[] | string {
  const out: FlowFile[] = [], left = new Map(roles.map((x) => [x.role, x.count[1]]));
  // the ones that are described most closely choose first
  const close = [...roles].sort((a, b) => Number(!!b.name) * 2 + Number(!!b.ext) - Number(!!a.name) * 2 - Number(!!a.ext));
  for (const f of files) {
    const x = close.find((y) => fits(y, f) && left.get(y.role)! > 0);
    if (!x) return `${f.name} is none of: ${roles.map((y) => y.role).join(", ")}${roles.some((y) => fits(y, f)) ? " (there are enough of its sort already)" : ""}.`;
    left.set(x.role, left.get(x.role)! - 1);
    out.push({ ...f, role: x.role });
  }
  const less = roles.find((x) => out.filter((f) => f.role === x.role).length < x.count[0]);
  return less ? `${less.role} is missing.` : out;
}
/** What of a parcel's text and files is not as it should be; undefined: nothing. */
export function wrongIn(p: FlowParcel, g: Pick<Gift, "text" | "files" | "along" | "points">, called = byName): string | undefined {
  const c = p.content, files = g.files ?? [], should = `[${p.name}] holds ${holds(p, called)}`;
  if (c.text && !g.text?.trim() && !g.along?.length && !(c.review && g.points?.length)) return `${should}: ${c.review ? "it says nothing" : "the text is empty"}.`;
  if (c.folder) return files.length === 1 && files[0].kind === "any" && !files[0].size ? undefined : `${should}; give the path of one folder.`;
  if (c.roles) { const x = rolesOf(c.roles, files); return typeof x === "string" ? `${should}; ${x}` : undefined; }
  if (!c.files) return files.length ? `${should}: it carries no files.` : undefined;
  if (files.length < c.files[0] || files.length > c.files[1]) return `${should}; got ${files.length} file(s).`;
  const other = c.kind && c.kind !== "any" ? files.filter((f) => f.kind !== c.kind) : [];
  return other.length ? `${should}; these are not: ${other.map((f) => f.name).join(", ")}.` : undefined;
}
/** A thing of a series by its file. */
export const keyOf = (f: Pick<FlowFile, "name">) => f.name.replace(/\.[^.]*$/, "").toLowerCase();
/** What of a series is to be made again: it came back to this very call with some of its things marked. (One that went another way, past a full valve, asks
 *  nothing of who is called later.) */
export function asked(s: FlowScheme, r: FlowRun, p: FlowParcel, call?: FlowCall): { was: FlowGiven; keys: string[] } | undefined {
  if (!p.content.series) return undefined;
  const was = lastOf(r, p.name), back = call?.came.flatMap((x) => givenOf(r, x.given) ?? []).filter((g) => { const c = parcelOf(s, g.parcel)?.content; return c?.revise && c.of === p.name; }).at(-1);
  return was && back && back.no > was.no ? { was, keys: back.files.map(keyOf) } : undefined;
}
/** The things of a series: each once, and of a returned one those that were marked; others of it too, when what the user said holds for them as well. */
function wrongSeries(s: FlowScheme, r: FlowRun, p: FlowParcel, files: FlowFile[], call: FlowCall): string | undefined {
  const keys = files.map(keyOf), twice = keys.find((k, i) => keys.indexOf(k) !== i), a = asked(s, r, p, call), names = (l: string[]) => l.map((k) => (a ? thingAs(s, call, a.was, k) : k)).join(", ");
  if (twice) return `[${p.name}] is a series, a file for each thing: "${twice}" is there twice.`;
  if (!a) return undefined;
  const all = a.was.files.map(keyOf), alien = keys.filter((k) => !all.includes(k)), less = a.keys.filter((k) => !keys.includes(k));
  if (!alien.length && !less.length) return undefined;
  return `Of [${p.name}] these were returned: ${names(a.keys)}; each as a file of that name. ${alien.length ? `There is no such thing in it: ${alien.join(", ")}. ` : ""}${less.length ? `Missing: ${names(less)}.` : ""}`.trim();
}
/** Why a gift cannot be taken; undefined: it can. */
export function refusal(s: FlowScheme, r: FlowRun, call: FlowCall | undefined, g: Gift): string | undefined {
  if (r.state !== "running") return "The run is over: nothing more is taken.";
  if (!call) return `There is no such call. Open: ${r.calls.filter((c) => c.state === "open").map((c) => c.id).join(", ") || "none"}.`;
  if (call.off) return `Call ${call.id} was called off: the user went back to an earlier part of the work. Nothing of it is taken. End your turn; if you are needed again, a new call comes by itself.`;
  if (call.state === "done") return `Call ${call.id} is closed: [${givenOf(r, call.gave ?? 0)?.parcel ?? "?"}] was taken already. End your turn.`;
  if (call.state !== "open") return `Call ${call.id} has not been made yet: wait for it.`;
  const outs = waysOut(s, call.square), p = outs.find((o) => o.parcel.name === g.parcel)?.parcel;
  if (!p) return `This square does not give [${g.parcel}]. It gives one of: ${outs.map((o) => `[${o.parcel.name}] - ${holds(o.parcel, calledIn(s, r, call))}`).join("; ")}.`;
  const again = asked(s, r, p, call), called = calledIn(s, r, call);
  const c = p.content, picked = g.picked ?? [], should = `[${p.name}] holds ${holds(p, called)}`;
  const wrong = wrongIn(again ? { ...p, content: { ...c, files: [0, 1000] } } : p, g, called) ?? (c.series ? wrongSeries(s, r, p, g.files ?? [], call) : undefined);
  if (wrong) return wrong;
  if (c.pick) {
    const from = pickFrom(s, r, call, p)?.files ?? [], twice = new Set(picked).size !== picked.length;
    if (picked.length < c.pick[0] || picked.length > c.pick[1] || twice) return `${should}; got ${picked.length ? picked.join(", ") : "none"}.`;
    const no = picked.filter((n) => !(n >= 1 && n <= from.length));
    if (no.length) return `${should}; there is no number ${no.join(", ")} among its ${from.length}.`;
  } else if (picked.length) return `${should}: nothing is picked for it.`;
  return undefined;
}
/** The very parcel a call picks from: the newest of those that lie before the participant at the call. */
export function pickFrom(s: FlowScheme, r: FlowRun, call: FlowCall, p: FlowParcel): FlowGiven | undefined {
  const seen = before(r, call).filter((g) => g.parcel === p.content.of);
  return p.content.of ? seen.reduce<FlowGiven | undefined>((a, b) => (!a || b.no > a.no ? b : a), undefined) ?? (seesOnly(s, call) ? undefined : lastOf(r, p.content.of)) : undefined;
}

// ---- a square that sees only what it was handed ----

/** sees: "only" - of the run it knows what came, what is in its shows, and what the user said to it. */
export const seesOnly = (s: FlowScheme, call: FlowCall): boolean => squareOf(s, call.square)?.sees === "only";
/** What such a call is handed, in its order. own: the last work of its own square, when it is called again; it finds that among the rest or not at all, but never without a word whose it is. */
export function handed(r: FlowRun, call: FlowCall): { stuff: FlowGiven[]; own?: FlowGiven } {
  const all = [...new Set([...call.came.map((c) => c.given), ...call.shows])].flatMap((n) => givenOf(r, n) ?? []), own = r.givens.filter((g) => g.from === call.square).at(-1);
  return { stuff: all.filter((g) => g.from !== call.square), ...(own ? { own } : {}) };
}
/** The answers behind what a square gave that brings the words of several checkers together: the last one of every checker. */
export const behindJoin = (s: FlowScheme, r: FlowRun, g: FlowGiven): FlowGiven[] | undefined => (squareOf(s, g.from)?.code?.join
  ? [...new Map((callOf(r, g.call ?? 0)?.came ?? []).filter((x) => arrives(s, x)).flatMap((x) => givenOf(r, x.given) ?? []).map((x) => [x.from, x])).values()] : undefined);

/** How it is told of a parcel: by a number of what it was handed. */
function calledIn(s: FlowScheme, r: FlowRun, call: FlowCall): (parcel: string) => string {
  if (!seesOnly(s, call)) return byName;
  const { stuff, own } = handed(r, call);
  return (parcel) => { const i = stuff.reduce((n, g, k) => (g.parcel === parcel && (n < 0 || g.no > stuff[n].no) ? k : n), -1); return i >= 0 ? `MATERIAL ${i + 1}` : own?.parcel === parcel ? "your work so far" : "the work"; };
}
/** A thing of a series that came back, by the name it was handed over with. */
export function thingAs(s: FlowScheme, call: FlowCall, was: FlowGiven, key: string): string {
  const f = seesOnly(s, call) ? was.files.find((x) => keyOf(x) === key) : undefined, as = f && call.apart?.files.find((x) => x.path === f.path)?.as;
  return as ? as.replace(/^.*\//, "").replace(/\.[^.]*$/, "") : key;
}

/** All that lies before the participant at a call: what it is shown and what came. */
export const before = (r: FlowRun, call: FlowCall): FlowGiven[] => [...new Set([...call.shows, ...call.came.map((c) => c.given)])].flatMap((n) => givenOf(r, n) ?? []);

/** A square of the user: what they write there goes along whatever they give. */
const usersOwn = (s: FlowScheme, id: string) => { const q = squareOf(s, id); return !!q && !q.who && !q.team; };
/** The parcel a gift that refusal() let through makes. */
export function made(s: FlowScheme, r: FlowRun, call: FlowCall, g: Gift): Omit<FlowGiven, "no" | "round" | "at"> {
  const p = parcelOf(s, g.parcel)!, from = pickFrom(s, r, call, p), again = asked(s, r, p, call), { of, term, by, quote, basis, points, checked, missed, ord, unadvised, absent } = g;
  const along = { ...((p.content.text || usersOwn(s, call.square)) && g.along?.length ? { along: g.along } : {}), ...(of !== undefined ? { of } : {}), ...(term ? { term } : {}), ...(by ? { by } : {}), ...(quote ? { quote } : {}), ...(basis !== undefined ? { basis } : {}), ...(points?.length ? { points } : {}), ...(checked ? { checked } : {}), ...(missed ? { missed } : {}), ...(ord !== undefined ? { ord } : {}), ...(unadvised ? { unadvised } : {}), ...(absent ? { absent } : {}) };
  if (again) { // the new ones take their places among those that stand
    const files = again.was.files.map((f) => (g.files ?? []).find((x) => keyOf(x) === keyOf(f)) ?? f);
    return { parcel: p.name, from: call.square, call: call.id, text: g.text?.trim() ?? "", files, fresh: files.flatMap((f, i) => (again.was.files.includes(f) ? [] : [i + 1])), ...along };
  }
  return { parcel: p.name, from: call.square, call: call.id, text: g.text?.trim() ?? "", files: p.content.pick ? (g.picked ?? []).map((n) => from!.files[n - 1]) : p.content.roles ? rolesOf(p.content.roles, g.files ?? []) as FlowFile[] : g.files ?? [], ...(p.content.pick && from ? { of: from.no } : {}), ...along };
}
/** The call is closed, its parcel goes on. */
export const give = (s: FlowScheme, r: FlowRun, call: FlowCall, g: Gift, now = Date.now()): FlowGiven => pass(s, r, call, made(s, r, call, g), now);
/** ... with a parcel that is made already. */
export function pass(s: FlowScheme, r: FlowRun, call: FlowCall, parcel: Omit<FlowGiven, "no" | "round" | "at">, now = Date.now()): FlowGiven {
  Object.assign(call, { state: "done", doneAt: now, trouble: undefined });
  const given = hand(s, r, parcel, now);
  call.gave = given.no;
  settle(s, r, now);
  return given;
}

export function stop(r: FlowRun, why: string, now = Date.now()) {
  if (r.state === "running" || r.state === "cut") Object.assign(r, { state: "stopped", why, endAt: now });
}
/** Focus or the tab closes: the run stands as it is. */
export function cut(r: FlowRun, now = Date.now()) { if (r.state === "running") Object.assign(r, { state: "cut", endAt: now }); }
export function goOn(r: FlowRun) { if (r.state === "cut") { r.state = "running"; r.endAt = r.why = undefined; } }
