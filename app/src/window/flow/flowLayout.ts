// Where a scheme's parts stand in the Workflow frame, in pixels. Everything goes down, row after row; squares that work at the same time
// stand in one row, side by side. An arrow to the next row runs straight, one to several squares of it forks above them; one past other
// rows takes a lane at their right and comes into its square from above (the square is made that wide), one that leads back takes a lane
// at the left, the shorter the closer. A lane reaches a square in the middle of a row over the row or under it. Two steps: across() gives
// the widths, the frame measures how high the parts are at them, down() gives the rest. What is inside of a stage is laid out first: it says
// where its lines meet the edges of the stage (its doors), and the lines outside go on from there. Plain numbers, nothing is drawn here.
import type { FlowArrow, FlowScheme } from "../../flowTypes.js";

/** past: what comes by it went past a full valve of a stage. */
export type Way = FlowArrow & { past?: true };
type Laid = Omit<FlowScheme, "arrows"> & { arrows: Way[] };

export interface Spot { x: number; y: number }
export interface Box extends Spot { w: number; h: number }
/** A line: the arrows it stands for; tip: where its head points (down, or right into a square's side), fade: how much of it is seen; joint: it branches
 *  off there. */
export interface FlowLine { ids: string[]; parcel: string; d: string; tip?: Spot & { right?: true; fade?: number }; joint?: Spot; dash?: true }
/** Where lines pass a stage's head: x at its upper edge, at its lower one, from its left side. */
export interface HeadLine { ids: string[]; parcel: string; dash?: true; x: number; to: number }
/** A stage from outside. Of an arrow (its id, "<id>!": a valve's other way): at which heights it goes through the left side, where through the lower
 *  edge, from the upper left corner; stops: it ends at the edge, inside nothing of it is drawn. head: its height when it is folded; room: how much of it is
 *  open now; k: the same, 0 to 1. */
export interface Door { left(key: string): number[]; bottom(key: string): number[]; stops(key: string): boolean; head: number; room: number; k: number }
/** A place in a row, the row's left edge is 0; port: where the line from above comes into it and the one down goes out. */
interface Cell { id: string; row: number; col: number; last: boolean; x: number; w: number; port: number }
/** A line at the left: up from its square to those above it, or down from a valve. from: the row. */
interface Left {
  key: string; parcel: string; ids: string[]; from: number; src: Cell; to: Cell[]; lane: number; x: number; lo: number; hi: number; valve?: string; then?: string;
  /** Straight through the left side of the stage it is drawn in: it needs no lane, but for its valve. */
  flat?: true;
}
/** below: it leaves its square under the row; over: it comes into its square over the row. */
interface Right { a: Way; from: number; to: number; src: Cell; dst: Cell; joint: boolean; below: boolean; over: boolean; x: number }
/** What goes from one row to the next along one line: names: one under another on it; to: where it ends, several: it forks. */
interface Rope { src: Cell; names: Way[]; all: Way[]; at: Cell; to: { cell: Cell; ids: string[] }[] }
export interface Across {
  rows: string[][]; cells: Map<string, Cell>; width: number; left: number; center: number; block: { x: number; w: number };
  widths: Map<string, number>; mids: Map<number, Rope[]>; rights: Right[]; lefts: Left[];
  /** Straight down beside the line in the middle: the ways past the valves of a stage into the next one. */
  sides: { a: Way; from: number; x: number }[];
  broad?: boolean; door: (c: Cell) => Door | undefined;
}
export interface FlowPlan {
  w: number; h: number; block: Box; boxes: Map<string, Box>; lines: FlowLine[];
  /** The middles of the parcels' names, by the first arrow of the line ("<id>!": the valve's other way), and of the valves. */
  labels: Map<string, Spot>; valves: Map<string, Spot>;
  /** What passes the head of a stage, by its id, and that of the block itself ("head"). */
  heads: Map<string, HeadLine[]>;
  /** Inside of a stage: where its lines go through its left side and its lower edge, by their arrows; the left one of all that lies above a height. */
  left: Map<string, number[]>; bottom: Map<string, number[]>; near: (h: number, from?: number) => number;
}

const PAD = 14, INNER = 20, WIDTH = 300, WIDER = 430, PILL = 340;
/** A square that is open for the user. */
export const OPEN_WIDE = WIDTH + 130;
/** BY: from the side of a name to a line that is not its own. */
const LANE = 64, BY = 9, TOP = 12, JOINT = 13, TIP = 11, GAP = 78, VALVE = 25, ROUND = 14;
/** Side by side, so many at most: how wide at least a square is among two, three, four (the first one holds the line in the middle), one with its
 *  chat grown; the way between them, the widest row there is, and how far from its port the lanes come into a square, one beside another. */
