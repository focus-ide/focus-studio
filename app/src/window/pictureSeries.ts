// A pack of pictures looked at one after another (pictureDrum.ts): what is said of each, which one of another round is the same thing, how the
// row of them moves and where each stands in it. Plain rules over plain data, nothing is drawn here.
import { COAST } from "./drum.js";

/** n: its number among all the files that were given with it, from 1; label: its words, when the one who shows it has them. */
export interface Pic { path: string; name: string; kind: "image" | "video"; n: number; label?: string }
/** What was given at once. text: the words with it; all: how many files it has, pictures or not; fresh: the numbers of those that are new in it. */
export interface PicRound { no: number; pics: Pic[]; all: number; text?: string; fresh?: number[] }

/** A file's name without its ending. */
export const bare = (name: string) => name.replace(/\.[^.]*$/, "");
const plain = (s: string) => s.replace(/\*\*|__|`/g, "").trim();

/** The numbered lines of a text, by their numbers; what goes on under one without an empty line belongs to it. undefined: there are none, or a number comes twice. */
export function numbered(text: string): Map<number, string> | undefined {
  const out = new Map<number, string>();
  let at = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = /^[\s>#*_-]*№?\s*(\d{1,3})[.)][*_]*\s+(\S.*)$/.exec(line);
    if (m) {
      at = Number(m[1]);
      if (out.has(at)) return undefined;
      out.set(at, m[2].trim());
    } else if (!line.trim()) at = 0;
    else if (at) out.set(at, `${out.get(at)} ${line.trim()}`);
  }
  return out.size ? out : undefined;
}
export interface Caption { name: string; more: string }
/** "Eclipse" - a dark visor: the name and the rest. */
export function captionOf(line: string): Caption {
  const s = plain(line), m = /^(.{1,60}?)(?:\s+[—–-]|:)\s+(\S.*)$/.exec(s);
  if (m) return { name: m[1].trim(), more: m[2][0].toUpperCase() + m[2].slice(1) };
  return s.length <= 48 ? { name: s.replace(/\.$/, ""), more: "" } : { name: "", more: s };
}
/** What is said of each picture of each round: the line of its number, when the text numbers all the files, or just those that were made anew;
 *  one that stayed as it was keeps the words it had. */
export function captions(rounds: PicRound[]): (Caption | undefined)[][] {
  const had = new Map<string, Caption>();
  return rounds.map((r) => {
    const all = numbered(r.text ?? ""), whole = !!all && all.size === r.all && [...all.keys()].every((n) => n >= 1 && n <= r.all);
    const some = !!all && !whole && !!r.fresh?.length && all.size === r.fresh.length && r.fresh.every((n) => all.has(n));
    return r.pics.map((p) => {
      const line = whole || some ? all!.get(p.n) : undefined, c = line ? captionOf(line) : had.get(p.path);
      if (c) had.set(p.path, c);
      return c;
    });
  });
}

/** Which picture of another round is the one that is looked at: the same thing of a series by its name, else the one of the same number, else the nearest. */
export function sameIn(from: Pic[], i: number, to: Pic[], series = false): number {
  const p = from[i], key = (x: Pic) => bare(x.name).toLowerCase();
  const same = series ? to.findIndex((x) => key(x) === key(p)) : -1;
  return same >= 0 ? same : to.reduce((best, x, k) => (Math.abs(x.n - p.n) < Math.abs(to[best].n - p.n) ? k : best), 0);
}

// ---- how the row moves; places are counted in pictures, 0 is the first ----

/** Past the first and the last one the row gives way, the farther the harder. */
export function soft(pos: number, last: number): number {
  const give = (over: number) => (over * .45) / (1 + over * .9);
  return pos < 0 ? -give(-pos) : pos > last ? last + give(pos - last) : pos;
}
/** No faster than so many pictures a second. */
const FASTEST = 9;
/** Where it comes to rest when the hand lets go. speed: pictures a second, 0: the hand stood still; in motion it goes on the way it went, never back. */
export function restOf(pos: number, speed: number, last: number): number {
  const v = Math.max(-FASTEST, Math.min(FASTEST, speed)), to = !v ? Math.round(pos) : v > 0 ? Math.ceil(pos + v * COAST / 3) : Math.floor(pos + v * COAST / 3);
  return Math.max(0, Math.min(last, to)) + 0;
}

/** The wheel: a notch is one picture. A touchpad sends a stream of small pushes that runs on after the fingers: its beginning is one, then one
 *  more for each long piece of it. */
export class Wheel {
  private sum = 0;
  private at = -Infinity;
  private need = 0;
  private static readonly NOTCH = 60;
  /** delta: along the row; at: when, ms. How many pictures to go: -1, 0, 1. */
  add(delta: number, at: number): number {
    const gap = at - this.at, turn = Math.sign(delta) !== Math.sign(this.sum) && !!this.sum;
    this.at = at;
    if (gap > 140 || turn) { this.sum = 0; this.need = 30; }
    if (Math.abs(delta) >= Wheel.NOTCH && gap >= 24) { this.sum = delta; this.need = Math.abs(delta) + 600; return Math.sign(delta); }
    this.sum += delta;
    if (Math.abs(this.sum) < this.need) return 0;
    this.need = Math.abs(this.sum) + 600;
    return Math.sign(delta);
  }
}

/** Where a picture stands: x of its middle from the middle of the row; turn: degrees; size; shade: how dark; seen: 0 - not at all; far: how many places from the middle. */
export interface Stand { x: number; turn: number; size: number; shade: number; seen: number; far: number }
/** All of them when the row stands at pos. widths: how wide each is in the middle. */
export function standsOf(pos: number, widths: number[]): Stand[] {
  const last = widths.length - 1, w = (i: number) => widths[Math.max(0, Math.min(last, i))], k = Math.max(0, Math.min(last, Math.floor(pos))), f = pos - k;
  const next = (i: number) => .3675 * (w(i) + w(i + 1)), more = (i: number) => .28 * w(i);
  // in the middle of the way two pass each other without touching
  const step = next(k) * (1 + .22 * Math.sin(Math.PI * Math.max(0, Math.min(1, f))));
  let left = 0, right = 0;
  const x: number[] = [];
  x[k] = -f * step;
  if (k < last) x[k + 1] = (1 - f) * step;
  for (let i = k - 1; i >= 0; i--) { const a = next(k - 1) + left, b = next(k) + more(k - 1) + left; x[i] = -(a + (b - a) * f); left += i > 0 ? more(i - 1) : 0; }
  for (let i = k + 2; i <= last; i++) { const a = next(k) + more(k + 2) + right, b = next(k + 1) + right; x[i] = a + (b - a) * f; right += i < last ? more(i + 1) : 0; }
  return widths.map((_w, i) => {
    const d = i - pos, far = Math.abs(d), near = Math.min(far, 1), rest = Math.min(Math.max(far - 1, 0), 1);
    return { x: x[i], turn: -Math.sign(d) * (46 * near + 16 * rest), size: 1 - .2 * near - .14 * rest, shade: .5 * near + .26 * rest, seen: Math.max(0, Math.min(1, 3 - far)), far };
  });
}
