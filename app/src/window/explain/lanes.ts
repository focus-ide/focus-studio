// The form "lanes": several parties act in turn, a message goes from one to another, somebody waits.
import { COLORS, chip, ids, items, keyValue, near, number, paint, rich, take, warnLong, type Item, type Source } from "./text.js";

interface Part { kind: string; when: string; t: string } // under a line: shows, or, waits, blocked, note
interface Row { from: Item; to?: Item; t: string; waits: boolean; num: number; parts: Part[] }
interface Lanes { who: Item[]; rows: Row[] }

const AFTER_NAME = /^\s*($|:|->|→|>)/;

export function readLanes(src: Source): Lanes {
  const m: Lanes = { who: [], rows: [] };
  for (const l of src.body) {
    const kv = keyValue(l);
    if (kv?.[0] === "who") { m.who = items(src, l, kv[1]); paint(m.who); continue; }
    if (!m.who.length) { src.err(l.n, 'who: is missing above: "who: You | Server | Mail"'); break; }
    const wait = /^wait\s+(.*)$/i.exec(l.t), s = wait ? wait[1] : l.t, from = take(m.who, s, AFTER_NAME);
    if (!from) { src.err(l.n, `"${s.slice(0, 40)}": a line begins with a name from who${near(s.split(/[:>]/)[0].trim(), ids(m.who))}`); continue; }
    const row: Row = { from: from[0], t: from[1], waits: !!wait, num: m.rows.length + 1, parts: [] };
    const arrow = /^\s*(?:->|→|>)\s*(.*)$/.exec(from[1]);
    if (arrow) {
      const to = take(m.who, arrow[1], AFTER_NAME);
      if (!to) { const name = arrow[1].split(":")[0]; src.err(l.n, `unknown receiver "${name}"${near(name, ids(m.who))}`); continue; }
      if (to[0] === row.from) { src.err(l.n, 'a message to itself: write "name: what it does"'); continue; }
      row.to = to[0];
      row.t = to[1];
    }
    row.t = row.t.replace(/^\s*:\s*/, "");
    if (!row.t && !l.kids.length) src.err(l.n, "what happens here? text after the colon");
    warnLong(src, l, row.t);
    for (const k of l.kids) {
      const q = /^(shows|or|waits|blocked|note)\b\s*:?\s*(.*)$/i.exec(k.t);
      if (!q) { src.err(k.n, `"${k.t.slice(0, 40)}": under a line only shows, or, waits, blocked, note`); continue; }
      const kind = q[1].toLowerCase(), z = kind === "shows" || kind === "note" ? null : /^(.*?[^:])\s*:\s+(.+)$/.exec(q[2]);
      if (!q[2]) { src.err(k.n, `${kind} is empty`); continue; }
      row.parts.push({ kind, when: z ? z[1] : "", t: z ? z[2] : q[2] });
    }
    m.rows.push(row);
  }
  if (!m.rows.length && !src.failed) src.err(1, 'nothing happens: add lines "A > B: message" and "A: what it does"');
  for (const w of m.who) if (!m.rows.some((r) => r.from === w || r.to === w)) src.warn(`"${w.id}" does nothing: is it needed?`);
  if (m.who.length > 5) src.warn(`${m.who.length} lanes: more than 5 are hard to read`);
  if (m.rows.length > 12) src.warn(`${m.rows.length} lines: keep the main story, the rest goes to notes`);
  if (!m.rows.some((r) => r.parts.some((p) => p.kind === "shows" || p.kind === "or")))
    src.warn('no real text anywhere: add "shows" with what is really sent or seen, one concrete example explains more than names of actions');
  return m;
}

const ICONS: Record<string, string> = { waits: '<i class="ic">⏸︎</i>', blocked: '<i class="ic">✕</i>' };
const parts = (r: Row) => r.parts.map((p) => p.kind === "note" ? `<div class="pn">${rich(p.t)}</div>`
  : p.kind === "shows" ? `<div class="mono">${rich(p.t)}</div>`
  : `<div class="pt ${p.kind}">${p.when ? `<b>${ICONS[p.kind] ?? ""}${rich(p.when)}</b>` : ""}<span>${rich(p.t)}</span></div>`).join("");

export function drawLanes(_src: Source, m: Lanes, el: HTMLElement, narrow: boolean, width: number) {
  if (narrow) {
    el.innerHTML = `<div class="ln">${m.rows.map((r) => `<div class="lr${r.waits ? " wt" : ""}">${number(r.num)}<div>` +
      `<div class="wh">${chip(r.from)}${r.to ? `<i>→</i>${chip(r.to)}` : ""}</div><div class="lt">${rich(r.t)}</div>${parts(r)}</div></div>`).join("")}</div>`;
    return;
  }
  const lane = width / m.who.length, middle = (i: number) => (i + 0.5) * lane;
  let html = `<div class="lh">${m.who.map((w) => `<div style="width:${lane}px"><span class="lane" style="--c:${COLORS[w.color]}">${rich(w.title)}</span></div>`).join("")}</div>` +
    m.who.map((w, i) => `<div class="ll" style="left:${middle(i)}px;--c:${COLORS[w.color]}"></div>`).join("");
  for (const r of m.rows) {
    const i = m.who.indexOf(r.from), color = `--c:${COLORS[r.from.color]}`;
    if (!r.to) {
      const w = Math.min(lane - 14, 330);
      html += `<div class="act${r.waits ? " wt" : ""}" style="margin-left:${middle(i) - w / 2}px;width:${w}px;${color}">` +
        `<div class="ab">${number(r.num)}<span>${rich(r.t)}</span></div>${parts(r)}</div>`;
      continue;
    }
    const j = m.who.indexOf(r.to), left = Math.min(i, j);
    html += `<div class="msg ${j > i ? "r" : "l"}" style="margin-left:${middle(left)}px;width:${Math.abs(j - i) * lane}px;${color}">` +
      `<div class="mt">${number(r.num)}<span>${rich(r.t)}</span></div><div class="mln"></div><div class="mp">${parts(r)}</div></div>`;
  }
  el.innerHTML = `<div class="lanes">${html}</div>`;
}
