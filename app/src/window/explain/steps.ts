// The forms "steps" (things move between places; the state is drawn after every step) and "flow" (choices only).
import {
  COLORS, chip, esc, find, ids, items, keyValue, near, number, paint, rich, take, warnLong,
  type Item, type Line, type Source,
} from "./text.js";

type State = Map<Item, Set<Item>>; // place -> the things there
interface ExitBox { kind: string; t: string; list?: string[] }
interface Exit { answer: string; boxes: ExitBox[] }
interface Row {
  kind: string; t: string; note?: string; num?: number;
  /** The label "before" or "after" over the box. */
  tag?: string;
  moves: { thing: Item; from: Item; to: Item; copy: boolean }[];
  added: { thing: Item; place: Item }[];
  gone: { thing: Item; place: Item }[];
  exits: Exit[];
  /** The answer that goes straight down. */
  yes?: string;
  state?: State;
}
interface Bracket { t: string; out: string; from: number; to: number }
interface Steps { places: Item[]; things: Item[]; rows: Row[]; brackets: Bracket[]; before?: State }

const KINDS = ["start", "step", "ask", "done", "stop", "bracket"];
const ARROW = /\s*(?:->|→)\s*/;
const newRow = (kind: string, t: string): Row => ({ kind, t, moves: [], added: [], gone: [], exits: [] });
const isIdle = (r: Row) => !r.moves.length && !r.added.length && !r.gone.length;

