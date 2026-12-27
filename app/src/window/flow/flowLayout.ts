// Where a scheme's parts stand in the Workflow frame, in pixels. Everything goes down, row after row; squares that work at the same time
// stand in one row, side by side. An arrow to the next row runs straight, one to several squares of it forks above them; one past other
// rows takes a lane at their right and comes into its square from above (the square is made that wide), one that leads back takes a lane
// at the left, the shorter the closer. A lane reaches a square in the middle of a row over the row or under it. Two steps: across() gives
// the widths, the frame measures how high the parts are at them, down() gives the rest. Plain numbers, nothing is drawn here.
import type { FlowArrow, FlowScheme } from "../../flowTypes.js";

/** past: what comes by it went past a full valve of a stage. */
export type Way = FlowArrow & { past?: true };
type Laid = Omit<FlowScheme, "arrows"> & { arrows: Way[] };

export interface Spot { x: number; y: number }
export interface Box extends Spot { w: number; h: number }
/** A line: the arrows it stands for; tip: where its head points (down, up, or right into a square's side); joint: it branches off there. */
export interface FlowLine { ids: string[]; parcel: string; d: string; tip?: Spot & { right?: true; up?: true }; joint?: Spot; dash?: true }
/** A place in a row, the row's left edge is 0; port: where the line from above comes into it and the one down goes out. */
interface Cell { id: string; row: number; col: number; last: boolean; x: number; w: number; port: number }
/** A line at the left: up from its square to those above it, or down from a valve. from: the row. */
interface Left { key: string; parcel: string; ids: string[]; from: number; src: Cell; to: Cell[]; lane: number; x: number; lo: number; hi: number; valve?: string; then?: string }
interface Right { a: Way; from: number; to: number; src: Cell; dst: Cell; joint: boolean; x: number }
/** What goes from one row to the next along one line: names: one under another on it; to: where it ends, several: it forks. */
interface Rope { src: Cell; names: Way[]; all: Way[]; at: Cell; to: { cell: Cell; ids: string[] }[] }
export interface Across {
  rows: string[][]; cells: Map<string, Cell>; width: number; left: number; center: number; block: { x: number; w: number };
  widths: Map<string, number>; mids: Map<number, Rope[]>; rights: Right[]; lefts: Left[];
  /** Straight down beside the line in the middle: the ways past the valves of a stage into the next one. */
  sides: { a: Way; from: number; x: number }[];
  broad?: boolean;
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
/** Side by side, so many at most: how wide at least a square is among two, three, four (the first one holds the line in the middle), one with its
 *  chat grown; the way between them, the widest row there is, and how far from its port the lanes come into a square, one beside another. */
const ABREAST = 4, CELL = [0, WIDTH, 236, 204], NARROW = 170, FIRST = 212, CHAT = 340, APART = 16, ROW = 1100, ASIDE = 34, BESIDE = 10;

/** How else a scheme may be laid out. broad: the end is as wide as the block; edge: inside of a stage, it begins and ends at the edges of that; frame: every square is so wide, the line
 *  down goes through it there; grown: how far the chat of a square is grown, 0 to 1. */
export interface Manner { broad?: boolean; edge?: boolean; frame?: { w: number; c: number }; grown?: (id: string) => number }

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

/** The rows from above: the squares that begin at the same time - what wakes them comes from one square, or from squares side by side - stand in one,
 *  as long as the lines between two rows need not cross. room: whether these fit into a row. */
function rowsOf(s: Laid, room: (ids: string[]) => boolean): string[][] {
  const order = flowOrder(s), alone = new Set<string>(), ways = s.arrows.flatMap((a) => (a.back ? [] : [{ a, from: a.from, to: a.to }, ...(a.then ? [{ a, from: a.from, to: a.then }] : [])]));
  const into = new Map(order.map((id) => [id, ways.filter((x) => x.to === id && x.from !== id)]));
  for (;;) {
    const left = [...order], rows: string[][] = [["start"]], at = new Map([["start", { row: 0, col: 0 }]]);
    const together = (p: string, q: string) => into.get(p)!.some((x) => !x.a.context && into.get(q)!.some((y) => !y.a.context && (x.from === y.from || (at.get(x.from)?.row === at.get(y.from)?.row && at.has(x.from)))));
    while (left.length) {
      const first = left.shift()!, row = [first];
      if (!alone.has(first)) for (const id of [...left]) if (!alone.has(id) && into.get(id)!.every((x) => at.has(x.from)) && together(first, id) && room([...row, id])) { row.push(id); left.splice(left.indexOf(id), 1); }
      // under the ones that lead to them
      const under = (id: string) => Math.min(...into.get(id)!.filter((x) => at.get(x.from)?.row === rows.length - 1).map((x) => at.get(x.from)!.col), 99);
      row.sort((a, b) => under(a) - under(b) || order.indexOf(a) - order.indexOf(b));
      row.forEach((id, col) => at.set(id, { row: rows.length, col }));
      rows.push(row);
    }
    rows.push(["end"]);
    at.set("end", { row: rows.length - 1, col: 0 });
    // what would have to cross, or has a valve on a short way, stands in a row of its own
    const odd = s.arrows.flatMap((a) => {
      const f = at.get(a.from)!, to = at.get(a.to)!, many = (row: number) => rows[row].length > 1;
      if (a.from !== a.to && f.row === to.row) return [a.from];
      if (to.row !== f.row + 1 || !(many(f.row) || many(to.row))) return [];
      if (a.rounds) return [a.from, a.to];
      return many(f.row) && many(to.row) && (f.col !== to.col || rows[f.row].length !== rows[to.row].length) ? [a.to] : [];
    }).filter((id) => !alone.has(id) && rows[at.get(id)!.row].length > 1);
    if (!odd.length) return rows;
    for (const id of odd) alone.add(id);
  }
}

/** labelW: how wide a name is, by its key; wide: how wide a square has to be at least (one that is open for the user, one with a scheme inside). */
export function across(s: Laid, avail: number, labelW: (key: string) => number, wide: (id: string) => number, { broad, edge, frame, grown }: Manner = {}): Across {
  const base = frame?.w ?? WIDTH, mid = frame?.c ?? WIDTH / 2, half = (key: string) => labelW(key) / 2;
  /** How wide at least the squares of a row are. A grown chat takes what the others can spare; still: as if none were. */
  const least = (ids: string[], still = false) => {
    const share = ids.map((id) => (still ? 0 : grown?.(id) ?? 0)), most = Math.max(...share);
    return ids.map((id, col) => {
      const w = Math.max(wide(id), ids.length < 4 ? CELL[ids.length] : col ? NARROW : FIRST), spare = w - Math.min(w, Math.max(col ? NARROW : FIRST, wide(id) === OPEN_WIDE ? WIDTH : wide(id)));
      return share[col] ? w + Math.max(0, CHAT - w) * share[col] : w - spare * most;
    });
  };
  const sum = (ids: string[], still = false) => least(ids, still).reduce((w, x) => w + x + APART, -APART);
  const rows = frame ? [["start"], ...flowOrder(s).map((id) => [id]), ["end"]] : rowsOf(s, (ids) => ids.length <= ABREAST && sum(ids, true) <= ROW), end = rows.length - 1, cells = new Map<string, Cell>();
  for (const [row, ids] of rows.entries()) {
    let x = 0;
    const own = ids.length > 1 ? least(ids) : [Math.max(base, wide(ids[0]))];
    for (const [col, id] of ids.entries()) {
      const w = own[col];
      cells.set(id, { id, row, col, last: col === ids.length - 1, x, w, port: col ? x + w / 2 : mid });
      x += w + APART;
    }
  }
  const cell = (id: string) => cells.get(id)!, short = new Map<number, Way[]>(), mids = new Map<number, Rope[]>(), rights: Right[] = [], lefts: Left[] = [], sides: Across["sides"] = [];
  for (const a of s.arrows) {
    const src = cell(a.from), dst = cell(a.to), from = src.row, to = dst.row, one = { from, src, lane: 0, x: 0, lo: 0, hi: 0 };
    if (to === from + 1 && frame && a.past && from > 0 && to < end) sides.push({ a, from, x: 0 });
    else if (to === from + 1) short.set(from, [...(short.get(from) ?? []), a]);
    else if (to > from && !a.rounds) rights.push({ a, from, to, src, dst, joint: false, x: 0 });
    else {
      const has = a.rounds ? undefined : lefts.find((l) => !l.valve && !l.then && l.src === src && l.parcel === a.parcel && (l.to[0].row <= from) === (to <= from));
      if (has) { has.ids.push(a.id); has.to.push(dst); } else lefts.push({ ...one, key: a.id, parcel: a.parcel, ids: [a.id], to: [dst], ...(a.rounds ? { valve: a.id } : {}) });
    }
    if (a.rounds && a.then) lefts.push({ ...one, key: `${a.id}!`, parcel: a.parcel, ids: [`${a.id}!`], to: [cell(a.then)], then: a.id });
  }
  for (const r of rights) r.joint = !!short.get(r.from)?.some((a) => a.from === r.a.from && a.parcel === r.a.parcel);
  for (const [i, list] of short) {
    const next = rows[i + 1], of = (id: string) => list.filter((a) => a.to === id), what = (id: string) => of(id).map((a) => a.parcel).sort().join("\n"), src = cell(rows[i][0]);
    // the same goes to all of them: one line that forks, its names once
    if (rows[i].length === 1 && next.length > 1 && next.every((id) => what(id) === what(next[0]))) mids.set(i, [{ src, names: of(next[0]), all: list, at: src, to: next.map((id) => ({ cell: cell(id), ids: of(id).map((a) => a.id) })) }]);
    else mids.set(i, [...new Map(list.map((a) => [`${a.from} ${a.to}`, list.filter((b) => b.from === a.from && b.to === a.to)])).values()].map((l) => {
      const from = cell(l[0].from), to = cell(l[0].to);
      return { src: from, names: l, all: l, at: rows[i].length > 1 ? from : to, to: [{ cell: next.length > 1 ? to : from, ids: l.map((a) => a.id) }] };
    }));
  }

  // the lanes at the left: what they take of the height, in rows; a valve's other way stands outside of the valve. To a square that is not the first
  // of its row they go over the row, and from it under the row
  for (const l of lefts) {
    const parent = l.then ? lefts.find((x) => x.valve === l.then) : undefined, goal = farOf(l), far = goal.row, low = l.src.col ? 0.65 : 0.4;
    const at = !l.then ? l.from : parent ? l.from + low - 1 : l.from + 0.5; // where it begins: its square's side, or the valve near it
    const enter = l.to.some((c) => c.row === far && c.col) ? 0.3 : undefined;
    [l.lo, l.hi] = far <= at ? [far + (enter === undefined ? 0.6 : -enter), l.then ? at : l.from + low] : [l.then ? at : l.from + (l.src.col ? 0.65 : 0.6), far + (enter === undefined ? 0.4 : -enter)];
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
  const first = Math.max(VALVE + 16, ...lefts.filter((l) => l.lane === 0).map((l) => half(l.key) + 12));
  const last = Math.max(16, ...lefts.filter((l) => l.lane === lanes - 1).map((l) => half(l.key)));
  // there is place for the names beside the line from the start
  const left = PAD + Math.max(INNER + (lanes ? first + (lanes - 1) * LANE + last : 0), edge ? 0 : 250 - mid);
  for (const l of lefts) l.x = left - first - l.lane * LANE;

  // how far each row goes to the right: what leads straight to or from a square side by side with others lies within the one above or below it
  const right = rows.map((ids, i) => (i === 0 || i === end ? mid + PILL / 2 : ids.length > 1 ? sum(ids) : cell(ids[0]).w)), ports = rows.map(() => mid);
  for (const [i, ropes] of mids) for (const { at, to } of ropes) if (to.length === 1) for (const k of [i, i + 1]) {
    ports[k] = Math.max(ports[k], at.port);
    if (rows[k].length === 1 && at.col) right[k] = Math.max(right[k], k && k < end ? sum(rows[at.row]) : at.port + 28);
  }
  for (const [i, ids] of rows.entries()) if (ids.length > 1) ports[i] = Math.max(ports[i], cell(ids.at(-1)!).port);
  // the lanes at the right, from the upper target to the lower
  for (const to of rows.keys()) {
    let x = 0;
    for (const r of rights.filter((q) => q.to === to).sort((a, b) => b.from - a.from)) {
      const past = right.slice(Math.max(1, r.from + (r.joint || !r.src.last ? 1 : 0)), to);
      r.x = Math.max(x, mid + 40, ports[to] + 40, ...past) + half(r.a.id) + 12;
      x = r.x + half(r.a.id);
      if (r.dst.last) right[to] = Math.max(right[to], r.x + 28);
    }
  }
  const most = Math.max(edge ? 0 : mid + 240, ...right, ...rights.map((r) => r.x + half(r.a.id)));
  const need = left + most + INNER + PAD, more = frame ? 0 : Math.min(WIDER - WIDTH, Math.max(0, avail - need)), width = need + more;
  for (const r of rights) r.x += left + more;
  const widths = new Map<string, number>(), pill = (i: number) => rights.some((r) => r.to === i) || ports[i] > mid;
  for (const [i, ids] of rows.entries()) {
    if (i === 0 || i === end) { widths.set(ids[0], right[i] - (mid - PILL / 2) + (pill(i) ? more / 2 : 0)); cell(ids[0]).port = mid + more / 2; continue; }
    for (const [k, id] of ids.entries()) {
      const c = cell(id), part = more / ids.length;
      if (c.last) c.w = right[i] - c.x;
      c.x += k * part;
      c.w += part;
      c.port += k ? (k + 0.5) * part : more / 2;
      widths.set(id, c.w);
    }
  }
  if (broad) widths.set("end", width - 2 * PAD);
  const center = left + mid + more / 2;
  for (const x of sides) { // at the right of the names in the middle, or at the left when the stages end before that
    const off = Math.max(0, ...(mids.get(x.from) ?? []).flatMap((o) => o.names).map((a) => half(a.id))) + 34 + half(x.a.id);
    x.x = mid + off + half(x.a.id) < base - 12 ? center + off : center - off;
  }
  return { rows, cells, width, left, center, block: { x: PAD, w: width - 2 * PAD }, widths, mids, rights, lefts, sides, broad };
}
/** Of the squares a line at the left leads to the one that is farthest. */
const farOf = (l: Left): Cell => l.to.reduce((a, b) => (Math.abs(b.row - l.from) > Math.abs(a.row - l.from) ? b : a));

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
  const { rows, center } = p, end = rows.length - 1, xOf = (c: Cell) => p.left + c.port, tall = new Map([...p.cells.keys()].map((id) => [id, heights(id)])), H = (i: number) => Math.max(...rows[i].map((id) => tall.get(id)!));
  const pile = (o: Rope) => o.names.reduce((h, a) => h + label(a.id).h + 7 + (a.rounds ? 2 * VALVE + 10 : 0), 0);
  const stack = (i: number) => Math.max(0, ...(p.mids.get(i) ?? []).map(pile), ...p.sides.filter((x) => x.from === i).map((x) => label(x.a.id).h + 7));
  // between two rows: what branches off to a lane goes across right under the upper one, what comes from a lane into the middle of a row right above
  // the lower one, over that a line forks
  const outs = (i: number): (Left | Right)[] => [...p.rights.filter((r) => r.from === i && (r.joint || !r.src.last)), ...p.lefts.filter((l) => l.from === i && !l.then && l.src.col)];
  const ins = (i: number): { l: Left | Right; cell: Cell }[] => [...p.rights.filter((r) => r.to === i && !r.dst.last).map((r) => ({ l: r, cell: r.dst })), ...p.lefts.flatMap((l) => l.to.filter((c) => c.row === i && c.col).map((cell) => ({ l, cell })))];
  /** Where a lane meets a square in the middle of a row, over or under it: the lanes of the left side at the left of its port. */
  const outX = (l: Left | Right) => { const same = outs(l.from).filter((o) => o.src === l.src && ("a" in o) === ("a" in l) && !("a" in o && o.joint)); return xOf(l.src) + ("a" in l ? 1 : -1) * (ASIDE + BESIDE * same.indexOf(l)); };
  const inX = (l: Left | Right, c: Cell) => { const same = ins(c.row).filter((x) => x.cell === c && ("a" in x.l) === ("a" in l)); return xOf(c) + ("a" in l ? 1 : -1) * (ASIDE + BESIDE * same.findIndex((x) => x.l === l)); };
  const forks = (i: number) => (p.mids.get(i) ?? []).some((o) => o.to.length > 1 || o.to[0].cell.port !== o.at.port);
  const low = (i: number) => { const n = (i < end ? ins(i + 1).length : 0) + (forks(i) ? 1 : 0); return n ? n * JOINT + 18 : 0; };
  const head = heights("head"), tight = new Set<number>();

  // the lines at a square's left side, from above: those that go up from it, the inner lanes first; then those that go down, the outer
  // first - so they do not cross
  const ports = (i: number) => p.lefts.flatMap((l) => [
    ...(l.from === i && !l.then && !l.src.col ? [{ l, end: false, up: farOf(l).row < i }] : []),
    ...(l.to.some((c) => c.row === i && !c.col) ? [{ l, end: true, up: l.from <= i }] : []),
  ]).sort((a, b) => Number(b.up) - Number(a.up) || (a.up ? a.l.lane - b.l.lane : b.l.lane - a.l.lane));
  const own = new Map(more);
  const place = () => {
    const y: number[] = [edge ? 0 : TOP], boxes = new Map<string, Box>();
    let blockY = 0, blockEnd = 0;
    for (let i = 0; i <= end; i++) {
      const at = y[i] + H(i), extra = more.get(i) ?? 0;
      if (edge && i === 0) y[1] = stack(0) + outs(0).length * JOINT + low(0) + 26 + extra;
      else if (edge && i === end - 1) y[end] = blockEnd = at + Math.max(30, 14 + stack(i) + 14 + outs(i).length * JOINT) + extra;
      else if (i === 0) { blockY = at + 16 + stack(0) + 8; y[1] = blockY + head + 14 + outs(0).length * JOINT + low(0) + 24 + extra; }
      else if (i === end - 1) { blockEnd = at + Math.max(28, 18 + stack(i) + 10 + outs(i).length * JOINT) + extra; y[end] = blockEnd + 40; }
      else if (i < end) y[i + 1] = at + Math.max(GAP, 16 + outs(i).length * JOINT + stack(i) + low(i) + 24) + extra;
      const pill = i === 0 || i === end;
      for (const id of rows[i]) boxes.set(id, { x: p.broad && i === end ? p.block.x : pill ? center - PILL / 2 : p.left + p.cells.get(id)!.x, y: y[i], w: p.widths.get(id)!, h: tall.get(id)! });
    }
    /** At which height a lane at the left meets a square: at the side of the first one of a row, else in the way over or under it. */
    const port = (l: Left, c: Cell, isEnd: boolean) => {
      if (c.col) return isEnd ? y[c.row] - 24 - ins(c.row).findIndex((x) => x.l === l && x.cell === c) * JOINT : y[c.row] + H(c.row) + 14 + outs(c.row).indexOf(l) * JOINT;
      const all = ports(c.row), k = all.findIndex((x) => x.l === l && x.end === isEnd), b = boxes.get(c.id)!;
      return b.y + (b.h * (k + 1)) / (all.length + 1);
    };
    return { boxes, blockY, blockEnd, port };
  };
  let at = place();
  // a valve and a name need their height between two squares
  for (const l of p.lefts) if (!l.then) {
    const goal = farOf(l), far = goal.row, room = Math.abs(at.port(l, l.src, false) - at.port(l, goal, true));
    const need = label(l.key).h + 34 + (l.valve ? 2 * VALVE + 14 : 0), gap = Math.max(1, Math.min(l.from, far));
    if (room < need && far !== l.from) { more.set(gap, Math.max(more.get(gap) ?? 0, (own.get(gap) ?? 0) + need - room)); at = place(); }
  }

  const { boxes, port } = at, lines: FlowLine[] = [], labels = new Map<string, Spot>(), valves = new Map<string, Spot>(), taken: (Box & { of?: string })[] = [];
  const top = (i: number) => boxes.get(rows[i][0])!.y, bottom = (i: number) => top(i) + H(i), box = (c: Cell) => boxes.get(c.id)!;
  /** Where the lines fork that go down to this row. */
  const fork = (i: number) => top(i) - 30 - ins(i).length * JOINT;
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
  for (const [i, ropes] of p.mids) for (const o of ropes) {
    const x = xOf(o.at), y0 = box(o.src).y + box(o.src).h, from = bottom(i) + (i ? outs(i).length * JOINT : 0), y1 = top(i + 1) - 3, by = fork(i + 1);
    const to = i === 0 && !edge ? at.blockY : i === end - 1 ? at.blockEnd : y1 - TIP - low(i) - (i ? 0 : outs(0).length * JOINT);
    let y = from + (to - from - pile(o)) / 2 + 3;
    for (const a of o.names) {
      const { w, h } = label(a.id);
      labels.set(a.id, { x, y: y + h / 2 });
      take(x, y + h / 2, w, h);
      y += h + 7;
      if (a.rounds) { valves.set(a.id, { x, y: y + VALVE }); y += 2 * VALVE + 10; }
    }
    const parcel = o.names.length === 1 ? o.names[0].parcel : "", dash = o.all.every((a) => a.past) ? { dash: true as const } : {}, straight = o.to.length === 1 && o.to[0].cell.port === o.at.port;
    if (straight) { lines.push({ ids: o.all.map((a) => a.id), parcel, d: way({ x, y: y0 + 2 }, { x, y: y1 - TIP + 2 }), tip: { x, y: y1 }, ...dash }); continue; }
    if (o.to.length > 1) lines.push({ ids: o.all.map((a) => a.id), parcel, d: way({ x, y: y0 + 2 }, { x, y: by }), ...dash });
    for (const { cell, ids } of o.to) {
      const tx = xOf(cell);
      lines.push({ ids, parcel, d: Math.abs(tx - x) < 1 ? way({ x, y: by }, { x, y: y1 - TIP + 2 }) : way({ x, y: o.to.length > 1 ? by : y0 + 2 }, ...(o.to.length > 1 ? [] : [{ x, y: by }]), { x: tx, y: by }, { x: tx, y: y1 - TIP + 2 }), tip: { x: tx, y: y1 }, ...(o.to.length > 1 && Math.abs(tx - x) < 1 ? { joint: { x, y: by } } : {}), ...dash });
    }
  }
  for (const { a, from, x } of p.sides) {
    const y0 = bottom(from), y1 = top(from + 1) - 3;
    labels.set(a.id, { x, y: (y0 + y1 - TIP) / 2 });
    lines.push({ ids: [a.id], parcel: a.parcel, d: way({ x, y: y0 + 2 }, { x, y: y1 - TIP + 2 }), tip: { x, y: y1 }, dash: true });
  }
  // past other squares, at the right: of several from one square the outermost leaves it highest, so that they do not cross
  const aside = (r: Right) => { const all = p.rights.filter((x) => x.src === r.src && !x.joint && x.src.last).sort((a, b) => b.x - a.x); return (all.indexOf(r) + 1) / (all.length + 1); };
  for (const r of p.rights) {
    const b = box(r.src), k = outs(r.from).indexOf(r), y1 = top(r.to) - 3, side = k < 0, out = r.joint ? xOf(r.src) : side ? 0 : outX(r);
    const y0 = side ? b.y + b.h * aside(r) : r.from === 0 ? fork(1) - 2 - (forks(0) ? JOINT : 0) - k * JOINT : bottom(r.from) + 12 + k * JOINT;
    const start: Spot[] = side ? [{ x: b.x + b.w + 3, y: y0 }] : r.joint ? [{ x: out, y: y0 }] : [{ x: out, y: b.y + b.h + 2 }, { x: out, y: y0 }];
    // into the last square of a row from above, to another one over the row
    const over = r.dst.last ? undefined : top(r.to) - 24 - ins(r.to).findIndex((x) => x.l === r) * JOINT, x1 = over === undefined ? r.x : inX(r, r.dst);
    lines.push({ ids: [r.a.id], parcel: r.a.parcel, d: way(...start, { x: r.x, y: y0 }, ...(over === undefined ? [] : [{ x: r.x, y: over }, { x: x1, y: over }]), { x: x1, y: y1 - TIP + 2 }), tip: { x: x1, y: y1 },
      ...(r.joint ? { joint: { x: out, y: y0 } } : {}), ...(r.a.past ? { dash: true as const } : {}) });
    line(r.a.id, { x: start[0].x, y: y0 }, { x: r.x, y: y0 });
    line(r.a.id, { x: r.x, y: y0 }, { x: r.x, y: over ?? y1 });
    if (over !== undefined) line(r.a.id, { x: x1, y: over }, { x: r.x, y: over });
  }
  for (const r of p.rights) {
    const side = !outs(r.from).includes(r), lo = side ? box(r.src).y + box(r.src).h * aside(r) : r.from === 0 ? top(1) - 20 : bottom(r.from) + 20, hi = top(r.to) - (r.dst.last ? 14 : 14 + ins(r.to).length * JOINT);
    name(r.a.id, r.x, (lo + hi) / 2, lo, hi, r.from);
  }
  // back, at the left: first every line, so that no name covers one
  const ends = p.lefts.map((l) => {
    const tos = l.to.map((c) => ({ c, i: c.row, y: port(l, c, true) })), far = tos.reduce((a, b) => (Math.abs(b.y - top(l.from)) > Math.abs(a.y - top(l.from)) ? b : a));
    return { l, tos, far, y0: l.then ? 0 : port(l, l.src, false) };
  });
  const leaves = (i: number) => edge && (i === end || i === 0); // straight to the edge, the lower or the upper one
  for (const e of ends) for (const { x, y } of [...(e.l.then || leaves(e.l.from) ? [] : [{ x: e.l.src.col ? outX(e.l) : p.left, y: e.y0 }]), ...e.tos.filter((x) => !leaves(x.i)).map(({ c, y }) => ({ x: c.col ? inX(e.l, c) : p.left, y }))]) line(e.l.key, { x: e.l.x, y }, { x, y });
  for (const e of ends) if (e.l.valve) {
    const to = e.far.y < e.y0 ? -1 : 1, at = (y: number) => ({ x: e.l.x - VALVE, y: y - VALVE, w: 2 * VALVE, h: 2 * VALVE });
    let y = e.y0 + to * (VALVE + 14);
    for (let k = 1; k < 8 && hits(at(y), e.l.key, true) && Math.abs(e.far.y - y) > 2 * VALVE + 24; k++) y += to * 8; // off the lines that go to other squares
    valves.set(e.l.valve, { x: e.l.x, y });
    take(e.l.x, y, 2 * VALVE + 4, 2 * VALVE + 4);
  }
  for (const { l, far, y0 } of ends) {
    const from = l.then ? valves.get(l.then)! : undefined;
    if (from) line(l.key, { x: from.x - VALVE, y: from.y }, { x: l.x, y: from.y });
    line(l.key, { x: l.x, y: from?.y ?? y0 }, { x: l.x, y: far.y });
  }
  for (const { l, tos, far, y0 } of ends) {
    const x = l.x, from = l.then ? valves.get(l.then)! : undefined, start = from ? from.y : y0, own = box(l.src), out = l.src.col ? outX(l) : 0;
    /** From the lane into a square, and the head there. */
    const into = (c: Cell, y: number): { by: Spot[]; tip: FlowLine["tip"] } => {
      if (leaves(c.row)) return { by: [], tip: c.row ? { x, y: y - 3 } : { x, y: y + 3, up: true } };
      const b = box(c), at = c.col ? inX(l, c) : 0;
      return c.col ? { by: [{ x, y }, { x: at, y }, { x: at, y: b.y - 3 - TIP + 2 }], tip: { x: at, y: b.y - 3 } } : { by: [{ x, y }, { x: b.x - 3 - TIP + 2, y }], tip: { x: b.x - 3, y, right: true } };
    };
    const main = into(far.c, far.y), begin: Spot[] = from ? [{ x: from.x - VALVE, y: start }] : leaves(l.from) ? [] : l.src.col ? [{ x: out, y: own.y + own.h + 2 }, { x: out, y: start }] : [{ x: p.left - 3, y: start }];
    lines.push({ ids: l.ids, parcel: l.parcel, d: way(...begin, { x, y: start }, ...(leaves(far.i) ? [{ x, y: far.y + (far.i ? -1 : 1) * (TIP + 1) }] : main.by)), tip: main.tip, ...(l.then ? { dash: true as const } : {}) });
    for (const o of tos) if (o !== far) { const { by, tip } = into(o.c, o.y); lines.push({ ids: l.ids, parcel: l.parcel, d: way(...(by.length ? by : [{ x, y: o.y }])), tip, joint: { x, y: o.y } }); }
    const valve = l.valve ? valves.get(l.valve) : undefined, lo = Math.min(valve && far.y > y0 ? valve.y + VALVE : start, far.y), hi = Math.max(valve && far.y < y0 ? valve.y - VALVE : start, far.y);
    name(l.key, x, valve && far.y < y0 && hi - lo < 260 ? hi : (lo + hi) / 2, lo, hi, Math.min(l.from, ...l.to.map((c) => c.row)));
  }
  const last = box(p.cells.get("end")!);
  return { tight, plan: { w: p.width, h: last.y + last.h + (edge ? 0 : 56), block: { x: p.block.x, y: at.blockY, w: p.block.w, h: at.blockEnd - at.blockY }, boxes, lines, labels, valves } };
}
