// A scheme told in stages (block.stage), as the Workflow frame draws it: the stages as squares with what goes from one to another, and inside of
// each a scheme of its own, where what comes from above enters at the upper edge and what goes on leaves at the lower one. The course knows
// nothing of this: it goes along the arrows of the whole scheme. Plain data, nothing is drawn here.
import type { FlowArrow, FlowCall, FlowGiven, FlowRun, FlowScheme, FlowSquare } from "../../flowTypes.js";
import type { Way } from "./flowLayout.js";

/** Who "stands" in a square that is a stage. */
export const STAGE = "stage";
/** A scheme made for the drawing. whole: the one it is a part of; of: which arrows of that one an arrow stands for, by its id ("<id>!": a
 *  valve's other way); quiet: arrows whose names stand outside already. */
export interface Drawn extends FlowScheme { arrows: Way[]; whole?: FlowScheme; of?: Map<string, string[]>; quiet?: Set<string> }
export interface Stage { id: string; no: number; name: string; squares: FlowSquare[]; scheme: Drawn }

/** One arrow for all that carry the same parcel the same way; what is only brought along where something else goes anyway is left out. pasts: the ways
 *  past full valves are one arrow of their own, else they are left out like that. */
function merged(ways: Way[], pasts: boolean): { arrows: Way[]; of: Map<string, string[]> } {
  const arrows: Way[] = [], of = new Map<string, string[]>(), weak = (a: Way) => !!a.context || (!pasts && !!a.past);
  for (const a of [...ways].sort((x, y) => Number(weak(x)) - Number(weak(y)))) {
    const same = arrows.find((x) => x.from === a.from && x.to === a.to && (weak(a) || (pasts && a.past ? !!x.past : !x.past && x.parcel === a.parcel && !x.rounds && !a.rounds)));
    if (!same) { arrows.push(a); of.set(a.id, [a.id]); continue; }
    of.get(same.id)!.push(a.id);
    if (!a.back) same.back = undefined;
  }
  return { arrows, of };
}
/** A valve's other way as an arrow of its own. */
const past = (a: FlowArrow, from: string, to: string): Way => ({ id: `${a.id}!`, from, to, parcel: a.parcel, at: a.at, ...(a.backThen ? { back: true as const } : {}), past: true });

export function stagesOf(s: FlowScheme): { outer: Drawn; stages: Stage[] } | undefined {
  if (!s.stages?.length) return undefined;
  const at = new Map(s.squares.map((q) => [q.id, `${STAGE}/${q.stage}`])), place = (id: string) => at.get(id) ?? id;
  const across = s.arrows.flatMap((a): Way[] => {
    const from = place(a.from), to = place(a.to), then = a.then && place(a.then);
    // (a valve whose other way stays in its stage is drawn there: here it is an arrow like the others)
    if (from !== to) return [{ ...a, from, to, button: undefined, ...(then && then !== from ? { then } : { rounds: undefined, then: undefined }) }];
    return then && then !== from ? [past(a, from, then)] : [];
  });
  const stages = s.stages.map(({ name }, i): Stage => {
    const id = `${STAGE}/${name}`, squares = s.squares.filter((q) => q.stage === name), here = (x: string) => at.get(x) === id;
    // what leads back goes out at the upper edge and comes in at the lower one
    const ways = s.arrows.flatMap((a): Way[] => {
      const from = here(a.from), to = here(a.to), then = !!a.then && here(a.then);
      const { rounds: _n, then: _t, button, ...plain } = a;
      // a valve stands once: here, or where the stages are drawn when both of its ways lead out of this one
      if (from && a.then && !to && !then) return [{ ...plain, ...(button ? { button } : {}), to: a.back ? "start" : "end" }, ...(!!a.back !== !!a.backThen ? [past(a, a.from, a.backThen ? "start" : "end")] : [])];
      if (from) return [{ ...a, to: to ? a.to : a.back ? "start" : "end", ...(a.then && !then ? { then: a.backThen ? "start" : "end" } : {}) }];
      return [...(to ? [{ ...plain, from: a.back ? "end" : "start" }] : []), ...(then ? [past(a, a.backThen ? "end" : "start", a.then!)] : [])];
    });
    const { arrows, of } = merged(ways, false), alone = (end: "from" | "to", x: string) => { const l = arrows.filter((a) => a[end] === x && !a.back); return l.length === 1 && !l[0].rounds ? [l[0].id] : []; };
    return { id, no: i + 1, name, squares, scheme: { ...s, block: name, stages: undefined, squares, arrows, of, whole: s, quiet: new Set([...alone("from", "start"), ...alone("to", "end")]) } };
  });
  const squares = stages.map(({ id, name, squares: l }): FlowSquare => ({ id, who: STAGE, what: name, shows: [], at: l[0]?.at ?? { line: 1, col: 1 } }));
  return { outer: { ...s, stages: undefined, squares, ...merged(across, true), whole: s }, stages };
}

