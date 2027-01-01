// The frames in an arrangement of one's own, told in a line as they lie: "git 25 | workflow / board 30". "|" - side by side, "/" - under it,
// brackets - a group; a number - its percent of the row, of one that stands alone in its row the percent of the height. Read, written back
// after a border was dragged, and laid out. Plain numbers, nothing is drawn here.
import type { FrameKind } from "../tabTypes.js";

export interface Rect { x: number; y: number; w: number; h: number }
/** A frame, or several beside one another (row) or one under another. part: its share of those it stands with, all of them 1. */
export type Spot = { part: number } & ({ k: FrameKind; of?: undefined } | { k?: undefined; row: boolean; of: Spot[] });
/** A border between two of them: to: the mouse, from the left top corner. */
export interface SpotBorder { row: boolean; at: Rect; to: (x: number, y: number) => void }

const KINDS: FrameKind[] = ["git", "map", "board", "result", "workflow", "youtube"];
const LEAST = 0.12;
export const HOW = `Your own arrangement is a line, as the frames lie: "|" between those side by side, "/" before those under them, brackets around a group, a number after a frame or a group for its percent: ` +
  `"git 25 | workflow / board 30" - git and the workflow above, the board under both, 30% of the height. Frames: ${KINDS.join(", ")}, each once.`;

/** A string: what is wrong with it. */
export function readPlaces(text: string): Spot | string {
  const words = text.toLowerCase().match(/[()|/]|[a-z_]+|\d+|\S/g) ?? [], seen = new Set<string>();
  let i = 0;
  type Raw = Spot & { said?: number };
  const share = (list: Raw[]): Spot[] => {
    const said = list.reduce((n, x) => n + (x.said ?? 0), 0), open = list.filter((x) => x.said === undefined).length, rest = open ? Math.max(100 - said, 15 * open) / open : 0;
    const all = list.map((x) => Math.max(5, x.said ?? rest)), sum = all.reduce((a, b) => a + b, 0);
    return list.map(({ said: _said, ...x }, n) => ({ ...x, part: all[n] / sum }));
  };
  const item = (): Raw => {
    const w = words[i++];
    let one: Raw;
    if (w === "(") { one = rows(); if (words[i++] !== ")") throw new Error("a bracket is not closed"); }
    else if (KINDS.includes(w as FrameKind)) { if (seen.has(w)) throw new Error(`${w} is there twice`); seen.add(w); one = { k: w as FrameKind, part: 1 }; }
    else throw new Error(w === undefined ? "a frame is missing at the end" : `"${w}" is no frame`);
    return /^\d+$/.test(words[i] ?? "") ? { ...one, said: Math.min(95, Number(words[i++])) } : { ...one, said: undefined };
  };
  const line = (): Raw => { const l = [item()]; while (words[i] === "|") { i++; l.push(item()); } return l.length === 1 ? l[0] : { row: true, of: share(l), part: 1 }; };
  const rows = (): Raw => { const l = [line()]; while (words[i] === "/") { i++; l.push(line()); } return l.length === 1 ? l[0] : { row: false, of: share(l), part: 1 }; };
  try {
    const { said: _said, ...all } = rows();
    if (i < words.length) throw new Error(`"${words[i]}" is not expected there`);
    return { ...all, part: 1 };
  } catch (e) { return e instanceof Error ? e.message : String(e); }
}
export function writePlaces(s: Spot): string {
  if (!s.of) return s.k;
  // a row among those one under another needs brackets to have a number, a column among those side by side to be one
  return s.of.map((x) => `${x.of ? `(${writePlaces(x)})` : x.k} ${Math.round(x.part * 100)}`).join(s.row ? " | " : " / ");
}
export const framesOf = (s: Spot): FrameKind[] => (s.of ? s.of.flatMap(framesOf) : [s.k]);
/** The same with one frame less; the others take its place. */
export function without(s: Spot, k: FrameKind): Spot | undefined {
  if (!s.of) return s.k === k ? undefined : s;
  const left = s.of.flatMap((x) => without(x, k) ?? []), sum = left.reduce((n, x) => n + x.part, 0);
  return !left.length ? undefined : left.length === 1 ? { ...left[0], part: s.part } : { ...s, of: left.map((x) => (left.length === s.of!.length ? x : { ...x, part: x.part / sum })) };
}
/** How wide it has to be at least. */
export const leastWide = (s: Spot, one: (k: FrameKind) => number, gap: number): number =>
  (!s.of ? one(s.k) : s.row ? s.of.reduce((n, x) => n + leastWide(x, one, gap), gap * (s.of.length - 1)) : Math.max(...s.of.map((x) => leastWide(x, one, gap))));

/** Everyone's place in a box, and the borders between them; a border changes the shares in the tree itself. */
export function layPlaces(s: Spot, box: Rect, gap: number): { at: Map<FrameKind, Rect>; borders: SpotBorder[] } {
  const at = new Map<FrameKind, Rect>(), borders: SpotBorder[] = [];
  const go = (x: Spot, r: Rect) => {
    if (!x.of) { at.set(x.k, { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }); return; }
    const { row, of } = x, all = (row ? r.w : r.h) - gap * (of.length - 1);
    let from = row ? r.x : r.y;
    of.forEach((one, i) => {
      const size = all * one.part, begin = from;
      go(one, row ? { x: from, y: r.y, w: size, h: r.h } : { x: r.x, y: from, w: r.w, h: size });
      from += size + gap;
      const next = of[i + 1];
      if (!next) return;
      borders.push({ row, at: row ? { x: Math.round(from - gap), y: r.y, w: gap, h: r.h } : { x: r.x, y: Math.round(from - gap), w: r.w, h: gap }, to: (mx, my) => {
        const both = one.part + next.part, least = Math.min(LEAST, both / 2), v = Math.min(both - least, Math.max(least, ((row ? mx : my) - gap / 2 - begin) / all));
        one.part = v;
        next.part = both - v;
      } });
    });
  };
  go(s, box);
  return { at, borders };
}
