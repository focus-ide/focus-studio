// A scheme as a graph: which arrows lead back, what is above a square, circles that nothing would stop.
import type { FlowArrow, FlowFault, FlowScheme, FlowSquare } from "../../flowTypes";

/** Who stands in a square without an AI. */
export const CODE = "code";
/** ... and in one that does a scheme of its own for each thing. */
export const EACH = "each";
/** Who does a square, as it is told to the AIs and the user: without an AI it is Focus itself; "": the user. */
export const doneBy = (q: Pick<FlowSquare, "who" | "team">) => q.team?.join(" + ") ?? (q.who === CODE ? "Focus" : q.who);

/** Every square there is, those inside of a "for each" too. */
export const allSquares = (s: FlowScheme): FlowSquare[] => s.squares.flatMap((q) => [q, ...(q.each ? allSquares(q.each.scheme) : [])]);

type Arrows = Pick<FlowArrow, "id" | "from" | "to">[];

/** Everything that can be reached from a point by these arrows (the point itself only through a circle). */
export function reach(arrows: Arrows, from: string): Set<string> {
  const seen = new Set<string>(), go = [from];
  for (let at = go.pop(); at !== undefined; at = go.pop())
    for (const a of arrows) if (a.from === at && !seen.has(a.to)) { seen.add(a.to); go.push(a.to); }
  return seen;
}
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

/** The valve's way to `then` is an arrow too (thenOf: of which one). */
type Way = FlowArrow & { thenOf?: FlowArrow };
export const withThen = (arrows: FlowArrow[]): Way[] =>
  arrows.flatMap((a): Way[] => (a.then ? [a, { ...a, id: `${a.id}!`, to: a.then, back: a.backThen, thenOf: a }] : [a]));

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
  return faults;
}

/** The squares of a valve's circle: its two ends and those between them on the way down. */
export function circleOf(s: FlowScheme, valve: FlowArrow): Set<string> {
  const down = withThen(s.arrows.filter((a) => !a.context)).filter((a) => !a.back), below = reach(down, valve.to);
  return new Set([valve.to, valve.from, ...s.squares.map((q) => q.id).filter((id) => below.has(id) && reach(down, id).has(valve.from))]);
}

/** The squares from which the work can still come down to this one. */
export function above(s: FlowScheme, square: string): string[] {
  const down = withThen(s.arrows).filter((a) => !a.back);
  return s.squares.map((q) => q.id).filter((id) => id !== square && reach(down, id).has(square));
}
