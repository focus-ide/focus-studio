// The drawing of a scheme has changed: what stood there before slides from where it was seen to where it stands now. A stage that opens unrolls from its card,
// its ground grows and its steps come into sight as it uncovers them; one that folds goes back the same way, by what is left of the old drawing.
import { h } from "../helpers.js";
import { MOVE_MS, still } from "./flowMoves.js";

const EASE = "cubic-bezier(.3, 0, .2, 1)", SHOW_MS = 150;
/** At which share of the time that curve has come so far. */
function when(far: number): number {
  let a = 0, b = 1;
  for (let i = 0; i < 18; i++) { const s = (a + b) / 2; if (3 * (1 - s) * s * s + s ** 3 < far) a = s; else b = s; }
  return 3 * (1 - a) ** 2 * a * 0.3 + 3 * (1 - a) * a * a * 0.2 + a ** 3;
}

/** The marks a line is drawn with, by its name: its way, the turn of its tip. */
interface Drawn { el: SVGElement; d: string; tip: string }
const lines = (canvas: HTMLElement) => new Map(Array.from(canvas.querySelectorAll<SVGElement>(":scope > .flow-lines [data-line]"), (el) => [el.dataset.line!, { el, d: el.querySelector(":scope > path:not(.tip)")?.getAttribute("d") ?? "", tip: el.querySelector(":scope > .tip")?.getAttribute("transform") ?? "" }] as const));
/** A tip's place as CSS says it, moved as the drawing was. */
const tipAt = (tip: string, at: (x: number, y: number) => [number, number]) => { const n = tip.match(/-?[\d.]+/g)?.map(Number); if (n?.length !== 3) return ""; const [x, y] = at(n[0], n[1]); return `translate(${x}px, ${y}px) rotate(${n[2]}deg)`; };

interface Seen { el: HTMLElement; box: DOMRect }
/** A drawing as it is seen: its parts, the grounds of its stages and the names on its lines, by what they are; words: where the name on a stage's card stands. */
export interface Look { origin: DOMRect; fit: number; parts: Map<string, Seen>; zones: Map<string, Seen>; names: Map<string, Seen>; words: Map<string, DOMRect>; lines?: SVGElement; ways: Map<string, Drawn> }
const all = (canvas: HTMLElement, key: "part" | "zone" | "name") => new Map(Array.from(canvas.querySelectorAll<HTMLElement>(`:scope > [data-${key}]`), (el) => [el.dataset[key]!, { el, box: el.getBoundingClientRect() }] as const));
export function lookAt(canvas: HTMLElement): Look {
  const parts = all(canvas, "part"), words = new Map<string, DOMRect>();
  for (const [id, { el }] of parts) { const w = el.classList.contains("fold") ? el.querySelector(".flow-t") : null; if (w) words.set(id, w.getBoundingClientRect()); }
  return { origin: canvas.getBoundingClientRect(), fit: canvas.offsetWidth ? canvas.getBoundingClientRect().width / canvas.offsetWidth : 1, parts, words, zones: all(canvas, "zone"), names: all(canvas, "name"), lines: canvas.querySelector<SVGElement>(":scope > .flow-lines") ?? undefined, ways: lines(canvas) };
}

