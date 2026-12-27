// Where a scheme's parts stand in the Workflow frame, in pixels. The squares stand in a column, everything goes down; an arrow to the
// next square runs straight, one past other squares takes a lane at their right and comes into its square from above (the square is
// made that wide), one that leads back takes a lane at the left, the shorter the closer. Two steps: across() gives the widths, the
// frame measures how high the parts are at them, down() gives the rest. Plain numbers, nothing is drawn here.
import type { FlowArrow, FlowScheme } from "../../flowTypes.js";

/** past: what comes by it went past a full valve of a stage. */
export type Way = FlowArrow & { past?: true };
type Laid = Omit<FlowScheme, "arrows"> & { arrows: Way[] };

export interface Spot { x: number; y: number }
export interface Box extends Spot { w: number; h: number }
/** A line: the arrows it stands for; tip: where its head points (down, up, or right into a square's side); joint: it branches off there. */
export interface FlowLine { ids: string[]; parcel: string; d: string; tip?: Spot & { right?: true; up?: true }; joint?: Spot; dash?: true }
/** A line at the left: up from its square to those above it, or down from a valve. */
interface Left { key: string; parcel: string; ids: string[]; from: number; to: number[]; lane: number; x: number; lo: number; hi: number; valve?: string; then?: string }
interface Right { a: Way; from: number; to: number; joint: boolean; x: number }
export interface Across {
  rows: string[]; width: number; left: number; center: number; block: { x: number; w: number };
  widths: Map<string, number>; mids: Map<number, Way[]>; rights: Right[]; lefts: Left[];
  /** Straight down beside the line in the middle: the ways past the valves of a stage into the next one. */
  sides: { a: Way; from: number; x: number }[];
}
export interface FlowPlan {
  w: number; h: number; block: Box; boxes: Map<string, Box>; lines: FlowLine[];
  /** The middles of the parcels' names, by the first arrow of the line ("<id>!": the valve's other way), and of the valves. */
  labels: Map<string, Spot>; valves: Map<string, Spot>;
}

const PAD = 14, INNER = 20, WIDTH = 300, WIDER = 430, PILL = 340;
/** A square that is open for the user. */
export const OPEN_WIDE = WIDTH + 130;
const LANE = 64, TOP = 12, JOINT = 13, TIP = 11, GAP = 78, VALVE = 25, ROUND = 14;

/** How else a scheme may be laid out. edge: inside of a stage, it begins and ends at the edges of that; frame: every square is so wide, the line
 *  down goes through it there. */
export interface Manner { edge?: boolean; frame?: { w: number; c: number } }

/** The squares from top to bottom: each after all that lead down to it, else as they are written. */
export function flowOrder(s: Laid): string[] {
  const left = s.squares.map((q) => q.id), out: string[] = [];
  const into = new Map(left.map((id) => [id, new Set(s.arrows.flatMap((a) => (a.back ? [] : [...(a.to === id ? [a.from] : []), ...(a.then === id ? [a.from] : [])])).filter((f) => f !== "start" && f !== id))]));
  while (left.length) {
    const i = Math.max(0, left.findIndex((id) => [...into.get(id)!].every((f) => out.includes(f))));
    out.push(...left.splice(i, 1));
  }
  return out;
}

