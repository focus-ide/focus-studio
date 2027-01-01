// A scheme as a graph: which arrows lead back, what is above a square, circles that nothing would stop.
import type { FlowAi, FlowArrow, FlowFault, FlowScheme, FlowSquare } from "../../flowTypes";

/** Who stands in a square without an AI. */
export const CODE = "code";
/** ... and in one that does a scheme of its own for each thing. */
export const EACH = "each";
/** ... and in one that an expert does (../experts). */
export const EXPERT = "expert";
/** The term of a consultation that its asker may set, in minutes. */
export const MINUTES = { least: 2, most: 25 };
/** Who does a square, as it is told to the AIs and the user: without an AI it is Focus itself; "": the user. */
export const doneBy = (q: Pick<FlowSquare, "who" | "team" | "expert">) => q.team?.join(" + ") ?? (q.who === CODE ? "Focus" : q.expert ? `expert ${q.expert}` : q.who);

/** Every square there is, those inside of a "for each" and those who look on beside the way too. */
export const allSquares = (s: FlowScheme): FlowSquare[] => [...s.squares.flatMap((q) => [q, ...(q.each ? allSquares(q.each.scheme) : [])]), ...(s.watchers ?? [])];
/** The square that makes a parcel: of several the first one. */
export const makerOf = (s: FlowScheme, parcel: string): FlowSquare | undefined => s.squares.find((q) => s.arrows.some((a) => a.from === q.id && a.parcel === parcel) || q.each?.all === parcel);
/** The work a watcher speaks of. */
export const watchedBy = (s: FlowScheme, w: FlowSquare): string => s.parcels.find((p) => p.name === w.gives)?.content.review ?? w.watches ?? "";

// ---- where the AIs live (window/flow/flowHomes.ts tells the same) ----

/** The stages around a square that belongs to this one, itself first. */
export function stagesAround(s: FlowScheme, stage?: string): string[] {
  const out: string[] = [], of = (name?: string) => s.stages?.find((x) => x.name === name);
  for (let x = of(stage); x; x = of(x.in)) out.push(x.name);
  return out;
}
/** The stages with their numbers, "2.1": the first one of those that lie in the second; each before those that lie in it. */
export function stagesInOrder(s: FlowScheme, parent?: string, before = ""): { name: string; no: string }[] {
  return (s.stages ?? []).filter((x) => x.in === parent).flatMap(({ name }, i) => { const no = `${before}${i + 1}`; return [{ name, no }, ...stagesInOrder(s, name, `${no}.`)]; });
}
/** One of these AIs by its name; one of its copies has a number after it: "Ann 2". */
export const aiNamed = (ais: FlowAi[], name: string) => ais.find((a) => a.name === name) ?? ais.find((a) => (a.copies ?? 1) > 1 && name.startsWith(`${a.name} `));
/** Whom a name means in a square: the one of that name that lives nearest around it. inner: the scheme of the "for each" the square stands in. */
export function aiAt(s: FlowScheme, q: Pick<FlowSquare, "stage">, name: string, inner?: FlowScheme): FlowAi | undefined {
  for (const list of [inner?.ais ?? [], ...[...stagesAround(s, q.stage), undefined].map((home) => s.ais.filter((a) => a.home === home))]) { const ai = aiNamed(list, name); if (ai) return ai; }
  return undefined;
}
/** One thing of a "for each": the square, the scheme inside of it, the thing. */
export interface Thing { id: string; s: FlowScheme; key: string }
/** The seat of an AI: its name and the block it lives in. In one run every seat has one AI. */
export function seatOf(s: FlowScheme, q: Pick<FlowSquare, "stage">, name: string, thing?: Thing): string {
  const ai = aiAt(s, q, name, thing?.s);
  return thing && ai && thing.s.ais.includes(ai) ? `${name} @ ${thing.id} # ${thing.key}` : ai?.home ? `${name} @ ${ai.home}` : name;
}
/** The squares an AI works at, those inside of a "for each" too. */
export const placesOf = (s: FlowScheme, ai: FlowAi): FlowSquare[] => [...s.squares, ...(s.watchers ?? [])]
  .flatMap((q): [FlowSquare, FlowScheme?][] => [[q], ...(q.each?.scheme.squares ?? []).map((x): [FlowSquare, FlowScheme] => [x, q.each!.scheme])])
  .filter(([q, inner]) => (q.team ?? [q.who]).some((n) => n && aiAt(s, q, n, inner) === ai)).map(([q]) => q);
