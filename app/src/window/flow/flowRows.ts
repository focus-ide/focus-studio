// The steps of a scheme in rows from top to bottom: each after all that lead down to it, those that begin at the same time side by side. Plain data,
// nothing is drawn here.
import type { FlowArrow, FlowScheme } from "../../flowTypes.js";

/** past: what comes by it went past a full valve of a stage. */
export type Way = FlowArrow & { past?: true };
type Laid = Omit<FlowScheme, "arrows"> & { arrows: Way[] };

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
export function rowsOf(s: Laid, room: (ids: string[]) => boolean): string[][] {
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