/** Everything the work can come down from to a square. */
function above(s: FlowScheme, square: string): Set<string> {
  const down = s.arrows.flatMap((a) => [...(a.back ? [] : [[a.from, a.to]]), ...(a.then && !a.backThen ? [[a.from, a.then]] : [])]), seen = new Set<string>(), go = [square];
  for (let to = go.pop(); to !== undefined; to = go.pop()) for (const [a, b] of down) if (b === to && !seen.has(a)) { seen.add(a); go.push(a); }
  return seen;
}

/** The calls of a run that are not done, those inside of a "for each" too. */
export const openCalls = (r: FlowRun): FlowCall[] => r.calls.filter((c) => c.state !== "done").flatMap((c) => [c, ...(c.subs ?? []).flatMap((x) => (x.run ? openCalls(x.run) : []))]);

/** none: there was no run; later: its turn has not come; you: it waits for the user; off: the run ended in the middle of it; old: done, but the work
 *  above it has begun anew since. */
export type StageState = "none" | "later" | "work" | "you" | "stuck" | "off" | "old" | "done";
/** waits: this call waits for the user, or something inside of it does. why: what it stands at. */
export function stateOf(x: Stage, s: FlowScheme, r: FlowRun | undefined, waits: (c: FlowCall) => boolean): { state: StageState; why?: string } {
  if (!r) return { state: "none" };
  const mine = new Set(x.squares.map((q) => q.id)), all = r.calls.filter((c) => mine.has(c.square)), on = all.filter((c) => c.state !== "done"), why = openCalls({ ...r, calls: on }).find((c) => c.trouble)?.trouble?.text;
  if (on.length) return r.state !== "running" ? { state: "off", why } : on.some(waits) ? { state: "you" } : why !== undefined ? { state: "stuck", why } : { state: "work" };
  if (!all.length) return { state: "later" };
  // (calls have their numbers in their order)
  const last = (id: string) => r.calls.reduce((n, c) => (c.square === id ? Math.max(n, c.id) : n), 0);
  const old = [...mine].some((id) => last(id) && [...above(s, id)].some((u) => !mine.has(u) && last(u) > last(id)));
  return { state: old ? "old" : "done" };
}
/** The last thing that went on from a stage; over: past a full valve of so many rounds. */
export function cameOut(x: Stage, s: FlowScheme, r: FlowRun): { given: FlowGiven; over?: number } | undefined {
  const mine = new Set(x.squares.map((q) => q.id)), arrow = (id: string) => s.arrows.find((a) => a.id === id), of = (no: number) => r.givens.find((g) => g.no === no && mine.has(g.from));
  const came = [...r.calls.filter((c) => !mine.has(c.square)).flatMap((c) => c.came), ...Object.entries(r.boxes).flatMap(([id, l]) => (mine.has(id) ? [] : l))].flatMap((c) => {
    const given = of(c.given), a = arrow(c.arrow);
    return given && a && !a.context && !(c.over ? a.backThen : a.back) ? [{ given, over: c.over }] : [];
  });
  const end = r.state === "done" ? of(r.givens.at(-1)?.no ?? 0) : undefined, by = end && s.arrows.filter((a) => a.from === end.from && a.parcel === end.parcel);
  if (end && by) came.push({ given: end, over: by.some((a) => a.to === "end") ? undefined : by.find((a) => a.then === "end")?.rounds });
  return came.reduce<typeof came[number] | undefined>((a, b) => (!a || b.given.no >= a.given.no ? b : a), undefined);
}