const ABREAST = 4, CELL = [0, WIDTH, 236, 204], NARROW = 170, FIRST = 212, CHAT = 340, APART = 16, ROW = 1100, ASIDE = 34, BESIDE = 10;

/** How else a scheme may be laid out. broad: the end is as wide as the block; edge: inside of a stage, it begins and ends at the edges of that; frame: every square is so wide, the line
 *  down goes through it there; doors: the squares that are stages; grown: how far the chat of a square is grown, 0 to 1; aside: so much further right, those who live in the block stand at its left. */
export interface Manner { broad?: boolean; edge?: boolean; frame?: { w: number; c: number }; doors?: (id: string) => Door | undefined; grown?: (id: string) => number; aside?: number }
/** Beyond the left side of every stage: a line that goes through it is cut there. */
const FAR = -4000;
/** Those who stand at the left side of a stage: when they reach no farther down than that, what lies inside begins under them, so far below. */
const SHADE = 44;
export const CLEAR = 8;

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
export function across(s: Laid, avail: number, labelW: (key: string) => number, wide: (id: string) => number, { broad, edge, frame, doors, grown, aside = 0 }: Manner = {}): Across {
  const door = (c: Cell) => doors?.(c.id);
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
    if (to === from + 1 && frame && a.past && from > 0 && (to < end || edge)) sides.push({ a, from, x: 0 });
    else if (to === from + 1) short.set(from, [...(short.get(from) ?? []), a]);
    else if (to > from && !a.rounds) rights.push({ a, from, to, src, dst, joint: false, below: false, over: false, x: 0 });
    else {
      const flat = !!edge && (to === 0 || from === end), has = a.rounds ? undefined : lefts.find((l) => !l.valve && !l.then && l.src === src && l.parcel === a.parcel && !!l.flat === flat && (l.to[0].row <= from) === (to <= from));
      if (has) { has.ids.push(a.id); has.to.push(dst); } else lefts.push({ ...one, key: a.id, parcel: a.parcel, ids: [a.id], to: [dst], ...(a.rounds ? { valve: a.id } : {}), ...(flat ? { flat: true as const } : {}) });
    }
    if (a.rounds && a.then) lefts.push({ ...one, key: `${a.id}!`, parcel: a.parcel, ids: [`${a.id}!`], to: [cell(a.then)], then: a.id, ...(edge && cell(a.then).row === 0 ? { flat: true as const } : {}) });
  }
  for (const r of rights) {
    r.joint = !!short.get(r.from)?.some((a) => a.from === r.a.from && a.parcel === r.a.parcel);
    r.below = r.joint || !r.src.last || !!door(r.src) || (!!edge && r.from === 0);
    r.over = !r.dst.last || !!door(r.dst) || (!!edge && r.to === end && !r.a.past);
  }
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
    if (l.flat) { [l.lo, l.hi] = [l.from - 0.4, l.from + 0.4]; continue; }
    const parent = l.then ? lefts.find((x) => x.valve === l.then) : undefined, goal = farOf(l), far = goal.row, low = l.src.col ? 0.65 : 0.4;
    const at = !l.then ? l.from : parent?.flat ? l.from : parent ? l.from + low - 1 : l.from + 0.5; // where it begins: its square's side, or the valve near it
    const enter = l.to.some((c) => c.row === far && c.col) ? 0.3 : undefined;
    [l.lo, l.hi] = far <= at ? [far + (enter === undefined ? 0.6 : -enter), l.then ? at : l.from + low] : [l.then ? at : l.from + (l.src.col ? 0.65 : 0.6), far + (enter === undefined ? 0.4 : -enter)];
    if (far === l.from) [l.lo, l.hi] = [far + 0.4, far + 0.6];
  }
  const len = (l: Left): number => { const p = l.then ? lefts.find((x) => x.valve === l.then) : undefined; return Math.max(l.hi - l.lo, p ? len(p) + 0.01 : 0); };
  const done: Left[] = [], own = (l: Left) => lefts.find((x) => x.valve === l.then && x.flat);
  // (the valve of one that goes through the left side stands on the lane of its other way)
  for (const l of lefts) if (l.flat && l.valve) { const other = lefts.find((x) => x.then === l.valve && !x.flat); if (other) [l.lo, l.hi] = [Math.min(l.lo, other.lo), Math.max(l.hi, other.hi)]; }
  for (const l of [...lefts].sort((a, b) => len(a) - len(b))) {
    if (l.flat && !l.valve) { l.lane = -1; continue; }
    if (l.then && own(l)) continue;
    const p = l.then ? done.find((x) => x.valve === l.then) : undefined;
    for (l.lane = p ? p.lane + 1 : 0; done.some((x) => x.lane === l.lane && x.lo < l.hi && l.lo < x.hi); l.lane++);
    done.push(l);
  }
  for (const l of lefts) if (l.then && !l.flat) l.lane = own(l)?.lane ?? l.lane;
  const lanes = lefts.length ? Math.max(...lefts.map((l) => l.lane)) + 1 : 0;
  const first = Math.max(VALVE + 16, ...lefts.filter((l) => l.lane === 0).map((l) => half(l.key) + 12));
  const last = Math.max(16, ...lefts.filter((l) => l.lane === lanes - 1).map((l) => half(l.key)));
  // so far from one lane to the next that a name on the one does not touch the other
  const broadest = (lane: number) => Math.max(0, ...lefts.filter((l) => l.lane === lane).map((l) => half(l.key))), asideOf = [0];
  for (let i = 1; i < lanes; i++) asideOf.push(asideOf[i - 1] + Math.max(LANE, broadest(i - 1) + BY, broadest(i) + BY));
  // there is place for the names beside the line from the start
  const left = PAD + aside + Math.max(INNER + (lanes ? first + asideOf[lanes - 1] + last : 0), edge ? 0 : 250 - mid);
  for (const l of lefts) l.x = left - first - (asideOf[l.lane] ?? l.lane * LANE);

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
      const past = right.slice(Math.max(1, r.from + (r.below ? 1 : 0)), to);
      r.x = Math.max(x, mid + 40, ports[to] + 40, ...past) + half(r.a.id) + 12;
      x = r.x + half(r.a.id);
      if (!r.over) right[to] = Math.max(right[to], r.x + 28);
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
  for (const x of sides) { // where it comes out of its stage; of a square at the right of the names in the middle, or at the left when the stages end before that
    const out = doors?.(x.a.from)?.bottom(x.a.id);
    if (out?.length) { x.x = left + Math.max(...out); continue; }
    const off = Math.max(0, ...(mids.get(x.from) ?? []).flatMap((o) => o.names).map((a) => half(a.id))) + 34 + half(x.a.id);
    x.x = mid + off + half(x.a.id) < base - 12 ? center + off : center - off;
  }
  return { rows, cells, width, left, center, block: { x: PAD, w: width - 2 * PAD }, widths, mids, rights, lefts, sides, broad, door };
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