export function readSteps(src: Source): Steps {
  const m: Steps = { places: [], things: [], rows: [], brackets: [] };
  const now: State = new Map();
  const copyState = (): State => new Map(m.places.map((p) => [p, new Set(now.get(p))]));
  let steps = 0;

  const action = (l: Line, s: string, row: Row): undefined => {
    const a = /^(move|copy|put|remove|clear)\s+(.*)$/i.exec(s);
    if (!a) return src.err(l.n, `"${s}": an action is move, copy, put, remove or clear`);
    const verb = a[1].toLowerCase(), place = (name: string) => find(m.places, name.replace(/^(to|in|from)\s+/i, ""));
    const noPlace = (name: string) => src.err(l.n, `unknown place "${name}"${near(name, ids(m.places))}`);
    if (verb === "clear") {
      const p = place(a[2]);
      if (!p) return noPlace(a[2]);
      if (!now.get(p)!.size) src.warn(`line ${l.n}: "${p.title}" is already empty`);
      for (const thing of now.get(p)!) row.gone.push({ thing, place: p });
      now.get(p)!.clear();
      return;
    }
    const things: Item[] = [];
    let rest = a[2];
    for (let k = take(m.things, rest); k; k = take(m.things, rest)) { things.push(k[0]); rest = k[1]; }
    if (!things.length) return src.err(l.n, `unknown thing in "${a[2]}"${near(rest.split(/[\s,>]/)[0], ids(m.things))}`);
    const ends = rest.split(/\s*(?:->|→|>)\s*/);
    if (ends.length > 2) return src.err(l.n, "one arrow in an action: thing place > place");
    if (verb === "move" || verb === "copy") {
      if (ends.length < 2) return src.err(l.n, `${verb} needs two places: ${verb} ${things[0].id} from > to`);
      const from = place(ends[0]), to = place(ends[1]);
      if (!from || !to) return noPlace(from ? ends[1] : ends[0]);
      for (const thing of things) {
        if (!now.get(from)!.has(thing)) { src.err(l.n, `"${thing.title}" is not in "${from.title}" at this moment`, true); continue; }
        if (now.get(to)!.has(thing)) src.warn(`line ${l.n}: "${thing.title}" is already in "${to.title}"`);
        if (verb === "move") now.get(from)!.delete(thing);
        now.get(to)!.add(thing);
        row.moves.push({ thing, from, to, copy: verb === "copy" });
      }
      return;
    }
    const name = ends.at(-1)!.trim(), p = place(name);
    if (!p && (verb === "put" || name)) return noPlace(name);
    for (const thing of things) {
      if (verb === "put") {
        if (now.get(p!)!.has(thing)) src.warn(`line ${l.n}: "${thing.title}" is already in "${p!.title}"`);
        now.get(p!)!.add(thing);
        row.added.push({ thing, place: p! });
        continue;
      }
      const from = (p ? [p] : m.places).filter((x) => now.get(x)!.has(thing));
      if (!from.length) src.err(l.n, `"${thing.title}" is not ${p ? `in "${p.title}"` : "anywhere"} at this moment`, true);
      for (const x of from) { now.get(x)!.delete(thing); row.gone.push({ thing, place: x }); }
    }
  };

  const answer = (l: Line, row: Row): undefined => {
    const a = /^(.{0,40}?)\s*(?:->|→)\s*(.*)$/.exec(l.t);
    if (!a) return src.err(l.n, 'under ask go its answers: "no -> stop text", "no -> done text", "no -> step text", "no -> back to ..."');
    const word = src.ru ? ({ yes: "да", no: "нет" }[a[1].toLowerCase()] ?? a[1]) : a[1]; // i18n-ignore: words of a Russian picture
    const box = (t: string): ExitBox => {
      const k = /^(step|stop|done|back)\b\s*:?\s*(.*)$/i.exec(t);
      return k ? { kind: k[1].toLowerCase(), t: k[2] } : { kind: "step", t };
    };
    if (/^next\b/i.test(a[2])) { row.yes = word; return; }
    const boxes = a[2] ? [box(a[2])] : [];
    for (const k of l.kids) {
      const item = /^[-•]\s+(.*)$/.exec(k.t);
      if (item && boxes.length) (boxes.at(-1)!.list ??= []).push(item[1]); else boxes.push(box(k.t));
    }
    if (!boxes.length || boxes.some((b) => !b.t)) return src.err(l.n, "this answer leads nowhere: say what happens");
    row.exits.push({ answer: word, boxes });
  };

  /** places:, things:, before: */
  const heading = (l: Line, key: string, value: string): undefined => {
    if (src.form === "flow") return src.err(l.n, `${key} belongs to the form "steps"`);
    if (m.rows.length) src.err(l.n, `${key}: goes before the first step`);
    if (key === "places") { m.places = items(src, l, value); for (const p of m.places) now.set(p, new Set()); return; }
    if (key === "things") { m.things = items(src, l, value); paint(m.things); return; }
    for (const part of value.split(/[|;]/).filter((x) => x.trim())) {
      const [name, list = ""] = part.split("=").map((x) => x.trim()), p = find(m.places, name);
      if (!p) { src.err(l.n, `unknown place "${name}"${near(name, ids(m.places))}`); continue; }
      let rest = list;
      while (rest) {
        const k = take(m.things, rest);
        if (!k) { src.err(l.n, `unknown thing "${rest}"${near(rest.split(/[\s,]/)[0], ids(m.things))}`); break; }
        now.get(p)!.add(k[0]);
        rest = k[1];
      }
    }
    m.before = copyState();
  };

  const walk = (lines: Line[], inBracket: boolean) => {
    for (const l of lines) {
      const kv = keyValue(l);
      if (kv && !inBracket && ["places", "things", "before"].includes(kv[0])) { heading(l, kv[0], kv[1]); continue; }
      const k = new RegExp(`^(${KINDS.join("|")})\\b\\s*:?\\s*(.*)$`, "i").exec(l.t);
      if (!k) {
        src.err(l.n, `"${l.t.slice(0, 40)}": a line begins with ${KINDS.join(", ")}` + (kv ? near(kv[0], ["places", "things", "before", ...KINDS]) : ""));
        continue;
      }
      const kind = k[1].toLowerCase();
      if (kind === "bracket") {
        if (inBracket) { src.err(l.n, "a bracket inside a bracket: one level is enough"); continue; }
        const [t, out = ""] = k[2].split(ARROW), from = m.rows.length;
        walk(l.kids, true);
        if (m.rows.length === from) src.err(l.n, "the bracket is empty: indent its steps under it");
        else m.brackets.push({ t, out, from, to: m.rows.length - 1 });
        continue;
      }
      const [t, inline] = k[2].split(/\s*=>\s*/), row = newRow(kind, t);
      warnLong(src, l, t);
      if (!t) src.err(l.n, `${kind} has no text`);
      if (kind === "step") row.num = ++steps;
      m.before ??= m.places.length ? copyState() : undefined;
      const actions: [Line, string][] = (inline ?? "").split(";").map((s) => [l, s.trim()]);
      for (const c of l.kids) {
        if (kind === "ask") answer(c, row);
        else if (/^note\b/i.test(c.t)) row.note = c.t.replace(/^note\s*:?\s*/i, "");
        else actions.push(...c.t.split(";").map((s): [Line, string] => [c, s.trim()]));
      }
      const real = actions.filter(([, s]) => s);
      if (real.length && !m.places.length) src.err(real[0][0].n, src.form === "flow"
        ? 'flow has no places; use the form "steps" when things move' : "places: is missing above");
      else for (const [c, s] of real) action(c, s, row);
      if (m.places.length) row.state = copyState();
      if (kind === "ask") {
        if (!row.exits.length) src.err(l.n, 'a question with one way out: add "no -> stop ..." under it (or "no -> step ...": a side step, then the flow goes on)');
        // one way out is named: the way down is the opposite
        const only = row.exits.length === 1 ? row.exits[0].answer.toLowerCase() : "";
        row.yes ??= { "нет": "да", "да": "нет", no: "yes", yes: "no" }[only]; // i18n-ignore: words of a Russian picture
      }
      m.rows.push(row);
    }
  };
  walk(src.body, false);
  check(src, m);
  return m;
}

