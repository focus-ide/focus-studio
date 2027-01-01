// Where the parts of a drawing stand in the Workflow frame, in pixels: rows of steps from top to bottom, the ribbons between them, what comes back in
// smooth arcs at the left, the wider the farther it goes, what passes other rows at the right. The names stand beside their ribbons, on their own arcs,
// never on a card or on a line of others: rows move apart until there is room. An open stage
// lies on a ground of its own that holds all of its steps, its name in the corner of it. Plain numbers: how large everything is comes from the frame, which measures it.
import { type Line, type Scene, sideOf, type Tag, type Trunk } from "./flowScene.js";

export interface Spot { x: number; y: number }
export interface Size { w: number; h: number }
export interface Box extends Spot, Size {}
/** The disc of a card: how far it stands out at its left, its radius, how deep its middle lies under the card's upper edge. */
export interface Disc { out: number; r: number; y: number }
/** How it is to be laid out, and how large its parts are now. wide: there is room for a line to go on beside its name; far: how wide an arc is, by its height; view:
 *  how wide the frame is; top: the name of the scheme itself; center: where the middle was, it stays there when it can; rise: so far something stands out over the card. */
export interface Manner {
  card(id: string): Size; disc(id: string): Disc | undefined; rise(id: string): number; name(key: string): Size; head(stage: string): Size;
  wide: boolean; far: number; view: number; top?: Size; center?: number;
}
/** A line as it is drawn: d: its way (from where it meets others that share it: so their dots lie on one another), run: the same as one goes it, from, to: its
 *  ends, tip: where its head stands and where to it points (degrees). */
export interface Stroke { line: Line; d: string; run?: string; from: Spot; to: Spot; tip?: Spot & { turn: number } }
/** names, heads: the middles of the names, the upper left corners of the stages' names; zones: the ground of each open stage; center: the line down the middle. */
export interface FlowPlan { w: number; h: number; center: number; boxes: Map<string, Box>; strokes: Stroke[]; names: Map<string, Spot>; heads: Map<string, Spot>; zones: Map<string, Box>; top: Spot }

const PAD = 18, TOP = 14, APART = 40, GAP = 66, NEAR = 36, STAGE = 18, HEAD = 18, PILE = 5, BESIDE = 13, LAST = 40;
/** The ground of a stage: what lies around its steps at the left, at the right (the fold's button), over its name and under them; what one that holds another has more, at its right for a button of its own. */
const ZONE = { left: 22, right: 50, over: 9, under: 16, more: 11, aside: 40 };
/** So far the ground of a stage reaches from the line down the middle, in a frame that has the room: whatever is opened or folded beside it, it stays as it is. */
const GROUND = { left: 512, right: 500 };
/** An arc: how wide the least and the widest is, up to which height it grows wider, the radius of its bends, the softest first, so far one stands from another. */
const ARC = { least: 46, most: 230, tall: 460, bends: [110, 80, 54], apart: 30 };
/** The bend of a branch that leaves a shared way; so far a line goes straight on beside its name before it turns, in a wide frame. */
const BRANCH = 34, CLEAR = 64;
/** So many ways out are tried for an arc, one a little farther than the other; past the near ones only where it would lie on a card or on a whole name. */
const TRIES = 60, NEAR_TRIES = 20;
/** A name keeps so far from the edge of a ground: it stands on it or outside, never across. */
const EDGE = 7;

type Piece = [Spot, Spot, Spot, Spot];
const at = ([a, b, c, d]: Piece, t: number): Spot => { const u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return { x: a.x * k[0] + b.x * k[1] + c.x * k[2] + d.x * k[3], y: a.y * k[0] + b.y * k[1] + c.y * k[2] + d.y * k[3] }; };
const STEPS = 14;
const stepsOf = (p: Piece) => Math.max(3, Math.min(60, Math.ceil(Math.hypot(p[3].x - p[0].x, p[3].y - p[0].y) / STEPS)));
/** Points along a way, close enough to tell what it touches. */
const along = (way: Piece[]): Spot[] => way.flatMap((p) => { const n = stepsOf(p); return Array.from({ length: n + 1 }, (_, i) => at(p, i / n)); });
const touch = (a: Box, b: Box, by: number) => a.x - by < b.x + b.w && b.x < a.x + a.w + by && a.y - by < b.y + b.h && b.y < a.y + a.h + by;
const inside = (p: Spot, b: Box, by: number) => p.x > b.x - by && p.x < b.x + b.w + by && p.y > b.y - by && p.y < b.y + b.h + by;
/** The room these points take. */
const reachOf = (points: Spot[]): Box => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { x, y } of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};
/** How many of the points along a way lie on these boxes; counted up to so many: more are no matter. (Asked thousands of times for one drawing: a piece is never
 *  outside of its four points, so most boxes are passed over.) */
