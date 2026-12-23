// The form "time": rows on one axis - how long each thing takes, what overlaps, who is late.
import { COLORS, ids, items, keyValue, near, paint, rich, take, warnLong, type Item, type Line, type Source } from "./text.js";

/** On a row: a stretch (to), a moment (no to), or one repeated through the axis (every). */
interface Bar { row: Item; from: number; to?: number; every?: number; kind: string; t: string; note: string }
interface Mark { at: number; t: string }
interface Axis { unit: string; clock: boolean; min: number; max: number }
interface Time { rows: Item[]; bars: Bar[]; marks: Mark[]; axis: Axis }

const VALUE = String.raw`\d{1,2}:\d{2}(?::\d{2})?|\d+(?:[.,]\d+)?`, KIND = String.raw`(?:\s+(waits|blocked))?`;

export function readTime(src: Source): Time {
  const axis: Axis = { unit: "", clock: false, min: NaN, max: NaN }, m: Time = { rows: [], bars: [], marks: [], axis };
  let clocks = 0, numbers = 0;
  const value = (s: string): number => {
    if (!s.includes(":")) { numbers++; return parseFloat(s.replace(",", ".")); }
    clocks++;
    const [h, min, sec] = s.split(":").map(Number);
    return h * 60 + min + (sec || 0) / 60;
  };
  /** "0-45", "45-", "17", "every 17 for 1", each with the unit or without; then what happens. */
  const when = (l: Line, s: string) => {
    const unit = axis.unit ? `(?:\\s*${axis.unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})?` : "", v = `(${VALUE})${unit}`;
    const every = new RegExp(`^every\\s+${v}(?:\\s+for\\s+${v})?${KIND}\\s*:\\s*(.*)$`, "i").exec(s);
    if (every) return { from: 0, every: value(every[1]), to: every[2] ? value(every[2]) : undefined, kind: every[3] ?? "", t: every[4] };
    const span = new RegExp(`^${v}\\s*(?:-|–|—|\\.\\.)\\s*(?:${v})?${KIND}\\s*:\\s*(.*)$`, "i").exec(s);
    if (span) return { from: value(span[1]), to: span[2] ? value(span[2]) : Infinity, kind: span[3] ?? "", t: span[4] };
    const at = new RegExp(`^(?:at\\s+)?${v}${KIND}\\s*:\\s*(.*)$`, "i").exec(s);
    if (at) return { from: value(at[1]), to: undefined, kind: at[2] ?? "", t: at[3] };
    return src.err(l.n, `"${s.slice(0, 40)}": the time is "0-45: what", "45-: what" (to the end), "17: what" or "every 17 for 1: what"`);
  };

  for (const l of src.body) {
    const kv = keyValue(l), line = /^line\s+(.*)$/i.exec(l.t);
    if (kv?.[0] === "scale") {
      const range = new RegExp(`^(.*?)\\s*(${VALUE})\\s*(?:-|–|—|\\.\\.)\\s*(${VALUE})$`).exec(kv[1]);
      axis.unit = (range ? range[1] : kv[1]).trim();
      if (range) { axis.min = value(range[2]); axis.max = value(range[3]); }
      continue;
    }
    if (kv?.[0] === "rows") { m.rows = items(src, l, kv[1]); paint(m.rows); continue; }
    if (line) {
      const w = when(l, line[1]);
      if (w && (w.to !== undefined || w.every)) src.err(l.n, 'a line across the rows stands at one moment: "line 17: the frame is due"');
      else if (w) m.marks.push({ at: w.from, t: w.t });
      continue;
    }
    if (!m.rows.length) { src.err(l.n, 'rows: is missing above: "rows: old "Before" | new "Now""'); break; }
    const row = take(m.rows, l.t, /^\s/);
    if (!row) { src.err(l.n, `"${l.t.slice(0, 40)}": a line begins with a name from rows${near(l.t.split(/[\s:]/)[0], ids(m.rows))}`); continue; }
    const w = when(l, row[1]);
    if (!w) continue;
    if (!w.t) src.err(l.n, "what happens then? text after the colon");
    if (w.every === 0) src.err(l.n, '"every" is more than 0');
    if (!w.every && w.to !== undefined && w.to <= w.from) src.err(l.n, "it ends before it begins");
    warnLong(src, l, w.t);
    const notes: string[] = [];
    for (const k of l.kids) { const q = /^note\s*:?\s*(.+)$/i.exec(k.t); if (q) notes.push(q[1]); else src.err(k.n, `"${k.t.slice(0, 40)}": under a line only note`); }
    m.bars.push({ row: row[0], ...w, note: notes.join(" ") });
  }

  if (clocks && numbers) src.err(1, "clock times and plain numbers together: use one of them");
  axis.clock = clocks > 0;
  if (!m.bars.length && !src.failed) src.err(1, 'nothing happens: add lines "row 0-45: what"');
  if (!axis.clock && !axis.unit && !src.failed) src.err(1, 'the unit is missing: "scale: ms"');
  const known = [...m.bars.filter((b) => !b.every).flatMap((b) => [b.from, b.to ?? b.from]), ...m.marks.map((x) => x.at)].filter(isFinite);
  if (isNaN(axis.max)) {
    axis.min = axis.clock ? Math.min(...known) : 0;
    axis.max = Math.max(...known, ...m.bars.map((b) => (b.every ? b.every * 3 : 0)));
    if (m.bars.some((b) => b.to === Infinity)) axis.max += (axis.max - axis.min || 1) * 0.12; // it goes on: some room to show it
  }
  if (!src.failed && !(axis.max > axis.min)) src.err(1, 'all is at one moment: give the axis a range, "scale: ms 0-100"');
  for (const x of known) if (x < axis.min || x > axis.max) { src.err(1, `${said(axis, x)} is outside the scale ${said(axis, axis.min)}-${said(axis, axis.max)}`); break; }
  for (const b of m.bars) if (b.every && (axis.max - axis.min) / b.every > 60) src.err(1, `"every ${b.every}" is ${Math.round((axis.max - axis.min) / b.every)} times: write one bar and say how often`);
  for (const r of m.rows) if (!m.bars.some((b) => b.row === r)) src.warn(`"${r.id}" is empty: is it needed?`);
  if (m.rows.length > 7) src.warn(`${m.rows.length} rows: more than 7 are hard to read`);
  return m;
}