/** From one point down to another, as a wire hangs: straight down at both ends. */
export const wire = (a: Spot, b: Spot) => (Math.abs(a.x - b.x) < 1 ? `M${a.x},${a.y}L${b.x},${b.y}` : `M${a.x},${a.y}C${a.x},${(a.y + b.y) / 2} ${b.x},${(a.y + b.y) / 2} ${b.x},${b.y}`);

/** heights: of the squares, "start" and "end" at the widths across() gave, "head" - the block's header, "crew" - those who live there, in a column under it; label: a name's size. edge: inside of a stage; shade:
 *  so far down reaches what stands at its left side. */
export function down(s: Laid, p: Across, heights: (id: string) => number, label: (key: string) => { w: number; h: number }, edge?: { shade: number } | false): FlowPlan {
  // where a name finds no place of its own the squares move apart, a little at a time
  const more = new Map<number, number>();
  for (let k = 0; ; k++) {
    const { plan, tight } = downOnce(p, heights, label, edge || undefined, new Map(more));
    if (!tight.size) return plan;
    if (k === 10) { // more room did not help there: it is taken back
      for (const i of tight) more.delete(i);
      return downOnce(p, heights, label, edge || undefined, new Map(more)).plan;
    }
    for (const i of tight) more.set(i, (more.get(i) ?? 0) + 22);
  }
}
/** more: what is added to the way between two squares, by the upper one; tight: where that is not enough for a name. */
function downOnce(p: Across, heights: (id: string) => number, label: (key: string) => { w: number; h: number }, edge: { shade: number } | undefined, more: Map<number, number>): { plan: FlowPlan; tight: Set<number> } {
  const { rows, center } = p, end = rows.length - 1, xOf = (c: Cell) => p.left + c.port, tall = new Map([...p.cells.keys()].map((id) => [id, heights(id)])), H = (i: number) => Math.max(...rows[i].map((id) => tall.get(id)!));
  const pile = (o: Rope) => o.names.reduce((h, a) => h + label(a.id).h + 7 + (a.rounds ? 2 * VALVE + 10 : 0), 0);
  const stack = (i: number) => Math.max(0, ...(p.mids.get(i) ?? []).map(pile), ...p.sides.filter((x) => x.from === i).map((x) => label(x.a.id).h + 7));
  // between two rows: what branches off to a lane goes across right under the upper one, what comes from a lane into the middle of a row right above
  // the lower one, over that a line forks
  // A stage has its doors: what leads back goes through its left side, everything else through the middle of its upper and its lower edge.
  const { door } = p, share = (c: Cell) => door(c)?.k ?? 0, lefts = p.lefts.filter((l) => !l.flat);
  const sideOut = (l: Left) => !l.src.col && (!door(l.src) || l.ids.some((id) => door(l.src)!.left(id).length)), stops = (c: Cell, ids: string[]) => !!door(c) && ids.every((id) => door(c)!.stops(id));
  const sideIn = (l: Left, c: Cell) => !c.col && (!door(c) || stops(c, l.ids) || l.ids.some((id) => door(c)!.left(id).length));
  const outs = (i: number): (Left | Right)[] => [...p.rights.filter((r) => r.from === i && r.below), ...lefts.filter((l) => l.from === i && !l.then && !sideOut(l))];
  const ins = (i: number): { l: Left | Right; cell: Cell }[] => [...p.rights.filter((r) => r.to === i && r.over).map((r) => ({ l: r, cell: r.dst })), ...lefts.flatMap((l) => l.to.filter((c) => c.row === i && !sideIn(l, c)).map((cell) => ({ l, cell })))];
  const isEdge = (c: Cell) => !!edge && (c.row === 0 || c.row === end);
  /** Where a lane meets a square in the middle of a row, over or under it: the lanes of the left side at the left of its port. */
  const outX = (l: Left | Right) => { const out = "a" in l && l.a.past ? door(l.src)?.bottom(l.a.id) : undefined; if (out?.length) return p.left + l.src.x + Math.max(...out); if (door(l.src) || isEdge(l.src)) return xOf(l.src); const same = outs(l.from).filter((o) => o.src === l.src && ("a" in o) === ("a" in l) && !("a" in o && o.joint)); return xOf(l.src) + ("a" in l ? 1 : -1) * (ASIDE + BESIDE * same.indexOf(l)); };
  const inX = (l: Left | Right, c: Cell) => { if (isEdge(c)) return xOf(c); const same = ins(c.row).filter((x) => x.cell === c && ("a" in x.l) === ("a" in l)); return xOf(c) + ("a" in l ? 1 : -1) * (ASIDE + BESIDE * same.findIndex((x) => x.l === l)); };
  const forks = (i: number) => (p.mids.get(i) ?? []).some((o) => o.to.length > 1 || o.to[0].cell.port !== o.at.port);
  const low = (i: number) => { const n = (i < end ? ins(i + 1).length : 0) + (forks(i) ? 1 : 0); return n ? n * JOINT + 18 : 0; };
  const head = heights("head"), crew = edge ? 0 : heights("crew"), tight = new Set<number>();

  // the lines at a square's left side, from above: those that go up from it, the inner lanes first; then those that go down, the outer
  // first - so they do not cross
  const ports = (i: number) => p.lefts.flatMap((l) => [
    ...(l.from === i && !l.then && sideOut(l) ? [{ l, end: false, way: l.flat ? 0 : farOf(l).row < i ? -1 : 1 }] : []),
    ...(l.to.some((c) => c.row === i && sideIn(l, c)) ? [{ l, end: true, way: l.flat ? 0 : l.from <= i ? -1 : 1 }] : []),
  ]).sort((a, b) => a.way - b.way || (a.way < 0 ? a.l.lane - b.l.lane : b.l.lane - a.l.lane));
  const own = new Map(more);
  const place = () => {
    const y: number[] = [edge ? 0 : TOP], boxes = new Map<string, Box>();
    let blockY = 0, blockEnd = 0;
    for (let i = 0; i <= end; i++) {
      const at = y[i] + H(i), extra = more.get(i) ?? 0;
      // (one that stands at the left side is passed by a few points down, more of them by going aside: near)
      if (edge && i === 0) y[1] = Math.max(stack(0) + outs(0).length * JOINT + low(0) + 26, edge.shade <= SHADE ? edge.shade + CLEAR : 0) + extra;
      else if (edge && i === end - 1) y[end] = blockEnd = Math.max(edge.shade + 12, at + Math.max(30, 14 + stack(i) + 14 + outs(i).length * JOINT + low(i))) + extra;
      else if (i === 0) { blockY = at + 16 + stack(0) + 8; y[1] = blockY + head + 14 + outs(0).length * JOINT + low(0) + 24 + extra; }
      else if (i === end - 1) { blockEnd = Math.max(blockY + head + crew + 12, at + Math.max(28, 18 + stack(i) + 10 + outs(i).length * JOINT)) + extra; y[end] = blockEnd + 40; }
      else if (i < end) y[i + 1] = at + Math.max(GAP, 16 + outs(i).length * JOINT + stack(i) + low(i) + 24) + extra;
      const pill = i === 0 || i === end;
      for (const id of rows[i]) boxes.set(id, { x: p.broad && i === end ? p.block.x : pill ? center - PILL / 2 : p.left + p.cells.get(id)!.x, y: y[i], w: p.widths.get(id)!, h: tall.get(id)! });
    }
    /** At which heights a lane at the left meets a square: at the side of the first one of a row, else in the way over or under it. A stage has doors there: they
     *  come into view as it opens, until then the line goes along with its lower edge. */
    const port = (l: Left, c: Cell, isEnd: boolean, ids = l.ids): number[] => {
      if (isEnd ? !sideIn(l, c) : !sideOut(l)) return [isEnd ? y[c.row] - 24 - ins(c.row).findIndex((x) => x.l === l && x.cell === c) * JOINT : y[c.row] + H(c.row) + 14 + outs(c.row).indexOf(l) * JOINT];
      const all = ports(c.row), k = all.findIndex((x) => x.l === l && x.end === isEnd), b = boxes.get(c.id)!, d = door(c), at = b.y + ((d?.head ?? b.h) * (k + 1)) / (all.length + 1);
      return d && !(isEnd && stops(c, ids)) ? [...new Set(ids.flatMap((id) => d.left(id)).map((x) => Math.min(b.y + x, at + d.room)))] : [at];
    };
    return { boxes, blockY, blockEnd, port };
  };
  let at = place();
  // a valve and a name need their height between two squares
  for (const l of lefts) if (!l.then) {
    const goal = farOf(l), far = goal.row, room = Math.abs(at.port(l, l.src, false)[0] - at.port(l, goal, true)[0]);
    const need = label(l.key).h + 34 + (l.valve ? 2 * VALVE + 14 : 0), gap = Math.max(1, Math.min(l.from, far));
    if (room < need && far !== l.from) { more.set(gap, Math.max(more.get(gap) ?? 0, (own.get(gap) ?? 0) + need - room)); at = place(); }
  }

  const { boxes, port } = at, lines: FlowLine[] = [], heads = new Map<string, HeadLine[]>(), through = { left: new Map<string, number[]>(), bottom: new Map<string, number[]>() }, labels = new Map<string, Spot>(), valves = new Map<string, Spot>(), taken: (Box & { of?: string })[] = [];
  const top = (i: number) => boxes.get(rows[i][0])!.y, bottom = (i: number) => top(i) + H(i), box = (c: Cell) => boxes.get(c.id)!;
  /** Where a line down leaves a square, and where one from above ends: an open stage is met at its very edge, without a head to the line. */
  const leave = (c: Cell) => (isEdge(c) ? 0 : box(c).y + box(c).h + 2 * (1 - share(c))), mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const enter = (c: Cell, x: number, l: Pick<FlowLine, "ids" | "parcel" | "dash">): { y: number; tip?: FlowLine["tip"] } => {
    const y = box(c).y, out = stops(c, l.ids), k = out ? 0 : share(c);
    if (isEdge(c)) { for (const id of l.ids) through.bottom.set(id, [x]); return { y }; }
    if (door(c) && !out) heads.set(c.id, [...(heads.get(c.id) ?? []), { ids: l.ids, parcel: l.parcel, ...(l.dash ? { dash: l.dash } : {}), x: x - box(c).x, to: xOf(c) - box(c).x }]);
    return { y: mix(y - 3 - TIP + 2, y, k), ...(k < 1 ? { tip: { x, y: y - 3, ...(k ? { fade: 1 - k } : {}) } } : {}) };
  };
  /** A line from above the block, where that is drawn, goes under its head: it is drawn there apart, softly. */
  const over = (points: Spot[], l: Pick<FlowLine, "ids" | "parcel" | "dash">): string => {
    const y0 = at.blockY, y1 = y0 + head + 1, i = !p.broad ? -1 : points.findIndex((q, k) => k > 0 && points[k - 1].x === q.x && points[k - 1].y < y0 && q.y > y1);
    if (i < 0) return way(...points);
    const x = points[i].x, to = x - p.block.x - 1;
    heads.set("head", [...(heads.get("head") ?? []), { ids: l.ids, parcel: l.parcel, ...(l.dash ? { dash: l.dash } : {}), x: to, to }]);
    return way(...points.slice(0, i), { x, y: y0 }) + way({ x, y: y1 }, ...points.slice(i));
  };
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
    const x = xOf(o.at), y0 = leave(o.src), out = [...new Set(o.all.flatMap((a) => door(o.src)?.bottom(a.id) ?? []))].map((q) => q + box(o.src).x).filter((q) => Math.abs(q - x) > 6);
    const from = bottom(i) + (i ? outs(i).length * JOINT : 0), y1 = top(i + 1) - 3, by = fork(i + 1);
    const to = i === 0 && !edge ? at.blockY : i === end - 1 ? at.blockEnd - low(i) : y1 - TIP - low(i) - (i ? 0 : outs(0).length * JOINT);
    let y = from + (to - from - pile(o)) / 2 + 3;
    for (const a of o.names) {
      const { w, h } = label(a.id);
      labels.set(a.id, { x, y: y + h / 2 });
      take(x, y + h / 2, w, h);
      y += h + 7;
      if (a.rounds) { valves.set(a.id, { x, y: y + VALVE }); y += 2 * VALVE + 10; }
    }
    const parcel = o.names.length === 1 ? o.names[0].parcel : "", dash = o.all.every((a) => a.past) ? { dash: true as const } : {}, straight = o.to.length === 1 && o.to[0].cell.port === o.at.port;
    const ids = o.all.map((a) => a.id), one = { ids, parcel, ...dash }, under = (c: Cell) => (rows[i + 1].length > 1 ? c : p.cells.get(rows[i + 1][0])!);
    for (const q of out) lines.push({ ...one, d: wire({ x: q, y: y0 }, { x, y: y0 + 30 }) });
    if (straight) {
      const { y: to, tip } = enter(under(o.to[0].cell), x, one);
      lines.push({ ...one, d: over([{ x, y: y0 }, { x, y: to }], one), ...(tip ? { tip } : {}) });
      continue;
    }
    if (o.to.length > 1) lines.push({ ...one, d: over([{ x, y: y0 }, { x, y: by }], one) });
    for (const { cell, ids } of o.to) {
      const tx = xOf(cell), l = { ids, parcel, ...dash }, { y: to, tip } = enter(under(cell), tx, l);
      lines.push({ ...l, d: Math.abs(tx - x) < 1 ? way({ x, y: by }, { x, y: to }) : over([{ x, y: o.to.length > 1 ? by : y0 }, ...(o.to.length > 1 ? [] : [{ x, y: by }]), { x: tx, y: by }, { x: tx, y: to }], l), ...(tip ? { tip } : {}), ...(o.to.length > 1 && Math.abs(tx - x) < 1 ? { joint: { x, y: by } } : {}) });
    }
  }
  for (const { a, from, x } of p.sides) {
    const src = p.cells.get(a.from)!, dst = p.cells.get(a.to)!, one = { ids: [a.id], parcel: a.parcel, dash: true as const }, y0 = leave(src), { y: y1, tip } = enter(dst, x, one), at = { x, y: (bottom(from) + top(from + 1) - 3 - TIP) / 2 }, { w, h } = label(a.id);
    labels.set(a.id, at);
    take(at.x, at.y, w, h);
    line(a.id, { x, y: y0 }, { x, y: y1 });
    // (what went past several valves comes together)
    for (const q of door(src)?.bottom(a.id) ?? []) if (Math.abs(q + box(src).x - x) > 1) lines.push({ ...one, d: wire({ x: q + box(src).x, y: y0 }, { x, y: at.y - h / 2 }) });
    lines.push({ ...one, d: way({ x, y: y0 }, { x, y: y1 }), ...(tip ? { tip } : {}) });
  }
  // past other squares, at the right: of several from one square the outermost leaves it highest, so that they do not cross
  const aside = (r: Right) => { const all = p.rights.filter((x) => x.src === r.src && !x.joint && x.src.last).sort((a, b) => b.x - a.x); return (all.indexOf(r) + 1) / (all.length + 1); };
  for (const r of p.rights) {
    const b = box(r.src), k = outs(r.from).indexOf(r), side = k < 0, one = { ids: [r.a.id], parcel: r.a.parcel, ...(r.a.past ? { dash: true as const } : {}) }, out = r.joint ? xOf(r.src) : side ? 0 : outX(r);
    const y0 = side ? b.y + b.h * aside(r) : r.from === 0 ? fork(1) - 2 - (forks(0) ? JOINT : 0) - k * JOINT : bottom(r.from) + 12 + k * JOINT;
    // it branches off from what goes down there already
    const trunk = r.joint || (out === xOf(r.src) && (p.mids.get(r.from) ?? []).some((o) => o.src === r.src));
    const start: Spot[] = side ? [{ x: b.x + b.w + 3, y: y0 }] : trunk ? [{ x: out, y: y0 }] : [{ x: out, y: leave(r.src) }, { x: out, y: y0 }];
    // into the last square of a row from above, to another one over the row
    const high = r.over ? top(r.to) - (isEdge(r.dst) ? 12 : 24) - ins(r.to).findIndex((x) => x.l === r) * JOINT : undefined, x1 = high === undefined ? r.x : inX(r, r.dst), { y: y1, tip } = enter(r.dst, x1, one);
    lines.push({ ...one, d: over([...start, { x: r.x, y: y0 }, ...(high === undefined ? [] : [{ x: r.x, y: high }, { x: x1, y: high }]), { x: x1, y: y1 }], one), ...(tip ? { tip } : {}), ...(trunk ? { joint: { x: out, y: y0 } } : {}) });
    if (high !== undefined && isEdge(r.dst) && p.mids.get(r.to - 1)?.length) lines.push({ ...one, d: way({ x: x1, y: high }, { x: x1, y: high }), joint: { x: x1, y: high } });
    line(r.a.id, { x: start[0].x, y: y0 }, { x: r.x, y: y0 });
    line(r.a.id, { x: r.x, y: y0 }, { x: r.x, y: high ?? y1 });
    if (high !== undefined) line(r.a.id, { x: x1, y: high }, { x: r.x, y: high });
  }
  for (const r of p.rights) {
    const side = !outs(r.from).includes(r), lo = side ? box(r.src).y + box(r.src).h * aside(r) : r.from === 0 ? top(1) - 20 : bottom(r.from) + 20, hi = top(r.to) - (r.over ? 14 + ins(r.to).length * JOINT : 14);
    name(r.a.id, r.x, (lo + hi) / 2, lo, hi, r.from);
  }
  // back, at the left: first every line, so that no name covers one. What goes through the left side of the stage it is drawn in: straight there, under
  // the ones that stand at that side
  const sideOf = (c: Cell) => box(c).x, flats: { l: Left; ids: string[]; c: Cell; y: number; in: boolean }[] = [];
  for (const l of p.lefts) if (l.flat && !l.then) {
    if (l.from === end) l.to.forEach((c, i) => { for (const y of port(l, c, true, [l.ids[i]])) flats.push({ l, ids: [l.ids[i]], c, y, in: true }); });
    else for (const y of port(l, l.src, false)) flats.push({ l, ids: l.ids, c: l.src, y, in: false });
  }
  flats.sort((a, b) => a.y - b.y);
  const hidden = flats.filter((f) => edge && f.y < edge.shade + 6), round = new Map<typeof flats[number], Spot>();
  {
    let y = (edge?.shade ?? 0) + 10;
    for (const [i, f] of hidden.entries()) {
      while (flats.some((g) => !hidden.includes(g) && Math.abs(g.y - y) < 10)) y += 12;
      round.set(f, { x: f.l.valve ? f.l.x - VALVE - 14 : p.left - 30 - 10 * (hidden.length - 1 - i), y });
      y += 12;
    }
  }
  for (const f of flats) { const by = round.get(f); line(f.l.key, { x: FAR, y: by?.y ?? f.y }, { x: by?.x ?? sideOf(f.c), y: by?.y ?? f.y }); if (by) { line(f.l.key, by, { x: by.x, y: f.y }); line(f.l.key, { x: by.x, y: f.y }, { x: sideOf(f.c), y: f.y }); } }
  const ends = lefts.map((l) => {
    const tos = l.to.flatMap((c, i) => port(l, c, true, l.to.length === l.ids.length ? [l.ids[i]] : l.ids).map((y) => ({ c, i: c.row, y }))), far = tos.reduce((a, b) => (Math.abs(b.y - top(l.from)) > Math.abs(a.y - top(l.from)) ? b : a));
    const from = l.then ? [0] : port(l, l.src, false).sort((a, b) => (far.y < top(l.from) ? b - a : a - b)); // (several ways out of a stage: the others join on the way)
    return { l, tos, far, y0: from[0], more: from.slice(1) };
  });
  const leaves = (i: number) => !!edge && i === end; // straight down to the edge
  for (const e of ends) for (const { x, y } of [...(e.l.then ? [] : [e.y0, ...e.more].map((y) => ({ x: sideOut(e.l) ? sideOf(e.l.src) : outX(e.l), y }))), ...e.tos.filter((x) => !leaves(x.i)).map(({ c, y }) => ({ x: sideIn(e.l, c) ? sideOf(c) : inX(e.l, c), y }))]) line(e.l.key, { x: e.l.x, y }, { x, y });
  for (const f of flats) if (f.l.valve) { valves.set(f.l.valve, { x: f.l.x, y: f.y }); take(f.l.x, f.y, 2 * VALVE + 4, 2 * VALVE + 4); }
  for (const e of ends) if (e.l.valve) {
    const to = e.far.y < e.y0 ? -1 : 1, at = (y: number) => ({ x: e.l.x - VALVE, y: y - VALVE, w: 2 * VALVE, h: 2 * VALVE });
    let y = e.y0 + to * (VALVE + 14);
    for (let k = 1; k < 8 && hits(at(y), e.l.key, true) && Math.abs(e.far.y - y) > 2 * VALVE + 24; k++) y += to * 8; // off the lines that go to other squares
    valves.set(e.l.valve, { x: e.l.x, y });
    take(e.l.x, y, 2 * VALVE + 4, 2 * VALVE + 4);
  }
  /** Where a valve's other way begins: at its left; when the line itself goes on there, under it or over it. */
  const other = (l: Left, to: number): Spot => { const v = valves.get(l.then!)!, stays = p.lefts.some((x) => x.valve === l.then && x.flat); return stays ? { x: v.x, y: v.y + (to < v.y ? -1 : 1) * VALVE } : { x: v.x - VALVE, y: v.y }; };
  for (const { l, far, y0 } of ends) {
    const from = l.then ? other(l, far.y) : undefined;
    if (from) line(l.key, from, { x: l.x, y: from.y });
    line(l.key, { x: l.x, y: from?.y ?? y0 }, { x: l.x, y: far.y });
  }
  for (const { l, tos, far, y0, more: joins } of ends) {
    const x = l.x, from = l.then ? other(l, far.y) : undefined, start = from ? from.y : y0, one = { ids: l.ids, parcel: l.parcel, ...(l.then ? { dash: true as const } : {}) };
    /** From the lane into a square, and the head there. */
    const into = (c: Cell, y: number): { by: Spot[]; tip?: FlowLine["tip"] } => {
      if (leaves(c.row)) { for (const id of l.ids) through.bottom.set(id, [x]); return { by: [] }; }
      const b = box(c), k = stops(c, l.ids) ? 0 : share(c);
      if (sideIn(l, c)) return { by: [{ x, y }, { x: mix(b.x - 3 - TIP + 2, b.x, k), y }], ...(k < 1 ? { tip: { x: b.x - 3, y, right: true, ...(k ? { fade: 1 - k } : {}) } } : {}) };
      const at = inX(l, c), { y: to, tip } = enter(c, at, one);
      return { by: [{ x, y }, { x: at, y }, { x: at, y: to }], ...(tip ? { tip } : {}) };
    };
    const main = into(far.c, far.y), side = sideOf(l.src) - 3 * (1 - share(l.src)), begin: Spot[] = from ? [from] : sideOut(l) ? [{ x: side, y: start }] : [{ x: outX(l), y: leave(l.src) }, { x: outX(l), y: start }];
    lines.push({ ...one, d: way(...begin, ...(from?.x === x ? [] : [{ x, y: start }]), ...(leaves(far.i) ? [{ x, y: far.y }] : main.by)), ...(main.tip ? { tip: main.tip } : {}) });
    for (const o of tos) if (o !== far) { const { by, tip } = into(o.c, o.y); lines.push({ ids: l.ids, parcel: l.parcel, d: way(...(by.length ? by : [{ x, y: o.y }])), ...(tip ? { tip } : {}), joint: { x, y: o.y } }); }
    for (const y of joins) lines.push({ ...one, d: way({ x: side, y }, { x, y }), joint: { x, y } });
    const valve = l.valve ? valves.get(l.valve) : undefined, lo = Math.min(valve && far.y > y0 ? valve.y + VALVE : start, far.y), hi = Math.max(valve && far.y < y0 ? valve.y - VALVE : start, far.y);
    name(l.key, x, valve && far.y < y0 && hi - lo < 260 ? hi : (lo + hi) / 2, lo, hi, Math.min(l.from, ...l.to.map((c) => c.row)));
  }
  for (const f of flats) {
    const b = box(f.c), k = share(f.c), by = round.get(f), bend: Spot[] = by ? [{ x: FAR, y: by.y }, by, { x: by.x, y: f.y }] : [{ x: FAR, y: f.y }], one = { ids: f.ids, parcel: f.l.parcel };
    for (const id of f.ids) through.left.set(id, [...(through.left.get(id) ?? []), by?.y ?? f.y]);
    if (f.in) lines.push({ ...one, d: way(...bend, { x: mix(b.x - 3 - TIP + 2, b.x, k), y: f.y }), ...(k < 1 ? { tip: { x: b.x - 3, y: f.y, right: true, ...(k ? { fade: 1 - k } : {}) } } : {}) });
    else lines.push({ ...one, d: way({ x: b.x - 3 * (1 - k), y: f.y }, ...bend.reverse()) });
  }
  // a valve in the stage, its other way through the left side
  for (const l of p.lefts) if (l.flat && l.then) {
    const v = valves.get(l.then);
    if (!v) continue;
    through.left.set(l.ids[0], [v.y]);
    lines.push({ ids: l.ids, parcel: l.parcel, d: way({ x: v.x - VALVE, y: v.y }, { x: FAR, y: v.y }), dash: true });
  }
  const near = (h: number, from = -Infinity) => Math.min(Infinity, ...[...[...p.cells.values()].filter((c) => !isEdge(c)).map((c) => box(c)), ...taken.filter((q) => q.x > FAR / 2)].filter((q) => q.w && q.y < h && q.y + q.h > from).map((q) => q.x));
  const last = box(p.cells.get("end")!);
  return { tight, plan: { w: p.width, h: last.y + last.h + (edge ? 0 : 56), block: { x: p.block.x, y: at.blockY, w: p.block.w, h: at.blockEnd - at.blockY }, boxes, lines, labels, valves, heads, ...through, near } };
}
