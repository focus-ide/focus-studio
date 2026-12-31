// What stands in the drawing of a scheme and what goes between it: the steps in rows from top to bottom, a folded stage as one of them, the names of the
// open ones beside the first of their steps. A line for all that goes the same way: down to the next row, past other rows, or back. The course goes along
// the arrows of the whole scheme. Plain data, nothing is drawn here.
import type { FlowArrow, FlowScheme, FlowSquare } from "../../flowTypes.js";
import { stagesAround } from "./flowHomes.js";
import { flowOrder, rowsOf } from "./flowRows.js";
import { type Drawn, type Level, type Stage, stagesOf } from "./flowStages.js";

/** A part of the drawing: the start, the end, a step, or a folded stage. */
export interface Item { id: string; row: number; col: number; of: number; q?: FlowSquare; stage?: Stage }
/** The name of an open stage: at the first of its steps. deep: so many stages lie around it; steps: the parts that lie in it. */
export interface Head { stage: Stage; row: number; deep: number; steps: string[] }
/** A parcel's name on a line, with the arrows it stands for ("<id>!": past a full valve). a: the first of them; all: it stands for these, of which one goes at a time. */
export interface Name { key: string; parcel: string; ids: string[]; a: FlowArrow; past?: true; all?: Name[] }
/** down: to the next row; past: to a farther one; back: up again, or to its own beginning. */
export interface Line { key: string; from: string; to: string; go: "down" | "past" | "back"; ids: string[]; parcel: string; over?: true; faint?: true }
/** Lines that share one way, with a branch for each to its own step: at the side of a part (hub) where more of them meet than can be told apart. end: they all
 *  come to it; else they take one and the same from it. */
export interface Trunk { hub: string; end: boolean; side: -1 | 1; lines: Line[] }
/** Names that stand together beside one of these lines. */
export interface Tag { key: string; names: Name[]; lines: string[] }
/** forks: lines with the same on them from one part to several: they leave it as one, with one name, and part where the first of them turns off. */
export interface Scene { rows: string[][]; items: Map<string, Item>; heads: Head[]; lines: Line[]; tags: Tag[]; trunks: Trunk[]; forks: Line[][] }
/** So many lines at one side of a part are still told apart; so many names on one line stand there each by itself. */
const CROWD = 3, NAMES = 2;
/** At which side a line goes that does not go down: a step of a pair is met from outside, what comes back goes at the left, what passes others at the right. */
export function sideOf(items: Map<string, Item>, l: Line): -1 | 1 {
  const pick = [items.get(l.from)!, items.get(l.to)!].find((x) => x.of > 1);
  return !pick || (pick.col && pick.col < pick.of - 1) ? (l.go === "past" ? 1 : -1) : pick.col ? 1 : -1;
}

const roads = new WeakMap<FlowScheme, Map<string, number>>();
/** What comes back to one step is one road: which number it has among those it runs beside or meets end to end, by its arrows. Looked at in the whole scheme
 *  with every stage open, so that a road keeps its number whatever is folded. */
export function roadsOf(s: FlowScheme): Map<string, number> {
  const known = roads.get(s);
  if (known) return known;
  const { items, lines } = sceneOf(s, () => true, () => true, new Set()), all = new Map<string, { top: number; end: number; no: number; ids: string[] }>(), out = new Map<string, number>();
  for (const l of lines) if (l.go === "back") {
    const top = items.get(l.to)!.row, x = all.get(l.to) ?? { top, end: top, no: 0, ids: [] };
    x.end = Math.max(x.end, items.get(l.from)!.row);
    x.ids.push(...l.ids);
    all.set(l.to, x);
  }
  const laid: { top: number; end: number; no: number }[] = [];
  for (const x of [...all.values()].sort((a, b) => a.top - b.top || b.end - a.end)) {
    const beside = new Set(laid.filter((y) => y.end >= x.top && y.top <= x.end).map((y) => y.no));
    while (beside.has(x.no)) x.no++;
    laid.push(x);
    for (const id of x.ids) out.set(id, x.no);
  }
  roads.set(s, out);
  return out;
}