function check(src: Source, m: Steps) {
  if (!m.rows.length) src.err(1, "no steps");
  if (src.form === "steps" && !m.places.length) src.err(1, "steps needs places: and things: (without them it is a flow)");
  const states = [m.before, ...m.rows.map((r) => r.state)];
  for (const t of m.things) if (!states.some((s) => s && [...s.values()].some((x) => x.has(t)))) src.warn(`thing "${t.id}" is never used`);
  for (const p of m.places) if (!states.some((s) => s?.get(p)?.size)) src.warn(`place "${p.id}" stays empty: is it needed?`);
  const steps = m.rows.filter((r) => r.kind === "step"), idle = m.places.length ? steps.filter(isIdle).length : 0;
  if (idle * 2 > steps.length) src.warn(`${idle} of ${steps.length} steps change nothing in the places: is it a flow or lanes?`);
  if (steps.length > 9) src.warn(`${steps.length} steps: more than 9 are not read; join some or draw two pictures`);
  if (src.form === "flow" && m.rows.length > 3 && !m.rows.some((r) => r.kind === "ask"))
    src.warn(`${m.rows.length} equal boxes in a chain: this is a list. What moves (steps), who does it (lanes), which values change (table)?`);
}

// ---------- drawing ----------

const box = (r: Row, attr = "") => `<div class="bx ${r.kind}" ${attr}>${r.kind === "ask" ? '<svg class="hex"></svg>' : ""}${number(r.num)}` +
  `<span>${rich(r.t)}${r.note ? `<small>${rich(r.note)}</small>` : ""}</span></div>`;
const exitBoxes = (x: Exit) => `<div class="ex">${x.boxes.map((b) => `<div class="bx ${b.kind}">${b.kind === "back" ? '<i class="ic">↩</i>' : ""}` +
  `<span>${rich(b.t)}${b.list ? `<ul>${b.list.map((t) => `<li>${rich(t)}</li>`).join("")}</ul>` : ""}</span></div>`).join('<i class="dn">↓</i>')}</div>`;
/** The last box of a side way is a step: the flow goes on from it. */
const comesBack = (x: Exit) => x.boxes.at(-1)!.kind === "step";

/** What lies in a place in this row: what came, what left, and quietly what was there. */
function cell(m: Steps, r: Row, place: Item, full: boolean) {
  let html = "";
  for (const thing of m.things) {
    const here = r.state!.get(place)!.has(thing);
    const came = r.moves.some((x) => x.thing === thing && x.to === place) || r.added.some((x) => x.thing === thing && x.place === place);
    const left = !here && (r.moves.some((x) => x.thing === thing && x.from === place && !x.copy) || r.gone.some((x) => x.thing === thing && x.place === place));
    if (here || left) html += `<span class="slot" data-t="${m.things.indexOf(thing)}">${chip(thing, left ? "gone" : came ? "new" : full ? "" : "old")}</span>`;
  }
  const changed = r.moves.some((x) => x.to === place || (x.from === place && !x.copy)) || [...r.added, ...r.gone].some((x) => x.place === place);
  return { html, changed };
}

export function drawSteps(src: Source, m: Steps, el: HTMLElement, narrow: boolean) {
  const rows = [...m.rows], brackets = m.brackets.map((b) => ({ ...b }));
  if (m.places.length) { // the states before and after: rows of their own, or the start and the end carry them
    const before = src.word("Before", "Было"), after = src.word("After", "Стало"); // i18n-ignore: words of a Russian picture
    if (rows[0].kind === "start" && isIdle(rows[0])) rows[0] = { ...rows[0], tag: before };
    else {
      rows.unshift({ ...newRow("state", before), state: m.before });
      for (const b of brackets) { b.from++; b.to++; }
    }
    const last = rows.at(-1)!;
    if (last.kind === "done") rows[rows.length - 1] = { ...last, tag: after };
    else rows.push({ ...newRow("state", after), state: last.state });
  }
  if (narrow) drawNarrow(m, rows, brackets, el); else drawWide(m, rows, brackets, el);
  el.querySelectorAll(".hex").forEach((hex) => {
    const b = hex.parentElement!, w = b.offsetWidth, h = b.offsetHeight, c = Math.min(18, h / 2.6);
    hex.setAttribute("viewBox", `0 0 ${w} ${h}`);
    hex.innerHTML = `<polygon points="${c},1 ${w - c},1 ${w - 1},${h / 2} ${w - c},${h - 1} ${c},${h - 1} 1,${h / 2}"/>`;
  });
}

