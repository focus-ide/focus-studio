// The form "table": values decide, or one of them is wrong.
import { COLORS, colorAtEnd, esc, keyValue, rich, type Source } from "./text.js";

interface Column { op: string; t: string } // op: + = × − before every value of the column
interface Cell { t: string; want?: string; first?: boolean } // want: the value it should be; first: the first wrong one
interface Row { win: boolean; color: string; note: string; cells: Cell[] }
interface Table { cols: Column[]; rows: Row[] }

export function readTable(src: Source): Table {
  const m: Table = { cols: [], rows: [] };
  for (const l of src.body) {
    const kv = keyValue(l);
    if (kv?.[0] === "cols") {
      m.cols = kv[1].split("|").map((s) => { const q = /^([+=×*−-])\s+(.*)$/.exec(s.trim()); return q ? { op: q[1] === "*" ? "×" : q[1], t: q[2] } : { op: "", t: s.trim() }; });
      continue;
    }
    if (!m.cols.length) { src.err(l.n, 'cols: is missing above: "cols: name | value | value"'); break; }
    const q = /^(win|row)\b\s*:?\s+(.*)$/i.exec(l.t);
    const cells = (q ? q[2] : l.t).split("|").map((s): Cell => { const w = /^(.*?)\s*!=\s*(.+)$/.exec(s.trim()); return w ? { t: w[1], want: w[2] } : { t: s.trim() }; });
    if (cells.length !== m.cols.length) { src.err(l.n, `${cells.length} cells, but there are ${m.cols.length} columns`); continue; }
    const [name, color] = colorAtEnd(cells[0].t);
    cells[0].t = name;
    m.rows.push({ win: q?.[1].toLowerCase() === "win", color, cells, note: l.kids.map((k) => k.t.replace(/^note\s*:?\s*/i, "")).join(" ") });
  }
  if (m.cols.length && !m.rows.length) src.err(1, "no rows");
  const wrong = m.rows.flatMap((r) => r.cells).filter((c) => c.want !== undefined);
  if (wrong.length) wrong[0].first = true;
  else if (!m.rows.some((r) => r.win)) src.warn('nothing is marked: which row wins ("win ...") or which value is wrong ("5 != 6")?');
  if (m.cols.length > 7) src.warn(`${m.cols.length} columns: keep those that decide`);
  return m;
}

const YES = /^(yes|да|✓)$/i, NO = /^(no|нет|✗)$/i, NOTHING = /^(0|-|—|–)?$/; // i18n-ignore: words of a Russian picture

export function drawTable(src: Source, m: Table, el: HTMLElement, narrow: boolean) {
  const value = (c: Cell) => (YES.test(c.t) ? `<b class="y">✓</b> ${esc(c.t)}` : NO.test(c.t) ? `<b class="n">✕</b> ${esc(c.t)}` : c.t ? rich(c.t) : "—") +
    (c.want !== undefined ? `<small>${src.word("should be", "должно быть")} ${esc(c.want)}</small>` : ""); // i18n-ignore: words of a Russian picture
  const look = (c: Cell, j: number) => [c.want === undefined ? "" : c.first ? "bad" : "bad2", j && NOTHING.test(c.t) ? "dim" : "",
    j === m.cols.length - 1 && m.cols[j].op === "=" ? "sum" : ""].join(" ");
  const name = (r: Row) => `<span class="nm"${r.color ? ` style="--c:${COLORS[r.color]}"` : ""}>${rich(r.cells[0].t)}</span>${r.note ? `<em>${rich(r.note)}</em>` : ""}`;
  if (narrow && m.cols.length > 3) {
    const pair = (c: Cell, j: number) => `<div class="kv ${look(c, j)}"><span>${m.cols[j].op ? `<i>${m.cols[j].op}</i> ` : ""}${rich(m.cols[j].t)}</span><b>${value(c)}</b></div>`;
    el.innerHTML = `<div class="tc">${m.rows.map((r) => `<div class="tr${r.win ? " win" : ""}"><div class="tn">${name(r)}</div>` +
      `${r.cells.slice(1).map((c, j) => pair(c, j + 1)).join("")}</div>`).join("")}</div>`;
    return;
  }
  const numbers = m.cols.map((_, j) => j > 0 && m.rows.every((r) => /^[\d\s.,%+−-]*$/.test(r.cells[j].t)));
  const op = (c: Column) => (c.op ? `<i class="op">${c.op}</i>` : "");
  const head = m.cols.map((c, j) => `<th class="${numbers[j] ? "q" : ""}${c.op === "=" ? " sum" : ""}">${op(c)}${rich(c.t)}</th>`).join("");
  el.innerHTML = `<table><tbody><tr>${head}</tr>${m.rows.map((r) => `<tr class="${r.win ? "win" : ""}">${r.cells.map((c, j) =>
    `<td class="${numbers[j] ? "q " : ""}${look(c, j)}">${j ? `${op(m.cols[j])}<span>${value(c)}</span>` : name(r)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