const two = (n: number) => String(n).padStart(2, "0");
/** A moment as the axis writes it. */
function said(a: Axis, x: number): string {
  if (!a.clock) return String(+x.toFixed(3)).replace(".", a.unit && /[а-яё]/i.test(a.unit) ? "," : "."); // i18n-ignore: the letters of a Russian unit
  const sec = Math.round(x * 60);
  return `${Math.floor(sec / 3600)}:${two(Math.floor(sec / 60) % 60)}${sec % 60 ? ":" + two(sec % 60) : ""}`;
}
/** How long a stretch is. */
function long(src: Source, a: Axis, b: Bar): string {
  if (b.every || b.to === undefined || b.to === Infinity) return "";
  const d = b.to - b.from;
  if (!a.clock) return `${said(a, d)} ${a.unit}`;
  const h = Math.floor(d / 60), min = Math.round(d % 60 * 10) / 10;
  return [h ? `${h} ${src.word("h", "ч")}` : "", min ? `${min} ${src.word("min", "мин")}` : ""].filter(Boolean).join(" "); // i18n-ignore: words of a Russian picture
}
/** The step of the axis: about one tick in 90 px. */
function step(a: Axis, px: number): number {
  const want = (a.max - a.min) / Math.max(2, px / 90);
  if (a.clock) return [1 / 6, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 180, 360].find((s) => s >= want) ?? 720;
  const ten = 10 ** Math.floor(Math.log10(want));
  return [1, 2, 5, 10].map((k) => k * ten).find((s) => s >= want * 0.999)!;
}

const BAR = 38, GAP = 6, LABEL = 250;

