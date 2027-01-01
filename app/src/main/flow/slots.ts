// Places: how many AIs of each sort, and programs and tools of the scheme, are at work at the same time in a tab, over all its runs. A call takes one for each AI that does
// it, all of them or none, and gives them back with its parcel; what waits for the user takes none. Plain rules over plain data.
import type { FlowAi, FlowScheme, FlowSlot, FlowSquare } from "../../flowTypes";
import { castOf } from "./engine";
import { aiAt, allSquares, stagesAround } from "./graph";

/** So many when nobody said another number, and the most that can be said. */
export const USUAL: Record<FlowSlot, number> = { claude: 3, codex: 3, gemini: 3, grok: 3, program: 2 };
export const MOST = 12;
export const SORTS = Object.keys(USUAL) as FlowSlot[];

/** The least number of places a scheme goes with: so many of one sort live at the same time. block: where, "": in the outer one; names: they, from the outer one in. */
export interface Need { least: number; block: string; names: string[] }
export type Needs = Partial<Record<FlowSlot, Need>>;
export type Takes = Partial<Record<FlowSlot, number>>;

/** An AI lives in its block and in all that lies inside of it. So a block needs its own ones and those of every block around it, together; of blocks side by
 *  side the one that needs the most counts, and of the things of a "for each" one. */
export function needsOf(s: FlowScheme): Needs {
  const out: Needs = {};
  const see = (block: string, live: FlowAi[]) => {
    for (const { kind } of live) {
      const names = live.filter((a) => a.kind === kind).map((a) => a.name);
      if (names.length > (out[kind]?.least ?? 0)) out[kind] = { least: names.length, block, names };
    }
  };
  for (const stage of [undefined, ...(s.stages ?? []).map((x) => x.name)]) {
    const live = [undefined, ...stagesAround(s, stage).reverse()].flatMap((home) => s.ais.filter((a) => a.home === home));
    see(stage ?? "", live);
    for (const q of s.squares) if (q.each && q.stage === stage) see(q.what, [...live, ...q.each.scheme.ais]);
  }
  if (allSquares(s).some((q) => q.code?.argv || q.code?.tool)) out.program = { least: 1, block: "", names: [] };
  return out;
}
/** Of several schemes at work together each has to go. */
export const together = (all: Needs[]): Needs => all.reduce((a, b) => {
  const out = { ...a };
  for (const k of SORTS) if ((b[k]?.least ?? 0) > (out[k]?.least ?? 0)) out[k] = b[k];
  return out;
}, {});
/** So many places there are: as it was said, never fewer than the schemes need. */
export const mostOf = (k: FlowSlot, set: Takes, needs: Needs) => Math.max(set[k] ?? USUAL[k], needs[k]?.least ?? 0);

/** What a call takes while it is worked at. inner: the scheme of the "for each" its square stands in; cast: those who do it, when not all of the square do. */
export function takesOf(s: FlowScheme, q: FlowSquare, inner?: FlowScheme, cast = castOf(q)): Takes {
  const out: Takes = q.code?.argv || q.code?.tool ? { program: 1 } : {};
  for (const name of cast) { const k = aiAt(s, q, name, inner)?.kind; if (k) out[k] = (out[k] ?? 0) + 1; }
  return out;
}
export const sum = (all: Takes[]): Takes => all.reduce((a, b) => { const out = { ...a }; for (const k of SORTS) if (b[k]) out[k] = (out[k] ?? 0) + b[k]!; return out; }, {});

/** Which place is not there for a call. busy: what is taken; before: what those want who asked earlier - it is kept for them, else a call that several do together
 *  would never find room for all. */
export const lacks = (takes: Takes, most: (k: FlowSlot) => number, busy: Takes, before: Takes[]): FlowSlot | undefined => {
  const gone = sum([busy, ...before]);
  return SORTS.find((k) => takes[k] && takes[k]! + (gone[k] ?? 0) > most(k));
};
/** One that asks for places: since when (one that is only coming: from now on), of which run, the call's number. */
export interface Asks { since?: number; no: number; id: number }
export const earlier = (a: Asks, b: Asks) => ((a.since ?? Infinity) - (b.since ?? Infinity) || a.no - b.no || a.id - b.id) < 0;