/** One column: the places a step changed are listed under it. */
function drawNarrow(m: Steps, rows: Row[], brackets: Bracket[], el: HTMLElement) {
  let html = "";
  rows.forEach((r, i) => {
    const b = brackets.find((x) => i >= x.from && i <= x.to), full = r.kind === "state" || !!r.tag;
    let places = r.tag ? `<div class="tagn">${r.tag}</div>` : "";
    if (r.state && r.kind !== "ask") for (const p of m.places) {
      const c = cell(m, r, p, full);
      if (full || c.changed) places += `<div class="pl"><em>${esc(p.title)}</em><div>${c.html || "<u>—</u>"}</div></div>`;
    }
    html += `<div class="nr${b ? " br" : ""}">${box(r)}${places ? `<div class="pls">${places}</div>` : ""}` +
      `${r.exits.map((x) => `<div class="nx"><b>${rich(x.answer)} →</b>${exitBoxes(x)}</div>`).join("")}</div>`;
    if (b && i === b.to) html += `<div class="brn"><b>${rich(b.t)}</b>${b.out ? `<span>${rich(b.out)}</span>` : ""}</div>`;
    if (i < rows.length - 1) html += `<div class="con${b && i < b.to ? " br" : ""}">${r.yes ? `<b>${rich(r.yes)}</b>` : ""}</div>`;
  });
  el.innerHTML = `<div class="nar">${html}</div>`;
}

/** The boxes in one column, the places beside them; the arrows are drawn over the laid out grid. */
function drawWide(m: Steps, rows: Row[], brackets: Bracket[], el: HTMLElement) {
  const n = m.places.length, main = brackets.length ? 3 : 1, top = n ? 2 : 1;
  const columns = (brackets.length ? "minmax(150px,190px) 26px " : "") + (n ? `minmax(230px,1.25fr) repeat(${n},minmax(130px,1fr))`
    : rows.some((r) => r.exits.length) ? "minmax(260px,430px) 104px minmax(220px,1fr)" : "minmax(260px,520px)");
  const at = (row: string | number, column: string | number) => `style="grid-row:${row};grid-column:${column}"`;
  let html = m.places.map((p, i) => `<div class="ph" ${at(1, main + 1 + i)}>${esc(p.title)}</div>` +
    `<div class="band" ${at(`1/${rows.length + 2}`, main + 1 + i)}></div>`).join("");
  rows.forEach((r, i) => {
    const full = r.kind === "state" || !!r.tag;
    html += `<div class="sc" ${at(top + i, main)}>${r.tag ? `<div class="tag">${r.tag}</div>` : ""}${box(r, `data-row="${i}"`)}</div>`;
    if (r.state && r.kind !== "ask" && (full || !isIdle(r))) m.places.forEach((p, k) => {
      html += `<div class="cell" data-cell="${i}:${k}" ${at(top + i, main + 1 + k)}>${cell(m, r, p, full).html || (full ? "<u>—</u>" : "")}</div>`;
    });
    if (r.exits.length) html += `<div class="exs" data-exits="${i}" ${at(top + i, n ? `${main + 1}/${main + 1 + n}` : main + 2)}>${r.exits.map(exitBoxes).join("")}</div>`;
  });
  for (const b of brackets) {
    const span = `${top + b.from}/${top + b.to + 1}`;
    html += `<div class="brt" ${at(span, 1)}><div><b>${rich(b.t)}</b>${b.out ? `<span>${rich(b.out)}</span>` : ""}</div></div><div class="brl" ${at(span, 2)}></div>`;
  }
  el.innerHTML = `<div class="grid${n ? " pl" : ""}" style="grid-template-columns:${columns}">${html}<svg class="ov"></svg></div>`;
  const grid = el.firstElementChild!;
  grid.querySelector(".ov")!.innerHTML = arrows(m, rows, grid);
}