export function drawTime(src: Source, m: Time, el: HTMLElement, narrow: boolean, width: number) {
  const box = document.createElement("div");
  box.className = "tm";
  el.append(box);
  const put = (cls: string, html: string, css: Partial<Record<"left" | "top" | "width" | "height" | "maxWidth", number>>, color = "") => {
    const e = document.createElement("div");
    e.className = cls;
    e.innerHTML = html;
    for (const [k, v] of Object.entries(css)) e.style[k as "left"] = `${v}px`;
    if (color) e.style.setProperty("--c", color);
    box.append(e);
    return e;
  };
  const names = m.rows.map((r) => put("t-n", rich(r.title), { left: 14, maxWidth: narrow ? width - 28 : 170 }, COLORS[r.color]));
  const left = narrow ? 14 : Math.max(...names.map((n) => n.offsetWidth)) + 34, right = width - 14;
  const x = (t: number) => left + (Math.min(Math.max(t, m.axis.min), m.axis.max) - m.axis.min) / (m.axis.max - m.axis.min) * (right - left);
  /** Labels under their moments, from right to left: one that would cover its right neighbour goes a level lower, so a
   *  leader never crosses a label that begins to the right of it. Gives the height they take. */
  const stack = (list: { e: HTMLElement; x: number; from?: number }[], top: number, cls: string, color: string): number => {
    const levels: { left: number; right: number; e: HTMLElement; x: number; from: number }[][] = [];
    for (const l of [...list].sort((a, b) => b.x - a.x)) {
      const w = l.e.offsetWidth, at = Math.max(left - 4, Math.min(l.x - 1, right - w));
      let k = 0;
      while (levels[k]?.some((o) => at < o.right + 14 && o.left < at + w + 14)) k++;
      (levels[k] ??= []).push({ left: at, right: at + w, e: l.e, x: l.x, from: l.from ?? top });
    }
    let y = top + 7;
    for (const level of levels) {
      for (const l of level) {
        l.e.style.left = `${l.left}px`;
        l.e.style.top = `${y}px`;
        put(cls, "", { left: l.x, top: l.from, height: y - l.from + 9 }, color);
      }
      y += Math.max(...level.map((l) => l.e.offsetHeight)) + 4;
    }
    return list.length ? y - top : 0;
  };

  // the axis, and the marks' labels under it
  const by = step(m.axis, right - left), first = Math.ceil(m.axis.min / by - 1e-9) * by, ticks: number[] = [];
  for (let t = first; t <= m.axis.max + by * 1e-6; t += by) ticks.push(t);
  for (const t of ticks) {
    const e = put("t-k", said(m.axis, t) + (t === ticks[0] && !m.axis.clock ? ` ${rich(m.axis.unit)}` : ""), { top: 0 });
    e.style.left = `${Math.min(x(t) - (t === ticks[0] ? 4 : e.offsetWidth / 2), right + 10 - e.offsetWidth)}px`;
  }
  const marks = m.marks.map((k) => ({ e: put("t-l mk", rich(k.t), { maxWidth: LABEL }), x: x(k.at) }));
  let y = 24 + stack(marks, 24, "hide", "");

  for (const row of m.rows) {
    const color = COLORS[row.color], name = names[m.rows.indexOf(row)], top = y;
    const band = put("t-b", "", { left: 0, top, width });
    box.prepend(band);
    y += 10;
    name.style.top = `${y + (narrow ? 0 : Math.max(0, (BAR - name.offsetHeight) / 2))}px`;
    if (narrow) y += name.offsetHeight + 6;
    // stretches that overlap stand one under another
    const lanes: number[] = [], out: { e: HTMLElement; x: number; from: number }[] = [];
    for (const b of m.bars.filter((k) => k.row === row).sort((a, c) => a.from - c.from)) {
      const end = b.every ? m.axis.max : b.to ?? b.from;
      let lane = lanes.findIndex((e) => e <= b.from + 1e-9);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = b.to === undefined && !b.every ? b.from + 1e-6 : end;
      const at = y + lane * (BAR + GAP), kind = b.kind ? ` ${b.kind.toLowerCase()}` : "", lasts = long(src, m.axis, b);
      const words = `${rich(b.t)}${lasts ? ` <u>· ${lasts}</u>` : ""}${b.note ? `<small>${rich(b.note)}</small>` : ""}`;
      if (b.every) {
        for (let t = m.axis.min; t <= m.axis.max - (b.to ?? 0) + 1e-9; t += b.every)
          put(`t-r${kind}`, "", { left: x(t), top: at, width: Math.max(5, x(m.axis.min + (b.to ?? 0)) - left), height: BAR }, color);
        out.push({ e: put(`t-l${kind}`, words, { maxWidth: LABEL }, color), x: left + 2, from: at + BAR });
      } else if (b.to === undefined) {
        put(`t-p${kind}`, "", { left: x(b.from) - 7, top: at + BAR / 2 - 7 }, color);
        out.push({ e: put(`t-l${kind}`, words, { maxWidth: LABEL }, color), x: x(b.from), from: at + BAR / 2 + 7 });
      } else {
        const w = Math.max(5, x(b.to) - x(b.from) - 2), e = put(`t-r${kind}${b.to === Infinity ? " on" : ""}`, `<span>${words}</span>`, { left: x(b.from), top: at, width: w, height: BAR }, color);
        const s = e.firstElementChild as HTMLElement;
        if (s.scrollWidth <= s.clientWidth && s.offsetHeight <= BAR - 2 && w > 40) continue;
        s.remove();
        out.push({ e: put(`t-l${kind}`, words, { maxWidth: LABEL }, color), x: x(b.from) + Math.min(w / 2, 8), from: at + BAR });
      }
    }
    y += lanes.length * (BAR + GAP) - (lanes.length ? GAP : 0);
    y += stack(out, y, "t-d", color) + 10;
    band.style.height = `${y - top}px`;
    y += 8;
  }
  y -= 8;
  for (const t of ticks) box.prepend(put("t-g", "", { left: x(t), top: 22, height: y - 22 }));
  m.marks.forEach((k) => put("t-m", "", { left: x(k.at), top: 22, height: y - 22 }));
  box.querySelectorAll(".hide").forEach((e) => e.remove());
  box.querySelectorAll("u").forEach((u) => { if (u.offsetLeft < 12) u.textContent = u.textContent!.replace("· ", ""); }); // on a line of its own
  box.style.height = `${y}px`;
}
