// The form "stairs": the higher a number, the stronger the measure.
import { esc, keyValue, rich, type Source } from "./text.js";

interface Stair { at: string[]; name: string; when?: string; lines: string[] } // no value: the start, below the first one
interface Way { a: string; t: string }
interface Stairs { scale: string[]; start: string; steps: Stair[]; resets: Way[]; exits: Way[] }

const RAMP = ["#5fa8d3", "#e2b93f", "#f0913d", "#f06060", "#d9468f", "#b04bd6"];

export function readStairs(src: Source): Stairs {
  const m: Stairs = { scale: [], start: "", steps: [], resets: [], exits: [] };
  for (const l of src.body) {
    const kv = keyValue(l), start = /^start(?::\s*|\s+)(.*)$/i.exec(l.t), way = /^(reset|exit)(?::\s*|\s+)(.*)$/i.exec(l.t);
    if (kv?.[0] === "scale") { m.scale = kv[1].split("|").map((s) => s.trim()); continue; }
    if (start) { m.start = start[1]; continue; }
    if (way) {
      const q = /^(.*?)\s*(?:->|→|:\s)\s*(.+)$/.exec(way[2]);
      (way[1].toLowerCase() === "reset" ? m.resets : m.exits).push(q ? { a: q[1], t: q[2] } : { a: way[2], t: "" });
      continue;
    }
    const s = /^(?:step\s+)?([^:]*\S)\s*:\s*(.+)$/i.exec(l.t);
    if (!s) { src.err(l.n, `"${l.t.slice(0, 40)}": a step is "85%: Name"; also scale:, start, reset, exit, note`); continue; }
    if (/^[a-z]+$/i.test(s[1])) src.warn(`line ${l.n}: "${s[1]}" has no number: stairs rise by a value`);
    const stair: Stair = { at: s[1].split("|").map((x) => x.trim()), name: s[2], lines: [] };
    for (const k of l.kids) { const q = /^if\s+(.*)$/i.exec(k.t); if (q) stair.when = q[1]; else stair.lines.push(k.t); }
    if (m.scale.length && stair.at.length !== m.scale.length) src.err(l.n, `${stair.at.length} value(s), but the scale has ${m.scale.length}`);
    m.steps.push(stair);
  }
  if (m.steps.length < 2) src.err(1, 'stairs have at least two steps "value: Name"');
  if (m.steps.length > 5) src.warn(`${m.steps.length} steps: a table reads better above 5`);
  const values = m.steps.map((s) => parseFloat(s.at[0].replace(",", ".")));
  if (values.every(isFinite) && values.some((x, i) => i > 0 && x < values[i - 1])) src.warn("the values do not grow from step to step");
  return m;
}

export function drawStairs(src: Source, m: Stairs, el: HTMLElement, narrow: boolean) {
  const all: Stair[] = [...(m.start ? [{ name: m.start, lines: [], at: [] }] : []), ...m.steps];
  const color = (i: number) => RAMP[Math.min(i, RAMP.length - 1)];
  const value = (s: Stair) => s.at.length ? `<div class="at"><b>${esc(s.at[0])}</b>${m.scale[0] ? `<span>${esc(m.scale[0])}</span>` : ""}` +
    `${s.at.slice(1).map((x, k) => `<em>${src.word("or", "или")} ${esc(x)} ${esc(m.scale[k + 1] ?? "")}</em>`).join("")}</div>` : ""; // i18n-ignore: words of a Russian picture
  const inner = (s: Stair) => `<div class="rn">${s.at.length ? `<i class="num">${m.steps.indexOf(s) + 1}</i>` : ""}<span>${rich(s.name)}</span></div>` +
    `${s.when ? `<div class="if">${src.word("if", "если")} ${rich(s.when)}</div>` : ""}` + // i18n-ignore: words of a Russian picture
    s.lines.map((t) => `<div class="rl">${rich(t)}</div>`).join("");
  let html = narrow
    ? `<div class="ldn">${all.map((s, i) => `<div class="rg" style="--c:${color(i)};--w:${4 + i * 5}px">${value(s)}<div>${inner(s)}</div></div>`).join("")}</div>`
    : `<div class="ld" style="grid-template-columns:repeat(${all.length},1fr)">${all.map((s, i) =>
      `<div class="rg" style="--c:${color(i)};--rise:${i * 62}px">${value(s)}<div class="bk">${inner(s)}</div></div>`).join("")}</div>`;
  html += m.resets.map((r) => `<div class="rs"><i>${narrow ? "↻" : "←"}</i><b>${rich(r.a)}</b><span>${rich(r.t)}</span></div>`).join("");
  if (m.exits.length) html += `<div class="xs">${m.exits.map((x) => `<div><b>${rich(x.a)}</b><span>${rich(x.t)}</span></div>`).join("")}</div>`;
  el.innerHTML = html;
}