interface Rect { l: number; r: number; t: number; b: number; x: number; y: number }
/** An arrow along `d` with its head at (x, y), pointing to (ux, uy). */
const arrow = (d: string, x: number, y: number, ux: number, uy: number, cls: string, color = "") => {
  const head = `M${x},${y}L${x - ux * 8 - uy * 4.5},${y - uy * 8 + ux * 4.5}L${x - ux * 8 + uy * 4.5},${y - uy * 8 - ux * 4.5}Z`;
  return `<g class="ar ${cls}" ${color ? `style="--c:${color}"` : ""}><path d="${d}"/><path class="hd" d="${head}"/></g>`;
};
const label = (x: number, y: number, t: string, anchor = "start") => `<text class="al" x="${x}" y="${y}" text-anchor="${anchor}">${esc(t)}</text>`;

function arrows(m: Steps, rows: Row[], grid: Element): string {
  const o = grid.getBoundingClientRect();
  const rect = (e: Element): Rect => {
    const b = e.getBoundingClientRect(), l = b.left - o.left, t = b.top - o.top;
    return { l, t, r: l + b.width, b: t + b.height, x: l + b.width / 2, y: t + b.height / 2 };
  };
  const boxes = rows.map((_, i) => rect(grid.querySelector(`[data-row="${i}"]`)!));
  let s = "";
  rows.forEach((r, i) => {
    const a = boxes[i], next = boxes[i + 1];
    if (next && r.kind !== "stop") {
      s += arrow(`M${next.x},${a.b + 3}L${next.x},${next.t - 4}`, next.x, next.t - 3, 0, 1, "main");
      const left = r.exits.some(comesBack); // the way back comes from the right
      if (r.yes) s += label(next.x + (left ? -9 : 9), (a.b + next.t) / 2 + 4, r.yes, left ? "end" : "start");
    }
    grid.querySelectorAll(`[data-exits="${i}"] .ex`).forEach((e, k) => {
      const q = rect(e.firstElementChild!), level = Math.abs(q.y - a.y) < 14, y = level ? a.y : q.y, x = a.r + 22, v = y > a.y ? 1 : -1;
      const line = level ? `M${a.r + 3},${y}L${q.l - 5},${y}`
        : `M${a.r + 3},${a.y}L${x - 8},${a.y}Q${x},${a.y} ${x},${a.y + 8 * v}L${x},${y - 8 * v}Q${x},${y} ${x + 8},${y}L${q.l - 5},${y}`;
      s += arrow(line, q.l - 4, y, 1, 0, "side") + label((x + q.l) / 2 - 4, y - 8, r.exits[k].answer, "middle");
      if (!next || !comesBack(r.exits[k])) return;
      const z = rect(e.lastElementChild!), y2 = Math.max(z.b + 10, next.t - 13), x2 = z.l + 30;
      s += arrow(`M${x2},${z.b + 2}L${x2},${y2 - 8}Q${x2},${y2} ${x2 - 8},${y2}L${next.x + 8},${y2}`, next.x + 4, y2, -1, 0, "side");
    });
    for (const { thing, from, to, copy } of r.moves) {
      const fi = m.places.indexOf(from), ti = m.places.indexOf(to), d = ti > fi ? 1 : -1, cls = copy ? "mv copy" : "mv";
      const slot = (p: number) => grid.querySelector(`[data-cell="${i}:${p}"] [data-t="${m.things.indexOf(thing)}"]`);
      const ea = slot(fi), eb = slot(ti);
      if (!ea || !eb) continue;
      const p = rect(ea), q = rect(eb), color = COLORS[thing.color];
      if (Math.abs(ti - fi) === 1) {
        const x0 = d > 0 ? p.r + 3 : p.l - 3, x1 = d > 0 ? q.l - 5 : q.r + 5, mid = (x0 + x1) / 2;
        s += arrow(Math.abs(p.y - q.y) < 2 ? `M${x0},${p.y}L${x1},${q.y}` : `M${x0},${p.y}C${mid},${p.y} ${mid},${q.y} ${x1},${q.y}`, x1 + d, q.y, d, 0, cls, color);
      } else { // over the places between
        const y = Math.min(p.t, q.t, rect(grid.querySelector(`[data-cell="${i}:${fi}"]`)!).t) - 9;
        s += arrow(`M${p.x},${p.t - 2}L${p.x},${y + 7}Q${p.x},${y} ${p.x + 7 * d},${y}L${q.x - 7 * d},${y}Q${q.x},${y} ${q.x},${y + 7}L${q.x},${q.t - 5}`,
          q.x, q.t - 4, 0, 1, cls, color);
      }
    }
  });
  return s;
}
