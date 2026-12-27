// Where the AIs of a scheme live: each in the block it is declared in, the outer one, a stage or the scheme inside of a "for each"; it works there and in
// all that lies inside of it (main/flow/graph.ts tells the same). Plain data, nothing is drawn here.
import type { FlowAi, FlowScheme, FlowSquare } from "../../flowTypes.js";

/** The stages around a square that belongs to this one, itself first. */
export function stagesAround(s: FlowScheme, stage?: string): string[] {
  const out: string[] = [], of = (name?: string) => s.stages?.find((x) => x.name === name);
  for (let x = of(stage); x; x = of(x.in)) out.push(x.name);
  return out;
}
/** The AIs of a scheme wherever they live. */
export const allAis = (s: FlowScheme): FlowAi[] => [...s.ais, ...s.squares.flatMap((q) => (q.each ? allAis(q.each.scheme) : []))];

/** One thing of a "for each": the square, the scheme inside of it, the thing ("": none is there yet), which copies of the participants work on it. */
export interface Inside { id: string; s: FlowScheme; key: string; by?: Record<string, string> }
/** One who does a square: its name there (of a copy with a number), its seat in the run, what the scheme says of it, the block it lives in when that is not
 *  the outer one. */
export interface Hand { name: string; seat: string; ai: FlowAi; home?: string }
const named = (ais: FlowAi[], name: string) => ais.find((a) => a.name === name) ?? ais.find((a) => (a.copies ?? 1) > 1 && name.startsWith(`${a.name} `));
/** Whom a name means in a square: the one of that name that lives nearest around it. */
export function handAt(s: FlowScheme, q: Pick<FlowSquare, "stage">, name: string, inside?: Inside): Hand | undefined {
  const own = inside && named(inside.s.ais, name);
  if (own) return { name, ai: own, seat: `${name} @ ${inside.id} # ${inside.key}`, home: [inside.s.block, inside.key].filter(Boolean).join(" · ") };
  for (const home of [...stagesAround(s, q.stage), undefined]) {
    const ai = named(s.ais.filter((a) => a.home === home), name);
    if (ai) return { name, ai, seat: home ? `${name} @ ${home}` : name, ...(home ? { home } : {}) };
  }
  return undefined;
}
/** The one who is declared here, by its own name. */
export const handOf = (ai: FlowAi): Hand => ({ name: ai.name, ai, seat: ai.home ? `${ai.name} @ ${ai.home}` : ai.name, ...(ai.home ? { home: ai.home } : {}) });
