// The form "compare": the same scene before and after, line by line.
import { esc, keyValue, rich, type Line, type Source } from "./text.js";

type Mark = "" | "-" | "+" | "~";
interface Row { depth: number; mark: Mark; before: string; after: string; head: boolean }
interface Compare { heads: string[]; rows: Row[] }

export function readCompare(src: Source): Compare {
  const m: Compare = { heads: [src.word("Before", "Было"), src.word("After", "Стало")], rows: [] }; // i18n-ignore: words of a Russian picture
  const walk = (lines: Line[], depth: number, inherited: Mark) => {
    for (const l of lines) {
      const kv = depth === 0 ? keyValue(l) : undefined;
      if (kv?.[0] === "heads") {
        const heads = kv[1].split("|").map((s) => s.trim());
        if (heads.length === 2) m.heads = heads; else src.err(l.n, 'heads: two names, "heads: Before | After"');
        continue;
      }
      const q = /^([-+~])\s+(.*)$/.exec(l.t), mark = q ? q[1] as Mark : inherited, t = q ? q[2] : l.t;
      const row: Row = { depth, mark, before: t, after: t, head: l.kids.length > 0 };
      if (mark === "~") {
        const sides = t.split(/\s*=>\s*/);
        if (sides.length !== 2) { src.err(l.n, 'a change is "~ old => new"'); continue; }
        [row.before, row.after] = sides;
      }
      m.rows.push(row);
      walk(l.kids, depth + 1, mark === "~" ? "" : mark);
    }
  };
  walk(src.body, 0, "");
  if (!m.rows.some((r) => r.mark)) src.err(1, 'nothing differs: mark lines with "- gone", "+ new", "~ old => new"');
  else if (m.rows.length > 5 && m.rows.every((r) => r.mark)) src.warn("everything is marked as different: keep a few unchanged lines, they show where the change sits");
  if (m.rows.length > 16) src.warn(`${m.rows.length} lines: keep those around the change`);
  return m;
}

const LOOK: Record<Mark, string> = { "": "sm", "-": "rm", "+": "ad", "~": "ch" };
const SIGN: Record<Mark, string> = { "": "", "-": "−", "+": "+", "~": "→" };

export function drawCompare(_src: Source, m: Compare, el: HTMLElement, narrow: boolean) {
  const cell = (r: Row, side: "a" | "b", extra = "") => {
    const none = (side === "a" && r.mark === "+") || (side === "b" && r.mark === "-");
    return `<div class="cr ${side} ${none ? "no" : LOOK[r.mark]}${extra}${r.head ? " hd" : ""}">${'<i class="in"></i>'.repeat(r.depth)}` +
      `<span>${none ? "\u00a0" : rich(side === "a" ? r.before : r.after)}</span></div>`;
  };
  if (narrow) {
    el.innerHTML = `<div class="cn">${m.rows.map((r) => r.mark === "~" ? cell(r, "a", " old") + cell(r, "b") : cell(r, r.mark === "-" ? "a" : "b")).join("")}</div>`;
    return;
  }
  const sign = (r: Row) => `<i class="cm ${r.mark === "+" ? "y" : r.mark === "-" ? "n" : ""}">${SIGN[r.mark]}</i>`;
  el.innerHTML = `<div class="cg"><div class="ch0">${esc(m.heads[0])}</div><i class="cm">→</i><div class="ch0">${esc(m.heads[1])}</div>` +
    `${m.rows.map((r) => cell(r, "a") + sign(r) + cell(r, "b")).join("")}</div>`;
}