function hitsOf(way: Piece[], boxes: Box[], by: number, most: number): number {
  let hits = 0;
  for (const p of way) {
    const [a, b, c, d] = p, far = by + 1, x0 = Math.min(a.x, b.x, c.x, d.x) - far, x1 = Math.max(a.x, b.x, c.x, d.x) + far, y0 = Math.min(a.y, b.y, c.y, d.y) - far, y1 = Math.max(a.y, b.y, c.y, d.y) + far;
    const close: Box[] = [];
    for (const o of boxes) if (o.x < x1 && x0 < o.x + o.w && o.y < y1 && y0 < o.y + o.h) close.push(o);
    if (!close.length) continue;
    for (let i = 0, n = stepsOf(p); i <= n; i++) { const q = at(p, i / n); if (close.some((b) => inside(q, b, by)) && ++hits >= most) return hits; }
  }
  return hits;
}
const round = (n: number) => Math.round(n * 10) / 10;
const draw = (way: Piece[], dx: number): string => way.map(([a, b, c, d], i) => `${i ? "" : `M${round(a.x + dx)},${round(a.y)}`}C${round(b.x + dx)},${round(b.y)} ${round(c.x + dx)},${round(c.y)} ${round(d.x + dx)},${round(d.y)}`).join("");
const straight = (a: Spot, b: Spot): Piece => [a, { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }, { x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3 }, b];
/** From one point down to another, as a wire hangs. The farther aside it goes for its height, the longer it keeps straight on out of a card and into the next. */
const wire = (a: Spot, b: Spot): Piece => {
  const high = b.y - a.y, wide = Math.abs(b.x - a.x) / Math.max(1, Math.abs(high)), arm = high * (0.5 + 0.24 * Math.min(1, Math.max(0, wide - 0.9) / 1.6));
  return [a, { x: a.x, y: a.y + arm }, { x: b.x, y: b.y - arm }, b];
};
/** How far a bend reaches aside and along: of a circle both are the same. */
type Bend = { x: number; y: number };
/** Where an arc meets a card ("": it goes round it to its edge), which way it turns from there, up or down, and how it bends. */
type End = { id: string; p: Spot; to: number; bend: Bend };
/** Of a quarter of a circle: so far its curve is pulled, of the radius. */
const ROUND = 0.5523;
/** Straight aside, round the corner to x, on to the other end and back round the corner. one, two: the bends at both ends. */
function arc(a: Spot, b: Spot, x: number, one: Bend, two: Bend): Piece[] {
  const s = Math.sign(b.y - a.y);
  const corner = (p: Spot, r: Bend, to: number): [Spot, Piece[]] => {
    const side = Math.sign(x - p.x) || 1, from = { x: x - side * r.x, y: p.y }, end = { x, y: p.y + to * r.y };
    return [end, [...(Math.abs(from.x - p.x) > 1 ? [straight(p, from)] : []), [from, { x: from.x + side * r.x * ROUND, y: p.y }, { x, y: end.y - to * r.y * ROUND }, end]]];
  };
  const back = (l: Piece[]): Piece[] => l.map(([p, q, r, t]): Piece => [t, r, q, p]).reverse();
  const [up, first] = corner(a, one, s), [low, last] = corner(b, two, -s);
  return [...first, ...(Math.abs(low.y - up.y) > 1 ? [straight(up, low)] : []), ...back(last)];
}

/** more: what was added to the ways between the rows for the names; given again while only heights change, it is not worked out anew. most: a drawing much wider
 *  than that is of no use to who asks: no room is sought in it. */