/** The AIs of a scheme by their seats; one that each thing of a "for each" has for itself by the square alone. */
export const seatsIn = (s: FlowScheme): [string, FlowAi][] => [...s.ais.map((a): [string, FlowAi] => [a.home ? `${a.name} @ ${a.home}` : a.name, a]), ...s.squares.flatMap((q) => (q.each?.scheme.ais ?? []).map((a): [string, FlowAi] => [`${a.name} @ ${q.id}`, a]))];
/** Whose seat it is, as a run names it: that of one of the copies of an AI, or of one thing of a "for each", too. */
export function aiOfSeat(s: FlowScheme, seat: string): FlowAi | undefined {
  const all = new Map(seatsIn(s)), one = seat.replace(/ # .*$/s, "");
  return all.get(seat) ?? all.get(one) ?? all.get(one.replace(/ \d+(?= @ |$)/, ""));
}
/** The experts a scheme names, at steps of their own and beside others. */
export const expertsIn = (s: FlowScheme): string[] => [...new Set(allSquares(s).flatMap((q) => [...(q.expert ? [q.expert] : []), ...(q.advice ?? []).map((x) => x.expert)]))];
/** The AIs of a scheme wherever they live. */
export const allAis = (s: FlowScheme): FlowAi[] => [...s.ais, ...s.squares.flatMap((q) => (q.each ? allAis(q.each.scheme) : []))];

type Arrows = Pick<FlowArrow, "id" | "from" | "to">[];

/** Everything that can be reached from a point by these arrows (the point itself only through a circle). */
export function reach(arrows: Arrows, from: string): Set<string> {
  const seen = new Set<string>(), go = [from];
  for (let at = go.pop(); at !== undefined; at = go.pop())
    for (const a of arrows) if (a.from === at && !seen.has(a.to)) { seen.add(a.to); go.push(a.to); }
  return seen;
}
/** The squares the work may still come to from these, themselves too: on, back, past full valves. */
export function ahead(s: FlowScheme, from: string[]): Set<string> { const ways = withThen(s.arrows.filter((a) => !a.context)); return new Set([...from, ...from.flatMap((id) => [...reach(ways, id)])]); }
const circle = (arrows: Arrows, points: string[]) => points.find((p) => reach(arrows, p).has(p));

/** The points through which every way from the start to a point goes (itself too). */
function dominators(arrows: Arrows, points: string[]): Map<string, Set<string>> {
  const all = ["start", ...points], dom = new Map(all.map((p) => [p, new Set(p === "start" ? ["start"] : all)]));
  for (let changed = true; changed;) {
    changed = false;
    for (const p of points) {
      const ins = arrows.filter((a) => a.to === p).map((a) => dom.get(a.from)!);
      const now = new Set(ins.length ? [...ins[0]].filter((x) => ins.every((s) => s.has(x))) : []);
      now.add(p);
      if (now.size !== dom.get(p)!.size) { dom.set(p, now); changed = true; }
    }
  }
  return dom;
}

/** Whether two squares, neither of which stands above the other, can really be at work at once: from the last square both must go through one parcel has to lead to them by two arrows. Where it gives either the one
 *  parcel or the other (a button, a judge's choice), only one of them is called. */
export function atOnce(s: FlowScheme): (a: string, b: string) => boolean {
  const all = withThen(s.arrows.filter((x) => !x.context)), dom = dominators(all, s.squares.map((q) => q.id));
  return (a, b) => {
    const both = [...(dom.get(a) ?? [])].filter((x) => dom.get(b)?.has(x)), last = both.sort((x, y) => (dom.get(y)?.size ?? 0) - (dom.get(x)?.size ?? 0))[0];
    if (!last || last === a || last === b) return true;
    const from = all.filter((x) => x.from === last), to = (x: FlowArrow, y: string) => x.to === y || reach(all.filter((z) => z.from !== last), x.to).has(y);
    return from.some((x) => to(x, a) && from.some((y) => y !== x && y.parcel === x.parcel && to(y, b)));
  };
}

/** The valve's way to `then` is an arrow too (thenOf: of which one). */
type Way = FlowArrow & { thenOf?: FlowArrow };
export const withThen = (arrows: FlowArrow[]): Way[] =>
  arrows.flatMap((a): Way[] => (a.then ? [a, { ...a, id: `${a.id}!`, to: a.then, back: a.backThen, thenOf: a }, ...(a.thenAlso ?? []).map((to): Way => ({ ...a, id: `${a.id}!${to}`, to, back: undefined, thenOf: a }))] : [a]));

/** The arrows that wake a square, past a full valve too: who answers there stands at their beginnings. */
export const wakersOf = (s: FlowScheme, square: string): FlowArrow[] => withThen(s.arrows.filter((a) => !a.context)).filter((a) => a.to === square);

/** What those speak of whose answers a square brings together: the series they mark, else what wakes every one of them, or at least lies before all of
 *  them. The newest of these is the work that was checked. */
export function checkedBy(s: FlowScheme, q: FlowSquare): string[] {
  const j = q.code!.join!, of = j.reject ? undefined : s.parcels.find((p) => p.name === j.some)?.content.of;
  if (of) return [of];
  const by = [...new Set(wakersOf(s, q.id).map((a) => a.from))], woke = by.map((id) => wakersOf(s, id).map((a) => a.parcel)), common = (l: string[][]) => [...new Set(l[0])].filter((p) => l.every((x) => x.includes(p)));
  const all = common(woke);
  return all.length ? all : common(by.map((id, i) => { const k = s.squares.find((x) => x.id === id); return [...woke[i], ...s.arrows.flatMap((a) => (a.to === id ? [a.parcel] : [])), ...(k?.shows ?? []), ...(k?.showsAll ?? [])]; })).filter((p) => p !== s.input);
}

/** Marks the arrows that lead back and finds what is wrong with the circles. An arrow leads back when every way to its beginning
 *  goes through its end: this does not depend on the order in which the scheme is written. */
export function markBack(s: FlowScheme): FlowFault[] {
  const faults: FlowFault[] = [], points = s.squares.map((q) => q.id), wakes = withThen(s.arrows.filter((a) => !a.context));
  const name = (id: string) => { const q = s.squares.find((x) => x.id === id); return q ? `"${q.what}"` : `the ${id}`; };
  const dom = dominators(wakes, points);
  for (const a of s.arrows) for (const x of a.thenAlso ?? []) if (x !== "end" && dom.get(a.from)?.has(x)) faults.push({ ...a.at, text: `then of ${name(a.from)} -> ${name(a.to)} names ${name(x)}, which stands above it. Of a list all lead on, none back.` });
  if (faults.length) return faults;
  for (const a of s.arrows) if (a.then && a.then !== "end" && dom.get(a.from)?.has(a.then)) a.backThen = true;
  for (const a of s.arrows) if (!a.context && a.to !== "end" && dom.get(a.from)?.has(a.to)) a.back = true; else if (!a.context && a.back) {
    if (!reach(wakes, a.to).has(a.from)) {
      faults.push({ ...a.at, text: `back is said of the arrow ${name(a.from)} -> ${name(a.to)}, but it closes no circle. Remove back.` });
      a.back = undefined;
    }
  }
  const down = () => withThen(s.arrows.filter((a) => !a.context)).filter((a) => !a.back);
  const knot = circle(down(), points);
  if (knot) {
    const ways = s.arrows.filter((a) => !a.context && !a.back && a.to === knot);
    faults.push({ ...(ways[0]?.at ?? {}), text: `A circle through ${name(knot)} can be entered at several places, so it is not clear which arrow leads back. ` +
      "Say back: true on the arrow that returns the work, or context: true on an arrow that only brings data along." });
    return faults;
  }
  // an arrow with context alone leads back when the work goes down from its end to its beginning
  for (const a of s.arrows) if (a.context) {
    const others = [...down(), ...s.arrows.filter((x) => x !== a && x.context && !x.back)];
    a.back = a.to === a.from || reach(others, a.to).has(a.from) || undefined;
  }
  for (const a of s.arrows) if (a.rounds !== undefined && !a.back)
    faults.push({ ...a.at, text: `rounds stands on the arrow that returns the work, but ${name(a.from)} -> ${name(a.to)} leads on. Remove rounds and then here.` });
  const people = new Set(s.squares.filter((q) => !q.who).map((q) => q.id));
  // a valve ends its own circle; its way to then goes round again when it leads up
  const free = withThen(s.arrows.filter((a) => !a.context)).filter((a) => (a.thenOf || a.rounds === undefined) && !people.has(a.from)), endless = circle(free, points);
  if (endless) {
    const back = free.find((a) => a.back && (a.to === endless || reach(free, endless).has(a.to)));
    if (back?.thenOf) faults.push({ ...back.at, text: `then of ${name(back.from)} -> ${name(back.thenOf.to)} leads back up to ${name(back.to)}: with no user in that circle it ` +
      "could go round for ever. Let then lead on: to the user's square or to a square further down." });
    else    faults.push({ ...(back?.at ?? {}), text: `The circle ${back ? `${name(back.from)} -> ${name(back.to)}` : `through ${name(endless)}`} has neither a valve nor the user in it: ` +
      "it could go round for ever. Add rounds and then to the arrow that returns the work, e.g. { rounds: 3, then: check }." });
  }
  if (!endless) for (const q of s.squares) if (q.wait) { // what goes by itself when the user does not come is no stop
    const back = s.arrows.find((a) => a.from === q.id && a.parcel === q.wait!.then && a.back && !a.context && a.rounds === undefined);
    if (back) faults.push({ ...back.at, warn: true, text: `When the user does not answer in time, [${back.parcel}] goes back up to ${name(back.to)} by itself, and the work goes round without them: after three times the step waits for them. Let then be a parcel that leads on, or add rounds and then to this arrow.` });
  }
  return faults;
}

/** The squares of a valve's circle: its two ends and those between them on the way down. */
export function circleOf(s: FlowScheme, valve: FlowArrow): Set<string> {
  const down = withThen(s.arrows.filter((a) => !a.context)).filter((a) => !a.back), below = reach(down, valve.to);
  return new Set([valve.to, valve.from, ...s.squares.map((q) => q.id).filter((id) => below.has(id) && reach(down, id).has(valve.from))]);
}

/** An AI judges when it speaks of the work in remarks, may return it or votes on it at a square that sums up, a program when it is a gate or gives remarks. */
export const judgesWork = (s: FlowScheme, q: FlowSquare): boolean => !!q.who && (!!q.gate || s.arrows.some((a) => a.from === q.id && (!!s.parcels.find((p) => p.name === a.parcel)?.content.review || (q.who !== CODE && (!!a.back || !!s.squares.find((x) => x.id === a.to)?.code?.join)))));
/** Who has to look at the work and would not, because a full valve leads past them: those who judge it on the way on from the valve's beginning, up to where `then` leads. */
export function leapt(s: FlowScheme, valve: FlowArrow): string[] {
  const down = withThen(s.arrows.filter((a) => !a.context)).filter((a) => !a.back), to = [valve.then!, ...(valve.thenAlso ?? [])];
  const judges = (q: FlowSquare) => judgesWork(s, q);
  const next = down.filter((a) => a.from === valve.from && !a.thenOf), after = new Set([...to, ...to.flatMap((id) => [...reach(down, id)])]);
  // one parcel goes to all its ends at once: whoever judges on any of these ways has to look; of several parcels only one is given, and one that comes by `then` without any judge does as well
  const ways = [...new Set(next.map((a) => a.parcel))].map((parcel) => { const ends = next.filter((a) => a.parcel === parcel).map((a) => a.to); return new Set([...ends, ...ends.flatMap((id) => [...reach(down, id)])]); });
  const same = ways.filter((w) => to.some((x) => w.has(x))), left = (same.length ? same : ways).map((w) => s.squares.filter((q) => w.has(q.id) && judges(q) && !after.has(q.id)).map((q) => q.id));
  return left.some((l) => !l.length) ? [] : [...new Set(left.flat())];
}

/** The squares from which the work can still come down to this one. */
export function above(s: FlowScheme, square: string): string[] {
  const down = withThen(s.arrows).filter((a) => !a.back);
  return s.squares.map((q) => q.id).filter((id) => id !== square && reach(down, id).has(square));
}