/** labelW: how wide a name is, by its key; wide: how wide a square has to be at least (one that is open for the user, one with a scheme inside). */
export function across(s: Laid, avail: number, labelW: (key: string) => number, wide: (id: string) => number, { edge, frame }: Manner = {}): Across {
  const base = frame?.w ?? WIDTH, mid = frame?.c ?? WIDTH / 2;
  const rows = ["start", ...flowOrder(s), "end"], row = (id: string) => rows.indexOf(id);
  const mids = new Map<number, Way[]>(), rights: Right[] = [], lefts: Left[] = [], sides: Across["sides"] = [];
  for (const a of s.arrows) {
    const from = row(a.from), to = row(a.to);
    if (to === from + 1 && frame && a.past && from > 0 && to < rows.length - 1) sides.push({ a, from, x: 0 });
    else if (to === from + 1) mids.set(from, [...(mids.get(from) ?? []), a]);
    else if (to > from && !a.rounds) rights.push({ a, from, to, joint: false, x: 0 });
    else {
      const has = a.rounds ? undefined : lefts.find((l) => !l.valve && !l.then && l.from === from && l.parcel === a.parcel && (l.to[0] <= from) === (to <= from));
      if (has) { has.ids.push(a.id); has.to.push(to); } else lefts.push({ key: a.id, parcel: a.parcel, ids: [a.id], from, to: [to], lane: 0, x: 0, lo: 0, hi: 0, ...(a.rounds ? { valve: a.id } : {}) });
    }
    if (a.rounds && a.then) lefts.push({ key: `${a.id}!`, parcel: a.parcel, ids: [`${a.id}!`], from, to: [row(a.then)], lane: 0, x: 0, lo: 0, hi: 0, then: a.id });
  }
  for (const r of rights) r.joint = !!mids.get(r.from)?.some((a) => a.parcel === r.a.parcel);

  // the lanes at the left: what they take of the height, in rows; a valve's other way stands outside of the valve
  for (const l of lefts) {
    const parent = l.then ? lefts.find((x) => x.valve === l.then) : undefined, far = l.to.reduce((a, b) => (Math.abs(b - l.from) > Math.abs(a - l.from) ? b : a));
    const at = !l.then ? l.from : parent ? l.from - 0.6 : l.from + 0.5; // where it begins: its square's side, or the valve near it
    [l.lo, l.hi] = far <= at ? [far + 0.6, l.then ? at : l.from + 0.4] : [l.then ? at : l.from + 0.6, far + 0.4];
    if (far === l.from) [l.lo, l.hi] = [far + 0.4, far + 0.6];
  }
  const len = (l: Left): number => { const p = l.then ? lefts.find((x) => x.valve === l.then) : undefined; return Math.max(l.hi - l.lo, p ? len(p) + 0.01 : 0); };
  const done: Left[] = [];
  for (const l of [...lefts].sort((a, b) => len(a) - len(b))) {
    const p = l.then ? done.find((x) => x.valve === l.then) : undefined;
    for (l.lane = p ? p.lane + 1 : 0; done.some((x) => x.lane === l.lane && x.lo < l.hi && l.lo < x.hi); l.lane++);
    done.push(l);
  }
  const lanes = lefts.length ? Math.max(...lefts.map((l) => l.lane)) + 1 : 0;
  const half = (key: string) => labelW(key) / 2, first = Math.max(VALVE + 16, ...lefts.filter((l) => l.lane === 0).map((l) => half(l.key) + 12));
  const last = Math.max(16, ...lefts.filter((l) => l.lane === lanes - 1).map((l) => half(l.key)));
  // there is place for the names beside the line from the start
  const left = PAD + Math.max(INNER + (lanes ? first + (lanes - 1) * LANE + last : 0), edge ? 0 : 250 - mid);
  for (const l of lefts) l.x = left - first - l.lane * LANE;

  // the lanes at the right, from the upper target to the lower
  const right = new Map(rows.map((id) => [id, Math.max(base, wide(id))]));
  right.set("start", mid + PILL / 2);
  right.set("end", mid + PILL / 2);
  for (const to of rows.keys()) {
    let x = 0;
    for (const r of rights.filter((q) => q.to === to).sort((a, b) => b.from - a.from)) {
      const past = rows.slice(r.from + (r.joint ? 1 : 0), to).filter((id) => id !== "start");
      r.x = Math.max(x, mid + 40, ...past.map((id) => right.get(id)!)) + half(r.a.id) + 12;
      x = r.x + half(r.a.id);
      right.set(rows[to], Math.max(right.get(rows[to])!, r.x + 28));
    }
  }
  const most = Math.max(edge ? 0 : mid + 240, ...right.values(), ...rights.map((r) => r.x + half(r.a.id)));
  const need = left + most + INNER + PAD, more = frame ? 0 : Math.min(WIDER - WIDTH, Math.max(0, avail - need)), width = need + more;
  for (const r of rights) r.x += left + more;
  const widths = new Map([...right].map(([id, w]) => [id, id === "start" || id === "end" ? w - (mid - PILL / 2) : w + more]));
  for (const id of ["start", "end"]) if (rights.some((r) => rows[r.to] === id)) widths.set(id, widths.get(id)! + more / 2);
  const center = left + mid + more / 2;
  for (const x of sides) { // at the right of the names in the middle, or at the left when the stages end before that
    const off = Math.max(0, ...(mids.get(x.from) ?? []).map((a) => half(a.id))) + 34 + half(x.a.id);
    x.x = mid + off + half(x.a.id) < base - 12 ? center + off : center - off;
  }
  return { rows, width, left, center, block: { x: PAD, w: width - 2 * PAD }, widths, mids, rights, lefts, sides };
}