export function lie(sc: Scene, m: Manner, more = new Map<number, number>(), most = Infinity): FlowPlan {
  for (let k = 0; ; k++) {
    const { plan, tight } = once(sc, m, more, k < 7 && (k > 0 || most === Infinity));
    if (plan && (!tight.size || (!k && plan.w > most + 40))) return plan;
    if (k === 7) { // more room did not help there: it is taken back
      for (const row of tight) more.delete(row);
      return once(sc, m, more).plan!;
    }
    for (const row of tight) more.set(row, (more.get(row) ?? 0) + 20);
  }
}
/** The drawings laid out last. The same parts of the same sizes are not worked out again: a run tells of itself all the time, and mostly nothing of that changes a size. */
export class Plans {
  private readonly kept = new Map<string, { plan: FlowPlan; more: Map<number, number> }>();
  lie(sc: Scene, m: Manner, more: Map<number, number>, most = Infinity): FlowPlan {
    const what = JSON.stringify([sc.rows, sc.heads.map((x) => [x.stage.name, x.row, x.deep, x.steps, m.head(x.stage.name)]), sc.lines.map((l) => [l.key, l.from, l.to, l.go]), sc.trunks.map((x) => [x.end, x.side, x.lines.map((l) => l.key)]),
      sc.tags.map((x) => [x.lines, x.names.map((n) => [n.key, m.name(n.key)])]), [...sc.items].map(([id, x]) => [id, x.col, x.of, m.card(id), m.disc(id), m.rise(id)]), m.wide, m.far, m.view, m.top, [...more], most === Infinity ? 0 : most]);
    const key = `${m.center} ${what}`, was = this.kept.get(key);
    if (was) {
      this.kept.delete(key);
      this.kept.set(key, was);
      for (const [row, n] of was.more) more.set(row, n);
      const lines = new Map(sc.lines.map((l) => [l.key, l]));
      return { ...was.plan, strokes: was.plan.strokes.map((x) => ({ ...x, line: lines.get(x.line.key)! })) };
    }
    const plan = lie(sc, m, more, most), it = { plan, more: new Map(more) };
    for (const k of [key, `${plan.center} ${what}`]) this.kept.set(k, it); // (with its middle told to stay where it is, it comes out the same)
    for (const k of this.kept.keys()) { if (this.kept.size <= 40) break; this.kept.delete(k); }
    return plan;
  }
}
/** more: what is added to the way above a row; tight: the rows where a name found no place. brief: when names on the way down find none, it ends there: all of it moves then. */
function once({ rows, items, heads, lines, tags, trunks, forks }: Scene, m: Manner, more: Map<number, number>, brief = false): { plan?: FlowPlan; tight: Set<number> } {
  const boxes = new Map<string, Box>(), tight = new Set<number>(), box = (id: string) => boxes.get(id)!, item = (id: string) => items.get(id)!, disc = (id: string) => m.disc(id);
  const of = new Map<number, typeof heads>();
  for (const x of heads) of.set(x.row, [...(of.get(x.row) ?? []), x]);
  /** Of a card: its left edge with the disc that stands out there. */
  const left = (id: string) => box(id).x - (disc(id)?.out ?? 0), right = (id: string) => box(id).x + box(id).w;
  const pile = (t: Tag): Size => t.names.reduce((s, n, i) => { const { w, h } = m.name(n.key); return { w: Math.max(s.w, w), h: s.h + h + (i ? PILE : 0) }; }, { w: 0, h: 0 });

  // ---- the rows ----
  /** An arc leaves a card at its side; one that stands behind others in its row is left under the row, and met over it. */
  const outer = (id: string, side: -1 | 1) => { const x = item(id); return x.of === 1 || x.col === (side < 0 ? 0 : x.of - 1); };
  const under = new Map<number, number>(), over = new Map<number, number>(), add = (to: Map<number, number>, row: number) => { const n = to.get(row) ?? 0; to.set(row, n + 1); return n; };
  /** Of lines that leave as one the one that stands for them there. */
  const first = (l: Line) => forks.find((all) => all.includes(l))?.[0] ?? l, gone = new Map<Line, number>();
  const round_ = lines.filter((l) => l.go !== "down").map((l) => {
    const side = sideOf(items, l), from = outer(l.from, side) ? undefined : gone.get(first(l)) ?? add(under, item(l.from).row), to = outer(l.to, side) ? undefined : add(over, item(l.to).row);
    if (from !== undefined) gone.set(first(l), from);
    return { l, side, from, to };
  });
  /** So far those lie apart that go under a row or over it: with their names on them, where many share a way. */
  const lane = trunks.length ? 36 : 16;
  let y = TOP + (m.top ? m.top.h + 14 : 0);
  const headAt = new Map<string, Spot>(), low: number[] = [];
  const lastRow = (x: (typeof heads)[number]) => Math.max(...x.steps.map((id) => item(id).row));
  /** So far the ground of a stage reaches under its last step: what ends there inside of it lies on it. */
  const under_ = (x: (typeof heads)[number]) => ZONE.under + (Math.max(...heads.filter((o) => lastRow(o) === lastRow(x) && o.deep >= x.deep).map((o) => o.deep)) - x.deep) * ZONE.more;
  /** ... of all that end in this row. */
  const ends_ = (row: number) => Math.max(0, ...heads.filter((x) => lastRow(x) === row).map(under_));
  rows.forEach((ids, i) => {
    const own = of.get(i) ?? [], sizes = own.map((x) => m.head(x.stage.name)), high = sizes.reduce((h, x) => h + x.h + HEAD, 0);
    if (i) {
      const between = tags.filter((t) => t.lines.some((k) => { const l = lines.find((x) => x.key === k)!; return l.go === "down" && item(l.to).row === i; })).map((t) => pile(t).h + (t.lines.length > 1 ? 52 : 19));
      // between two grounds, or a ground and a step past it, a name has its own place
      const past = ends_(i - 1), apart = past || own.length ? past + (own.length ? ZONE.over - STAGE : 0) + 2 * EDGE : 0;
      // small cards stand closer together than large ones
      const high_ = (k: number) => Math.max(...rows[k].map((id) => m.card(id).h));
      y += Math.max(Math.min(GAP, NEAR + (high_(i - 1) + high_(i)) * 0.1), ...between, ...between.map((h) => (apart ? h - 19 + apart : 0))) + (own.length ? STAGE : 0) + ((under.get(i - 1) ?? 0) + (over.get(i) ?? 0)) * lane + Math.max(0, ...ids.map(m.rise)) * 0.6 + (more.get(i) ?? 0);
      if (own.length) y += high;
    }
    if (own.length) { let at = y - high; for (const [k, x] of own.entries()) { headAt.set(x.stage.name, { x: 0, y: at }); at += sizes[k].h + HEAD; } }
    const size = ids.map(m.card), whole = size.reduce((w, x, k) => w + x.w + (k ? APART + (disc(ids[k])?.out ?? 0) : 0), 0);
    let x = -whole / 2;
    ids.forEach((id, k) => { x += k ? APART + (disc(id)?.out ?? 0) : 0; boxes.set(id, { x, y, ...size[k] }); x += size[k].w; });
    y += Math.max(...size.map((x) => x.h));
    low.push(y);
  });

  const cards = [...boxes].map(([id, b]) => ({ id, x: left(id), y: b.y - m.rise(id), w: right(id) - left(id), h: b.h + m.rise(id) })), taken: Box[] = [], ways: { l: Line; side: number; x: number; way: Piece[]; points: Spot[]; reach: Box; high: number; low: number; ends: End[] }[] = [];
  const middle = (x: number, y: number, s: Size): Box => ({ x: x - s.w / 2, y: y - s.h / 2, ...s });
  const names = new Map<string, Spot>();
  const settle = (t: Tag, b: Box) => { let top = b.y; for (const n of t.names) { const s = m.name(n.key); names.set(n.key, { x: b.x + b.w / 2, y: top + s.h / 2 }); taken.push({ x: b.x + (b.w - s.w) / 2, y: top, ...s }); top += s.h + PILE; } };

  // ---- down: ribbons ----
  for (const l of lines) if (l.go === "down") {
    const a = box(l.from), b = box(l.to), i = item(l.to).row, twins = lines.filter((x) => x.go === "down" && x.from === l.from && x.to === l.to), k = twins.indexOf(l);
    // one under another they do not hang straight: it would look like a rod
    const swing = item(l.from).of === 1 && item(l.to).of === 1 ? (i % 2 ? 1 : -1) * Math.min(24, a.w * 0.06) : 0;
    const from = { x: a.x + a.w / 2 + swing + k * 46, y: a.y + a.h }, to = { x: b.x + b.w / 2 - swing + k * 46, y: b.y }, under = { x: from.x, y: low[item(l.from).row] };
    let way = [wire(from, to)];
    // beside a higher step it goes straight on till that one has ended too
    if (under.y > from.y + 1 && along(way).some((p) => cards.some((c) => c.id !== l.from && c.id !== l.to && inside(p, c, 10)))) way = [straight(from, under), wire(under, to)];
    const points = along(way);
    ways.push({ l, side: 0, x: 0, way, points, reach: reachOf(points), high: from.y, low: to.y, ends: [] });
  }
  const wayOf = (key: string) => ways.find((w) => w.l.key === key)!;
  /** The upper and the lower edges of the grounds. */
  const edges = heads.map((x) => ({ x, up: headAt.get(x.stage.name)!.y - ZONE.over, down: low[lastRow(x)] + under_(x) }));
  const across = (b: Box) => edges.some(({ up, down }) => [up, down].some((y) => b.y - 4 < y && y < b.y + b.h + 4));
  const crosses = (w: (typeof ways)[number], b: Box, by: number) => touch(w.reach, b, by) && w.points.some((p) => inside(p, b, by));
  const crossed = (b: Box, by: number, own?: string[]) => ways.some((w) => !own?.includes(w.l.key) && crosses(w, b, by));
  const free = (b: Box, own?: string[]) => !across(b) && !cards.some((c) => touch(b, c, 7)) && !taken.some((t) => touch(b, t, 5)) && !crossed(b, 5, own);
  for (const t of tags) {
    const mine = t.lines.map(wayOf);
    if (mine.some((w) => !w)) continue;
    const s = pile(t), n = mine.length, spots: Box[] = [];
    if (n > 1) { // between them, there where they stand apart
      const ends = mine.map((w) => w.way.at(-1)!), mid = (k: 0 | 3) => ends.reduce((x, e) => x + e[k].x, 0) / n, fork = mine.every((w) => w.l.from === mine[0].l.from), y0 = ends[0][0].y, y1 = ends[0][3].y;
      for (const k of [0, 6, 12, 18, 24]) spots.push(fork ? middle(mid(3), y1 - s.h / 2 - 10 - k, s) : middle(mid(0), y0 + s.h / 2 + 10 + k, s));
    }
    // out of a ground, or into one: the name stands between them
    const out = n > 1 ? [] : edges.filter(({ x }) => x.steps.includes(mine[0].l.from) && !x.steps.includes(mine[0].l.to)), into = n > 1 ? [] : edges.filter(({ x }) => x.steps.includes(mine[0].l.to) && !x.steps.includes(mine[0].l.from));
    const halfway = out.length || into.length ? (Math.max(mine[0].high, ...out.map((e) => e.down)) + Math.min(mine[0].low, ...into.map((e) => e.up))) / 2 : undefined;
    const ks = halfway === undefined ? [] : [Array.from({ length: 41 }, (_, i) => i / 40).reduce((a, b) => (Math.abs(at(mine[0].way.at(-1)!, b).y - halfway) < Math.abs(at(mine[0].way.at(-1)!, a).y - halfway) ? b : a))];
    for (const w of mine) for (const k of [...ks, 0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) for (const side of n > 1 || item(w.l.from).of > 1 || item(w.l.to).of > 1 ? [Math.sign(w.way[0][0].x + w.way.at(-1)![3].x) || 1, -(Math.sign(w.way[0][0].x + w.way.at(-1)![3].x) || 1)] : [1, -1]) {
      const p = at(w.way.at(-1)!, k), near = w.points.filter((q) => Math.abs(q.y - p.y) < s.h / 2 + 4).map((q) => q.x), x = side > 0 ? Math.max(p.x, ...near) + BESIDE + s.w / 2 : Math.min(p.x, ...near) - BESIDE - s.w / 2;
      spots.push(middle(x, k === ks[0] ? halfway! : p.y, s));
    }
    const good = spots.find((b) => free(b));
    if (!good) tight.add(item(mine[0].l.to).row);
    settle(t, good ?? spots.find((b) => !cards.some((c) => touch(b, c, 3))) ?? spots[0]);
  }

  if (brief && tight.size) return { tight };

  // ---- aside: what comes back, and what goes past other rows ----
  const far = (l: Line) => Math.abs(item(l.from).row - item(l.to).row), trunkOf = (l: Line) => trunks.find((t) => t.lines.includes(l)), farthest = (t: Trunk) => t.lines.reduce((a, b) => (far(b) > far(a) ? b : a));
  /** What meets a card at its side; t: a way that many share. */
  interface Port { l: Line; end: boolean; t?: Trunk }
  const ports = new Map<string, Port[]>();
  // along a card's side from above: what goes up from it, the near one first, then what comes into it from below, the farthest first: so they do not cross
  const rank = ({ l, end }: Port, id: string) => { const there = item(end ? l.from : l.to).row - item(id).row; return there < 0 || (there === 0 && !end) ? -1000 + Math.abs(there) : 1000 - there; };
  for (const { l, side, from, to } of round_) for (const end of [false, true]) {
    if ((end ? to : from) !== undefined) continue;
    if (!end && first(l) !== l) continue;
    const t = trunkOf(l), hub = t?.end === end, key = `${end ? l.to : l.from} ${side}`;
    if (!hub || farthest(t!) === l) ports.set(key, [...(ports.get(key) ?? []), { l, end, ...(hub ? { t } : {}) }]);
  }
  for (const [key, list] of ports) { const id = key.slice(0, key.lastIndexOf(" ")); list.sort((a, b) => rank(a, id) - rank(b, id)); }
  /** Where a line meets the side of a card: at the disc, or at the edge above and below it. */
  const port = (l: Line, id: string, side: -1 | 1, end: boolean): Spot => {
    const t = trunkOf(l), list = ports.get(`${id} ${side}`)!, k = list.findIndex((x) => x.end === end && (x.l === (end ? l : first(l)) || (!!t && x.t === t))), b = box(id), d = side < 0 ? disc(id) : undefined, mid = d?.y ?? Math.min(b.h / 2, 60), high = Math.min(b.h, mid * 2);
    const step = list.filter((x) => !x.end).length > 1 ? Math.min(38, (high - 16) / (list.length - 1)) : Math.min(30, (high - 20) / list.length), dy = (k - (list.length - 1) / 2) * step, space = end ? 7 : 1;
    const out = d && Math.abs(dy) < d.r ? Math.max(0, Math.sqrt(d.r ** 2 - dy ** 2) - d.r + d.out) : 0;
    return { x: side < 0 ? b.x - out - space : b.x + b.w + space, y: b.y + mid + dy };
  };
  /** A line at the side with both its ends, and what leads there under or over a row where its card stands behind others. */
  const asides = round_.map(({ l, side, from, to }) => {
    const a = box(l.from), b = box(l.to), ra = item(l.from).row, rb = item(l.to).row;
    const edge = (row: number) => (side < 0 ? Math.min(...rows[row].map(left)) : Math.max(...rows[row].map(right)));
    // (behind others in its row: under it to the row's edge, and over it from there)
    const y0 = from === undefined ? 0 : low[ra] + 18 + from * lane, y1 = to === undefined ? 0 : box(rows[rb][0]).y - 20 - to * lane, ax = side < 0 ? a.x + 44 : a.x + a.w - 44, bx = side < 0 ? b.x + 44 : b.x + b.w - 44;
    const p0 = from === undefined ? port(l, l.from, side, false) : { x: edge(ra), y: y0 }, p1 = to === undefined ? port(l, l.to, side, true) : { x: edge(rb), y: y1 };
    /** From a card's edge at x round the corner to y, so wide as there is room. */
    const round = (x: number, edge: number, y: number): [Spot, Piece[]] => { const r = Math.min(BRANCH, Math.abs(y - edge)), to = Math.sign(y - edge), out = { x: x + side * r, y }, c = { x, y: y - to * r }; return [out, [...(Math.abs(c.y - edge) > 1 ? [straight({ x, y: edge }, c)] : []), [c, { x, y: c.y + to * r * ROUND }, { x: out.x - side * r * ROUND, y }, out]]]; };
    const [out, under_] = round(ax, a.y + a.h, y0), [into, over_] = round(bx, b.y - 6, y1);
    const lead: Piece[] = from === undefined ? [] : [...under_, straight(out, p0)];
    const tail: Piece[] = to === undefined ? [] : [straight(p1, into), ...over_.map(([p, q, r, t]): Piece => [t, r, q, p]).reverse()];
    const down = Math.sign(p1.y - p0.y), none = { x: 0, y: 0 }, ends: End[] = [{ id: from === undefined ? l.from : "", p: p0, to: down, bend: none }, { id: to === undefined ? l.to : "", p: p1, to: -down, bend: none }];
    return { l, side, lead, tail, ends };
  });
  type Aside = (typeof asides)[number];
  const names_: { t: Tag; b: Box; side: number }[] = [];
  // the name lies on its line close to the step that gives: there each line is still alone
  for (const { l, side, ends: [{ p }] } of asides) {
    const tag = tags.find((x) => x.lines.includes(l.key));
    if (!tag || names.has(tag.names[0].key)) continue;
    const s = pile(tag), b = { x: side < 0 ? p.x - 12 - s.w : p.x + 12, y: p.y - s.h / 2, ...s };
    if (taken.some((x) => touch(b, x, 1))) continue;
    settle(tag, b);
    names_.push({ t: tag, b, side });
  }
  /** A line alone, or all that share a way: they turn aside at the same place. */
  const together: { all: Aside[]; t?: Trunk }[] = [...trunks.map((t) => ({ t, all: asides.filter((x) => t.lines.includes(x.l)) })), ...asides.filter((x) => !trunkOf(x.l)).map((x) => ({ all: [x] }))];
  for (const { all, t } of together.sort((a, b) => Math.max(...a.all.map((x) => far(x.l))) - Math.max(...b.all.map((x) => far(x.l))))) {
    const { side } = all[0], every = all.flatMap((x) => x.ends.map((e) => e.p)), span = [Math.min(...every.map((p) => p.y)), Math.max(...every.map((p) => p.y))], tall = span[1] - span[0];
    const begin = side < 0 ? Math.min(...every.map((p) => p.x)) : Math.max(...every.map((p) => p.x)), outward = (a: number, b: number) => (side < 0 ? Math.min(a, b) : Math.max(a, b));
    /** A shorter one that meets the same card and turns the same way: this one goes close round it, about the very same middle, so the two stay side by side all along. */
    const inner = new Map(all.flatMap((a) => a.ends).map((e) => [e, ways.filter((w) => e.id && w.side === side).flatMap((w) => w.ends.filter((o) => o.id === e.id && o.to === e.to && (o.p.y - e.p.y) * e.to > 0).map((o) => ({ ...o, x: w.x }))).sort((o, q) => (o.x - q.x) * side).at(-1)]));
    const within = (e: End) => inner.get(e);
    const about = (e: End, x: number): Bend | undefined => { const o = within(e), wide = o ? Math.abs(x - o.x) : 0, high = o ? Math.abs(e.p.y - o.p.y) : 0; return o && wide < high + 14 ? { x: o.bend.x + wide, y: o.bend.y + high } : undefined; };
    const least = Math.min(...all.map((x) => Math.abs(x.ends[1].p.y - x.ends[0].p.y))), at = t?.end ? 1 : 0;
    const turn = (x: number, radius: number) => {
      if (t) { // the hub's bend is one for all, the branches' are small
        const hub = all[0].ends[at], branch = Math.min(BRANCH, least / 2), wide = Math.abs(x - hub.p.x), r = Math.min(wide, radius, least - branch), o = about(hub, x), bend = o && o.y <= least - branch ? { x: Math.min(wide, o.x), y: o.y } : { x: r, y: r };
        for (const { ends } of all) { const e = ends[1 - at], room = Math.abs(ends[1].p.y - ends[0].p.y) - bend.y, c = Math.min(branch, Math.abs(x - e.p.x)), o = about(e, x); ends[at].bend = bend; e.bend = o && o.y <= room ? o : { x: c, y: c }; }
        return;
      }
      const { ends } = all[0], held = ends.map((e) => about(e, x)), other = held.find(Boolean), first = other && radius === ARC.bends[0] ? Math.min(other.x, other.y) : radius;
      const own = names_.find((n) => n.t.lines.includes(all[0].l.key))?.b, clear = own ? Math.abs(x - (side < 0 ? own.x : own.x + own.w)) + 8 : Infinity; // (it comes out of its name at the end, not at a corner)
      for (const [i, e] of ends.entries()) { const wide = Math.abs(x - e.p.x), r = Math.min(wide, first, i ? Math.max(tall / 2, Math.min(first, tall - clear)) : Math.min(tall / 2, clear)); e.bend = held[i] ? { x: Math.min(wide, held[i]!.x), y: held[i]!.y } : { x: r, y: r }; }
      const sum = ends[0].bend.y + ends[1].bend.y;
      if (sum > tall) for (const e of ends) e.bend = { x: e.bend.x, y: (e.bend.y * tall) / sum };
    };
    /** So far from another one as their ends lie apart, where both meet one card: the bends round one middle are of a circle then. */
    const apart = (w: { ends: End[] }) => { const both = all.flatMap((a) => a.ends).flatMap((e) => w.ends.filter((o) => e.id && o.id === e.id && o.to === e.to && (o.p.y - e.p.y) * e.to > 0).map((o) => Math.abs(o.p.y - e.p.y))); return both.length ? Math.max(16, Math.min(40, ...both)) : ARC.apart; };
    let x = begin + side * (t || all[0].ends.some(within) ? ARC.least : Math.min(ARC.most, ARC.least + Math.min(ARC.tall, tall) * m.far));
    /** Outside of the names that lie beside it from high to low. */
    const clearOf = (high: number, low: number) => names_.filter((n) => n.side === side && n.b.y < low && n.b.y + n.b.h > high).map((n) => (side < 0 ? n.b.x : n.b.x + n.b.w) + side * (t || !m.wide ? BRANCH : CLEAR));
    for (const at of clearOf(span[0], span[1])) x = outward(x, at);
    // those that will go round this one at the same card need their room too: this one goes out as far, and they stay side by side
    if (!t) for (const e of all[0].ends) for (const o of asides) for (const q of o.ends) if (e.id && o.l !== all[0].l && o.side === side && !trunkOf(o.l) && !ways.some((w) => w.l === o.l) && q.id === e.id && q.to === e.to && (e.p.y - q.p.y) * e.to > 0)
      for (const at of clearOf(Math.min(o.ends[0].p.y, o.ends[1].p.y), Math.max(o.ends[0].p.y, o.ends[1].p.y))) { const to = at - side * Math.abs(e.p.y - q.p.y); if ((to - x) * side > 0 && (to - x) * side < 90) x = to; }
    // (outside of the shorter ones it passes: they do not cross then)
    for (const w of ways) if (w.side === side && Math.min(span[1], w.low) - Math.max(span[0], w.high) > 8) x = outward(x, w.x + side * apart(w));
    // the nearest way that touches nothing; where there is none (it leaves its card between two names), the nearest that does not touch much more than others:
    // it goes farther only for a much cleaner one, for all that lie around it have to go out with it
    let made: Piece[][] = [], best: { hits: number; x: number; bend: number } | undefined;
    const go = (x: number, bend: number) => { turn(x, bend); made = all.map(({ ends: [a, b] }) => arc(a.p, b.p, x, a.bend, b.bend)); };
    // (only what lies where any of the tries can come: from the cards out to the last of them, no farther up or down than its ends and a branch's bend)
    const field = reachOf([...every, { x: x + side * TRIES * 8, y: every[0].y }]), cards_ = cards.filter((c) => touch(c, field, BRANCH + 13)), taken_ = taken.filter((b) => touch(b, field, BRANCH + 13));
    const others = all.map(({ l }) => {
      const own = names_.find((n) => n.t.lines.includes(l.key))?.t.names.map((n) => names.get(n.key)!) ?? [];
      return { cards: cards_.filter((c) => c.id !== l.from && c.id !== l.to), said: taken_.filter((b) => !own.some((n) => inside(n, b, 0))) };
    });
    find: for (let k = 0, to = x; k < TRIES && (k < NEAR_TRIES || best!.hits >= 10); k++, to += side * 8) for (const bend of ARC.bends) {
      go(to, bend);
      const most: number = !best ? Infinity : k && best.x !== to ? best.hits * 0.6 : best.hits;
      let hits = 0;
      for (let i = 0; i < others.length && hits < most; i++) {
        hits += hitsOf(made[i], others[i].cards, 12, (most - hits) / 10) * 10;
        if (hits < most) hits += hitsOf(made[i], others[i].said, 6, most - hits);
      }
      if (hits < most) best = { hits, x: to, bend };
      if (!hits) break find;
    }
    go((x = best!.x), best!.bend);
    for (const [i, { l, lead, tail, ends }] of all.entries()) {
      const way = [...lead, ...made[i], ...tail], points = along(way);
      ways.push({ l, side, x, way, points, reach: reachOf(points), high: Math.min(ends[0].p.y, ends[1].p.y), low: Math.max(ends[0].p.y, ends[1].p.y), ends });
    }
  }
  for (const t of tags) {
    const w = wayOf(t.lines[0]);
    if (!w.side || names.has(t.names[0].key)) continue;
    const s = pile(t), main = w.points, n = main.length, spots = Array.from({ length: 33 }, (_, i) => 0.5 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.022).map((k) => main[Math.round(k * (n - 1))]).map((p) => middle(p.x, p.y, s));
    // on its line; where that would lie on another one, close beside it, towards the steps first
    const aside = (to: number) => spots.map((b) => ({ ...b, x: b.x + to * (s.w / 2 + BESIDE) })), good = [...spots, ...aside(-w.side), ...aside(w.side)].find((b) => free(b, t.lines)) ?? undefined;
    if (!good) tight.add(Math.max(item(w.l.from).row, item(w.l.to).row));
    settle(t, good ?? spots.find((b) => !cards.some((c) => touch(b, c, 3)) && !taken.some((x) => touch(b, x, 2))) ?? spots[0]);
  }

  // ---- the ground of the stages: as wide as the frame allows, one that lies in another a little less; wider only for what lies on it itself ----
  const zones = new Map<string, Box>();
  const grounds = heads.map((x) => {
    const own = new Set(x.steps), mine = ways.filter((w) => own.has(w.l.from) && own.has(w.l.to)), head = headAt.get(x.stage.name)!, last = x.steps.at(-1)!;
    const said = tags.filter((t) => t.lines.every((key) => mine.some((w) => w.l.key === key))).flatMap((t) => t.names.map((n) => { const s = m.name(n.key), p = names.get(n.key)!; return { x: p.x - s.w / 2, y: p.y - s.h / 2, ...s }; }));
    const all = [...cards.filter((c) => own.has(c.id)), ...said], dots = mine.flatMap((w) => w.points), inner = Math.max(...heads.filter((y) => y.steps.includes(last) && y.deep >= x.deep).map((y) => y.deep)) - x.deep;
    return { x, y0: head.y - ZONE.over, y1: Math.max(...all.map((b) => b.y + b.h), ...dots.map((p) => p.y)) + ZONE.under + inner * ZONE.more, x0: Math.min(...all.map((b) => b.x), ...dots.map((p) => p.x)), x1: Math.max(...all.map((b) => b.x + b.w), ...dots.map((p) => p.x)) };
  });
  const room = Math.max(0, m.view / 2 - PAD), from = new Map<string, number>();
  for (const { x, y0, y1, x0, x1 } of [...grounds].sort((a, b) => b.x.deep - a.x.deep)) {
    const inner = grounds.filter((g) => g.x.deep === x.deep + 1 && g.x.steps.every((id) => x.steps.includes(id))).map((g) => zones.get(g.x.stage.name)!);
    const g0 = Math.min(x.deep * ZONE.more - Math.min(GROUND.left, room), x0 - ZONE.left, ...inner.map((b) => b.x - ZONE.more)), g1 = Math.max(Math.min(GROUND.right, room) - x.deep * ZONE.aside, x1 + ZONE.right, ...inner.map((b) => b.x + b.w + ZONE.aside));
    from.set(x.stage.name, g0);
    zones.set(x.stage.name, { x: g0, y: y0, w: g1 - g0, h: y1 - y0 });
  }
  for (const { x } of grounds) {
    const spot = headAt.get(x.stage.name)!, s = m.head(x.stage.name);
    // (what comes back from below may pass there)
    // and where no place is free, the one where the least lies under it, a line sooner than the name of a parcel
    const x0 = from.get(x.stage.name)! + ZONE.left, best = { hits: Infinity, x: x0 };
    for (let k = 0; k < 40 && best.hits; k++) {
      const b = { ...spot, ...s, x: x0 + k * 12 }, hits = taken.filter((o) => touch(o, b, 4)).length * 10 + ways.filter((w) => crosses(w, b, 6)).length;
      if (hits < best.hits) Object.assign(best, { hits, x: b.x });
    }
    spot.x = best.x;
  }

  // ---- everything into its place ----
  const every = [...cards, ...taken, ...zones.values()], dots = ways.flatMap((w) => w.points);
  let x0 = Math.min(...every.map((b) => b.x), ...dots.map((p) => p.x - 4)), x1 = Math.max(...every.map((b) => b.x + b.w), ...dots.map((p) => p.x + 4));
  const need = x1 - x0 + 2 * PAD, w = Math.max(need, m.view), dx = need >= m.view ? PAD - x0 : Math.min(w - PAD - x1, Math.max(PAD - x0, m.center ?? w / 2));
  for (const p of [...headAt.values(), ...zones.values()]) p.x += dx;
  for (const p of names.values()) p.x += dx;
  for (const b of boxes.values()) b.x += dx;
  const strokes = ways.map(({ l, side, way }): Stroke => {
    const a = way[0][0], [, , c, b] = way.at(-1)!;
    const shared = trunkOf(l)?.end;
    return { line: l, d: draw(shared ? way.map(([p, q, r, t]): Piece => [t, r, q, p]).reverse() : way, dx), ...(shared ? { run: draw(way, dx) } : {}), from: { x: a.x + dx, y: a.y }, to: { x: b.x + dx, y: b.y }, ...(side ? { tip: { x: b.x + dx, y: b.y, turn: (Math.atan2(b.y - c.y, b.x - c.x) * 180) / Math.PI } } : {}) };
  });
  return { tight, plan: { w, h: y + LAST, center: dx, boxes, strokes, names, heads: headAt, zones, top: { x: Math.min(...rows[0].map(left)), y: TOP } } };
}