/** open: whether a stage is, by its name; room: whether these fit into a row; went: by which arrows something has gone ("<id>!": past a full valve). */
export function sceneOf(s: FlowScheme, open: (stage: string) => boolean, room: (ids: string[]) => boolean, went: Set<string>): Scene {
  const items = new Map<string, Item>(), heads: Head[] = [], rows: string[][] = [["start"]], level = stagesOf(s);
  const stand = (ids: string[], more: (id: string) => Partial<Item> = () => ({})) => {
    ids.forEach((id, col) => items.set(id, { id, row: rows.length, col, of: ids.length, ...more(id) }));
    rows.push(ids);
  };
  const steps = (d: Drawn) => { for (const row of rowsOf(d, room).slice(1, -1)) stand(row, (id) => ({ q: s.squares.find((q) => q.id === id) })); };
  const walk = (l: Level, deep: number) => {
    for (const id of flowOrder(l.outer)) {
      const stage = l.stages.find((x) => x.id === id);
      if (!stage) { stand([id], () => ({ q: s.squares.find((q) => q.id === id) })); continue; }
      if (!open(stage.name)) { stand([id], () => ({ stage })); continue; }
      const head: Head = { stage, row: rows.length, deep, steps: [] };
      heads.push(head);
      if (stage.level) walk(stage.level, deep + 1); else steps(stage.scheme);
      head.steps = rows.slice(head.row).flat();
    }
  };
  items.set("start", { id: "start", row: 0, col: 0, of: 1 });
  if (level) walk(level, 0); else steps(s);
  stand(["end"]);

  /** Where a step is seen: itself, or the outermost folded stage around it. */
  const at = (id: string): string => {
    const around = level && stagesAround(s, s.squares.find((q) => q.id === id)?.stage).reverse().find((n) => !open(n));
    return around ? `stage/${around}` : id;
  };
  const ways = s.arrows.flatMap((a): Name[] & { from?: string }[] => [
    { key: a.id, parcel: a.parcel, ids: [a.id], a, from: at(a.from), to: at(a.to) },
    // where it goes past a full valve is told by the name of what comes back; it is drawn when something went there
    ...(a.then && went.has(`${a.id}!`) ? [{ key: `${a.id}!`, parcel: a.parcel, ids: [`${a.id}!`], a, past: true as const, from: at(a.from), to: at(a.then) }] : []),
  ] as (Name & { from: string; to: string })[]) as (Name & { from: string; to: string })[];
  const lines: Line[] = [], tags: Tag[] = [], names = new Map<string, Name[]>();
  // what is only brought along goes unseen where the same goes anyway
  const seen = ways.filter((w) => (w.from !== w.to || w.a.from === w.a.to) && !(w.a.context && ways.some((x) => x !== w && !x.a.context && x.from === w.from && (x.parcel === w.parcel || x.to === w.to))));
  for (const w of seen) {
    const from = items.get(w.from)!, to = items.get(w.to)!, go = to.row === from.row + 1 ? "down" : to.row > from.row ? "past" : "back";
    const same = lines.find((l) => l.from === w.from && l.to === w.to && l.go === go && !l.over === !w.past && (go !== "back" || (l.parcel === w.parcel && !w.a.rounds && !names.get(l.key)![0].a.rounds)));
    const line = same ?? { key: w.key, from: w.from, to: w.to, go, ids: [], parcel: w.parcel, ...(w.past ? { over: true as const } : {}), ...(w.a.context ? { faint: true as const } : {}) };
    if (!same) { lines.push(line); names.set(line.key, []); }
    line.ids.push(...w.ids);
    if (!w.a.context) delete line.faint;
    const has = names.get(line.key)!.find((n) => n.parcel === w.parcel);
    if (has) has.ids.push(...w.ids); else names.get(line.key)!.push({ key: w.key, parcel: w.parcel, ids: [...w.ids], a: w.a, ...(w.past ? { past: true as const } : {}) });
  }
  // the same from one to several of the next row, or from several to one: told once
  const what = (l: Line) => names.get(l.key)!.map((n) => `${n.parcel}${n.past ? "!" : ""}`).sort().join("\n"), done = new Set<Line>(), trunks: Trunk[] = [];
  const meet = new Map<string, Trunk[]>();
  for (const l of lines) if (l.go !== "down") for (const end of [false, true]) {
    const side = sideOf(items, l), hub = end ? l.to : l.from, way = Math.sign(items.get(end ? l.from : l.to)!.row - items.get(hub)!.row), key = `${hub} ${side}`, all = meet.get(key) ?? [];
    const same = way ? all.find((t) => t.end === end && Math.sign(items.get(end ? t.lines[0].from : t.lines[0].to)!.row - items.get(hub)!.row) === way && t.lines[0].go === l.go && (end || what(t.lines[0]) === what(l))) : undefined;
    if (same) same.lines.push(l); else all.push({ hub, end, side, lines: [l] });
    meet.set(key, all);
  }
  // (where it is so once, all of the drawing is: the same drawn in two ways would look like two things)
  const crowd = [...meet.values()].some((all) => all.reduce((n, t) => n + t.lines.length, 0) > CROWD);
  if (crowd) for (const t of [...meet.values()].flat().sort((a, b) => b.lines.length - a.lines.length)) {
    const own = t.lines.filter((l) => !trunks.some((x) => x.lines.includes(l)));
    if (own.length > 1) trunks.push({ ...t, lines: own });
  }
  const forks = [...meet.values()].flat().filter((t) => !t.end).map((t) => t.lines.filter((l) => !trunks.some((x) => !x.end && x.lines.includes(l)) && names.get(l.key)!.every((n) => !n.a.rounds))).filter((all) => all.length > 1);
  for (const l of lines) {
    if (done.has(l)) continue;
    const down = l.go === "down" ? lines.filter((x) => !done.has(x) && x.go === "down" && items.get(x.from)!.row === items.get(l.from)!.row && what(x) === what(l)) : [];
    const group = [down.filter((x) => x.from === l.from), down.filter((x) => x.to === l.to), trunks.find((t) => !t.end && t.lines.includes(l))?.lines ?? [], forks.find((x) => x.includes(l)) ?? []].sort((a, b) => b.length - a.length)[0], all = group.length > 1 ? group : [l];
    for (const x of all) done.add(x);
    const each = names.get(l.key)!.map((n): Name => ({ ...n, ids: all.flatMap((x) => names.get(x.key)!.find((y) => y.parcel === n.parcel)?.ids ?? []) }));
    tags.push({ key: l.key, lines: all.map((x) => x.key), names: l.go !== "back" && each.length > NAMES ? [{ ...each[0], ids: each.flatMap((n) => n.ids), all: each }] : each });
  }
  return { rows, items, heads, lines, tags, trunks, forks };
}
/** Lines that lie on one another somewhere, by one of them: those of one trunk or fork, and those these meet in another. */
export function bundles({ lines, trunks, forks }: Scene): Line[][] {
  const out: Set<Line>[] = [];
  for (const all of [...trunks.map((t) => t.lines), ...forks]) {
    const met = out.filter((x) => all.some((l) => x.has(l)));
    for (const x of met) out.splice(out.indexOf(x), 1);
    out.push(new Set([...met.flatMap((x) => [...x]), ...all]));
  }
  return out.map((x) => lines.filter((l) => x.has(l)));
}