/** view: what is seen of it; was: before it was drawn anew. Tells whether anything moves. */
export function slide(canvas: HTMLElement, view: DOMRect, was: Look): boolean {
  if (still.matches || !was.parts.size) return false;
  const now = lookAt(canvas), k = was.fit / now.fit, seen = (b: DOMRect) => b.bottom > view.top && b.top < view.bottom;
  const same = !k || Math.abs(k - 1) < 0.001, own = (o: DOMRect, fit: number, b: DOMRect) => ({ left: `${(b.left - o.left) / fit}px`, top: `${(b.top - o.top) / fit}px`, width: `${b.width / fit}px`, height: `${b.height / fit}px` });
  const fresh = [...now.zones].filter(([name]) => !was.zones.has(name)).map(([name, z]) => ({ name, box: z.box, card: was.parts.get(`stage/${name}`)?.box })).filter((z) => z.card), gone = [...was.zones].filter(([name]) => !now.zones.has(name)).map(([name, z]) => ({ name, box: z.box, card: now.parts.get(`stage/${name}`)?.box })).filter((z) => z.card);
  /** The innermost of these grounds around it; how much of that one must be uncovered until it is seen. */
  const inside = (list: typeof fresh, b: DOMRect) => { const z = list.filter((x) => b.top >= x.box.top - 2 && b.bottom <= x.box.bottom + 24).sort((x, y) => x.box.height - y.box.height)[0]; return z && { ...z, far: Math.min(1, Math.max(0, (b.bottom - z.box.top - z.card!.height) / Math.max(1, z.box.height - z.card!.height))) }; };
  let moved = fresh.length > 0 || gone.length > 0;
  const glide = (el: HTMLElement, a: DOMRect, b: DOMRect, left = false) => {
    const dx = left ? a.left - b.left : a.left + a.width / 2 - b.left - b.width / 2, dy = a.top - b.top;
    if ((same && Math.abs(dx) + Math.abs(dy) < 3) || (!seen(a) && !seen(b))) return;
    moved = true;
    el.style.transformOrigin = left ? "0 0" : "50% 0";
    el.animate([{ transform: `translate(${dx / now.fit}px, ${dy / now.fit}px)${same ? "" : ` scale(${k})`}` }, { transform: "none" }], { duration: MOVE_MS, easing: EASE });
  };
  const appear = (el: HTMLElement, b: DOMRect) => {
    if (!seen(b)) return;
    const z = inside(fresh, b), full = getComputedStyle(el).opacity;
    if (z) el.animate([{ opacity: 0, transform: "translateY(-14px)" }, { opacity: full, transform: "none" }], { duration: SHOW_MS, delay: Math.max(0, when(z.far) * MOVE_MS - SHOW_MS / 3), easing: "ease-out", fill: "backwards" });
    else el.animate([{ opacity: 0 }, { opacity: full }], { duration: MOVE_MS, easing: "ease-out" });
  };
  for (const [id, { el, box }] of now.parts) {
    const a = was.parts.get(id), words = was.words.get(id);
    // a card becomes the name of its open stage: the name goes from where it stood on the card; the other way round the card is there when the ground has shrunk to it
    if (a && el.classList.contains("flow-title") && words) {
      glide(el, words, box, true);
      for (const x of Array.from(el.querySelectorAll(":scope small, :scope .flow-crew"))) x.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration: MOVE_MS });
    }
    else if (a && gone.some((z) => `stage/${z.name}` === id)) { moved = true; el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: getComputedStyle(el).opacity }], { duration: MOVE_MS }); }
    else if (a) {
      glide(el, a.box, box);
      // the light of the work comes and goes
      const busy = el.classList.contains("busy");
      if (busy !== a.el.classList.contains("busy") && a.el !== el) {
        el.animate([{ boxShadow: `inset 0 1.5px 0 rgba(255, 255, 255, .22), inset 0 0 0 1px rgba(255, 255, 255, .07), 0 0 74px ${busy ? "transparent" : "color-mix(in srgb, var(--a) 27%, transparent)"}, 0 18px 42px rgba(0, 0, 0, .38)` }, {}], { duration: 420, easing: "ease-out" });
        if (busy) el.animate([{ opacity: 0 }, {}], { duration: 420, easing: "ease-out", pseudoElement: "::before" });
      }
    }
    else { moved = true; appear(el, box); }
  }
  for (const [key, { el, box }] of now.names) { const a = was.names.get(key); if (a) glide(el, a.box, box); else appear(el, box); }
  for (const [name, { el, box }] of now.zones) {
    const from = was.zones.get(name)?.box ?? was.parts.get(`stage/${name}`)?.box;
    if (!from || (!seen(from) && !seen(box)) || (same && Math.abs(from.top - box.top) + Math.abs(from.height - box.height) + Math.abs(from.left - box.left) + Math.abs(from.width - box.width) < 3)) continue;
    moved = true;
    el.animate([own(now.origin, now.fit, from), own(now.origin, now.fit, box)], { duration: MOVE_MS, easing: EASE });
  }
  if (!moved) return false;
  const later = (el: Element) => el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, {}], { duration: MOVE_MS + 80 });
  for (const el of Array.from(canvas.querySelectorAll<HTMLElement>(":scope > .flow-zside"))) if (!was.zones.has(el.dataset.side!)) later(el);
  // a line that was there goes along with what it joins, and only a new one comes into sight
  const at = (x: number, y: number): [number, number] => [(was.origin.left - now.origin.left + x * was.fit) / now.fit, (was.origin.top - now.origin.top + y * was.fit) / now.fit];
  const brought = (d: string) => d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_all, x: string, y: string) => at(+x, +y).map((n) => Math.round(n * 10) / 10).join(",")), form = (d: string) => d.replace(/[^A-Z]/g, "");
  const stayed = new Set<SVGElement>();
  for (const [key, { el, d, tip }] of now.ways) {
    const old = was.ways.get(key);
    if (!old || old.el === el || !d || form(old.d) !== form(d)) { if (old?.el !== el) later(el); continue; }
    stayed.add(old.el);
    const from = brought(old.d);
    if (from === d) continue;
    for (const way of Array.from(el.querySelectorAll(":scope > path:not(.tip)"))) way.animate([{ d: `path("${from}")` }, { d: `path("${d}")` }], { duration: MOVE_MS, easing: EASE });
    const a = tipAt(old.tip, at), b = tipAt(tip, (x, y) => [x, y]);
    if (a && b) for (const x of Array.from(el.querySelectorAll(":scope > .tip"))) x.animate([{ transform: a }, { transform: b }], { duration: MOVE_MS, easing: EASE });
  }

  // what is not there any more, over the new drawing for so long
  const past = h("div", "flow-gone");
  past.inert = true;
  past.style.width = `${was.origin.width / was.fit}px`; // (a name is as wide in it as it was)
  past.style.transform = `translate(${(was.origin.left - now.origin.left) / now.fit}px, ${(was.origin.top - now.origin.top) / now.fit}px) scale(${k || 1})`;
  const leave = (el: Element, ms: number, delay = 0) => { past.append(el); el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: ms, delay, easing: "ease-in", fill: "both" }); };
  for (const el of stayed) el.remove();
  if (was.lines && !was.lines.isConnected && was.lines.querySelector("[data-line]")) leave(was.lines, 120);
  for (const { name, box, card } of gone) {
    const el = was.zones.get(name)!.el;
    past.append(el);
    el.animate([own(was.origin, was.fit, box), own(was.origin, was.fit, card!)], { duration: MOVE_MS, easing: EASE, fill: "forwards" });
    el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: MOVE_MS, fill: "forwards" });
  }
  for (const [id, { el, box }] of [...was.parts, ...was.names]) {
    const title = el.classList.contains("flow-title") && gone.some((z) => `stage/${z.name}` === id), card = fresh.some((z) => `stage/${z.name}` === id);
    if ((!title && !card && (now.parts.has(id) || now.names.has(id))) || !seen(box) || el.isConnected) continue;
    const z = inside(gone, box);
    delete el.dataset.square;
    if (card) el.classList.add("opened");
    leave(el, 110, z && !title ? Math.max(0, when(1 - z.far) * MOVE_MS - 110) : 0);
  }
  canvas.append(past);
  window.setTimeout(() => past.remove(), MOVE_MS + 40);
  return true;
}