/** A way through these points, its corners round. */
function way(...p: Spot[]): string {
  let d = `M${p[0].x},${p[0].y}`;
  for (let i = 1; i < p.length; i++) {
    const b = p[i], c = p[i + 1];
    if (!c) { d += `L${b.x},${b.y}`; break; }
    const a = p[i - 1], one = Math.hypot(b.x - a.x, b.y - a.y), two = Math.hypot(c.x - b.x, c.y - b.y), r = Math.min(ROUND, one / 2, two / 2);
    if (r < 1) { d += `L${b.x},${b.y}`; continue; }
    d += `L${b.x - ((b.x - a.x) / one) * r},${b.y - ((b.y - a.y) / one) * r}Q${b.x},${b.y} ${b.x + ((c.x - b.x) / two) * r},${b.y + ((c.y - b.y) / two) * r}`;
  }
  return d;
}

/** heights: of the squares, "start" and "end" at the widths across() gave, "head" - the block's header; label: a name's size. */
export function down(s: Laid, p: Across, heights: (id: string) => number, label: (key: string) => { w: number; h: number }, edge = false): FlowPlan {
  // where a name finds no place of its own the squares move apart, a little at a time
  const more = new Map<number, number>();
  for (let k = 0; ; k++) {
    const { plan, tight } = downOnce(p, heights, label, edge, new Map(more));
    if (!tight.size || k === 10) return plan;
    for (const i of tight) more.set(i, (more.get(i) ?? 0) + 22);
  }
}
/** more: what is added to the way between two squares, by the upper one; tight: where that is not enough for a name. */
function downOnce(p: Across, heights: (id: string) => number, label: (key: string) => { w: number; h: number }, edge: boolean, more: Map<number, number>): { plan: FlowPlan; tight: Set<number> } {
  const { rows, center } = p, end = rows.length - 1, H = (i: number) => heights(rows[i]);
  const stack = (i: number) => Math.max((p.mids.get(i) ?? []).reduce((h, a) => h + label(a.id).h + 7 + (a.rounds ? 2 * VALVE + 10 : 0), 0), ...p.sides.filter((x) => x.from === i).map((x) => label(x.a.id).h + 7));
  const joints = (i: number) => p.rights.filter((r) => r.from === i && r.joint);
  const head = heights("head"), tight = new Set<number>();

  // the lines at a square's left side, from above: those that go up from it, the inner lanes first; then those that go down, the outer
  // first - so they do not cross
  const farOf = (l: Left) => l.to.reduce((a, b) => (Math.abs(b - l.from) > Math.abs(a - l.from) ? b : a));
  const ports = (i: number) => p.lefts.flatMap((l) => [
    ...(l.from === i && !l.then ? [{ l, end: false, up: farOf(l) < i }] : []),
    ...(l.to.includes(i) ? [{ l, end: true, up: l.from <= i }] : []),
  ]).sort((a, b) => Number(b.up) - Number(a.up) || (a.up ? a.l.lane - b.l.lane : b.l.lane - a.l.lane));
  const own = new Map(more);
  const place = () => {
    const y: number[] = [edge ? 0 : TOP], boxes = new Map<string, Box>();
    let blockY = 0, blockEnd = 0;
    for (let i = 0; i <= end; i++) {
      const at = y[i] + H(i), extra = more.get(i) ?? 0;
      if (edge && i === 0) y[1] = stack(0) + joints(0).length * JOINT + 26 + extra;
      else if (edge && i === end - 1) y[end] = blockEnd = at + Math.max(30, 14 + stack(i) + 14 + joints(i).length * JOINT) + extra;
      else if (i === 0) { blockY = at + 16 + stack(0) + 8; y[1] = blockY + head + 14 + joints(0).length * JOINT + 24 + extra; }
      else if (i === end - 1) { blockEnd = at + Math.max(28, 18 + stack(i) + 10 + joints(i).length * JOINT) + extra; y[end] = blockEnd + 40; }
      else if (i < end) y[i + 1] = at + Math.max(GAP, 16 + joints(i).length * JOINT + stack(i) + 24) + extra;
      const pill = i === 0 || i === end;
      boxes.set(rows[i], { x: pill ? center - PILL / 2 : p.left, y: y[i], w: p.widths.get(rows[i])!, h: H(i) });
    }
    const port = (l: Left, i: number, isEnd: boolean) => {
      const all = ports(i), k = all.findIndex((x) => x.l === l && x.end === isEnd), b = boxes.get(rows[i])!;
      return b.y + (b.h * (k + 1)) / (all.length + 1);
    };
    return { boxes, blockY, blockEnd, port };
  };
  let at = place();
  // a valve and a name need their height between two squares
  for (const l of p.lefts) if (!l.then) {
    const far = farOf(l), room = Math.abs(at.port(l, l.from, false) - at.port(l, far, true));
    const need = label(l.key).h + 34 + (l.valve ? 2 * VALVE + 14 : 0), gap = Math.max(1, Math.min(l.from, far));
    if (room < need && far !== l.from) { more.set(gap, Math.max(more.get(gap) ?? 0, (own.get(gap) ?? 0) + need - room)); at = place(); }
  }

  const { boxes, port } = at, lines: FlowLine[] = [], labels = new Map<string, Spot>(), valves = new Map<string, Spot>(), taken: (Box & { of?: string })[] = [];
  const box = (i: number) => boxes.get(rows[i])!, bottom = (i: number) => box(i).y + box(i).h;
  /** Lies on something: another name, a valve, a line that is not its own (lines: these count too). */
  const hits = (b: Box, key: string, lines: boolean) => taken.some((t) => t.of !== key && (lines || !t.of) && t.x < b.x + b.w && b.x < t.x + t.w && t.y < b.y + b.h && b.y < t.y + t.h);
  const take = (x: number, y: number, w: number, h: number) => taken.push({ x: x - w / 2, y: y - h / 2, w, h });
  /** A piece of a line, straight across or straight down: only its own name may stand on it. */
  const line = (of: string, a: Spot, b: Spot) => taken.push({ of, x: Math.min(a.x, b.x) - 4, y: Math.min(a.y, b.y) - 4, w: Math.abs(a.x - b.x) + 8, h: Math.abs(a.y - b.y) + 8 });
  /** A name on a lane: as near to the wanted height as nothing lies; gap: the square after which there is to be more room, if there is none. */
  const name = (key: string, x: number, want: number, lo: number, hi: number, gap: number) => {
    const { w, h } = label(key), a = lo + h / 2 + 8, b = Math.max(a, hi - h / 2 - 8), from = Math.min(b, Math.max(a, want));
    const free = (lines: boolean) => {
      for (let k = 0; k < 160; k++) {
        const y = from + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 6;
        if (y >= a && y <= b && !hits({ x: x - w / 2 - 2, y: y - h / 2 - 3, w: w + 4, h: h + 6 }, key, lines)) return y;
      }
      return undefined;
    };
    let y = free(true);
    if (y === undefined) { tight.add(Math.max(1, Math.min(gap, end - 1))); y = free(false) ?? from; }
    labels.set(key, { x, y });
    take(x, y, w, h);
  };

  // straight down: the names one under another on the line
  for (const [i, list] of p.mids) {
    const y0 = bottom(i), y1 = box(i + 1).y - 3, room = i === 0 ? (edge ? y1 - TIP - joints(0).length * JOINT : at.blockY) - y0 : i === end - 1 ? at.blockEnd - y0 : y1 - TIP - y0 - joints(i).length * JOINT, off = i > 0 && i < end - 1 ? joints(i).length * JOINT : 0;
    let y = y0 + off + (room - stack(i)) / 2 + 3;
    for (const a of list) {
      const h = label(a.id).h;
      labels.set(a.id, { x: center, y: y + h / 2 });
      y += h + 7;
      if (a.rounds) { valves.set(a.id, { x: center, y: y + VALVE }); y += 2 * VALVE + 10; }
    }
    lines.push({ ids: list.map((a) => a.id), parcel: list.length === 1 ? list[0].parcel : "", d: way({ x: center, y: y0 + 2 }, { x: center, y: y1 - TIP + 2 }), tip: { x: center, y: y1 }, ...(list.every((a) => a.past) ? { dash: true as const } : {}) });
  }
  for (const { a, from, x } of p.sides) {
    const y0 = bottom(from), y1 = box(from + 1).y - 3;
    labels.set(a.id, { x, y: (y0 + y1 - TIP) / 2 });
    lines.push({ ids: [a.id], parcel: a.parcel, d: way({ x, y: y0 + 2 }, { x, y: y1 - TIP + 2 }), tip: { x, y: y1 }, dash: true });
  }
  // past other squares, at the right: of several from one square the outermost leaves it highest, so that they do not cross
  const aside = (r: Right) => { const all = p.rights.filter((x) => x.from === r.from && !x.joint).sort((a, b) => b.x - a.x); return (all.indexOf(r) + 1) / (all.length + 1); };
  for (const r of p.rights) {
    const k = joints(r.from).indexOf(r), b = box(r.from), y1 = box(r.to).y - 3, first = r.from === 0;
    const y0 = !r.joint ? b.y + b.h * aside(r) : first ? box(1).y - 26 - k * JOINT : bottom(r.from) + 12 + k * JOINT;
    lines.push({ ids: [r.a.id], parcel: r.a.parcel, d: way({ x: r.joint ? center : b.x + b.w + 3, y: y0 }, { x: r.x, y: y0 }, { x: r.x, y: y1 - TIP + 2 }), tip: { x: r.x, y: y1 },
      ...(r.joint ? { joint: { x: center, y: y0 } } : {}), ...(r.a.past ? { dash: true as const } : {}) });
    line(r.a.id, { x: r.joint ? center : b.x + b.w, y: y0 }, { x: r.x, y: y0 });
    line(r.a.id, { x: r.x, y: y0 }, { x: r.x, y: y1 });
  }
  for (const r of p.rights) { const lo = r.joint ? (r.from === 0 ? box(1).y - 20 : bottom(r.from) + 20) : box(r.from).y + box(r.from).h * aside(r); name(r.a.id, r.x, (lo + box(r.to).y - 14) / 2, lo, box(r.to).y - 14, r.from); }
  // back, at the left: first every line, so that no name covers one
  const ends = p.lefts.map((l) => {
    const tos = l.to.map((i) => ({ i, y: port(l, i, true) })), far = tos.reduce((a, b) => (Math.abs(b.i - l.from) > Math.abs(a.i - l.from) ? b : a));
    return { l, tos, far, y0: l.then ? 0 : port(l, l.from, false) };
  });
  const leaves = (i: number) => edge && (i === end || i === 0); // straight to the edge, the lower or the upper one
  for (const e of ends) for (const y of [...(e.l.then || leaves(e.l.from) ? [] : [e.y0]), ...e.tos.flatMap((x) => (leaves(x.i) ? [] : [x.y]))]) line(e.l.key, { x: e.l.x, y }, { x: p.left, y });
  for (const e of ends) if (e.l.valve) {
    const up = e.far.y < e.y0, y = e.y0 + (up ? -1 : 1) * (VALVE + 14);
    valves.set(e.l.valve, { x: e.l.x, y });
    take(e.l.x, y, 2 * VALVE + 4, 2 * VALVE + 4);
  }
  for (const { l, far, y0 } of ends) {
    const from = l.then ? valves.get(l.then)! : undefined;
    if (from) line(l.key, { x: from.x - VALVE, y: from.y }, { x: l.x, y: from.y });
    line(l.key, { x: l.x, y: from?.y ?? y0 }, { x: l.x, y: far.y });
  }
  for (const { l, tos, far, y0 } of ends) {
    const x = l.x, from = l.then ? valves.get(l.then)! : undefined, start = from ? from.y : y0, into = (i: number) => box(i).x - 3;
    const head = (i: number, y: number): FlowLine["tip"] => (leaves(i) ? (i ? { x, y: y - 3 } : { x, y: y + 3, up: true }) : { x: into(i), y, right: true });
    lines.push({ ids: l.ids, parcel: l.parcel, d: way(...(!from && leaves(l.from) ? [] : [{ x: from ? from.x - VALVE : p.left - 3, y: start }]), { x, y: start }, ...(leaves(far.i) ? [{ x, y: far.y + (far.i ? -1 : 1) * (TIP + 1) }] : [{ x, y: far.y }, { x: into(far.i) - TIP + 2, y: far.y }])), tip: head(far.i, far.y), ...(l.then ? { dash: true as const } : {}) });
    for (const o of tos) if (o !== far) lines.push({ ids: l.ids, parcel: l.parcel, d: way({ x, y: o.y }, { x: into(o.i) - TIP + 2, y: o.y }), tip: head(o.i, o.y), joint: { x, y: o.y } });
    const valve = l.valve ? valves.get(l.valve) : undefined, lo = Math.min(valve && far.y > y0 ? valve.y + VALVE : start, far.y), hi = Math.max(valve && far.y < y0 ? valve.y - VALVE : start, far.y);
    name(l.key, x, valve && far.y < y0 && hi - lo < 260 ? hi : (lo + hi) / 2, lo, hi, Math.min(l.from, ...l.to));
  }
  const last = box(end);
  return { tight, plan: { w: p.width, h: last.y + last.h + (edge ? 0 : 56), block: { x: p.block.x, y: at.blockY, w: p.block.w, h: at.blockEnd - at.blockY }, boxes, lines, labels, valves } };
}
