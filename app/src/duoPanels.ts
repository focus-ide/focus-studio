// Focus Duo: the work area's panels side by side - Board, Result, Chat by default. A panel moves by its header onto
// another panel's place (a bar shows where it lands); the dividers between them resize. The two terminals hide behind
// a thin strip at the tab's right edge and slide out on a click. The layout is kept per Duo, and the last one arranged
// is how a new Duo opens.
import { t } from "./i18n.js";

export type PanelKey = "board" | "result" | "chat";
/** order: left to right; widths: shares of the panels' row; terms: the terminals shown; termsPct: their column's share. */
export interface DuoLayout { order: PanelKey[]; widths: Record<PanelKey, number>; terms: boolean; termsPct: number }
export interface DuoPanel { root: HTMLElement; head: HTMLElement }

const KEYS: PanelKey[] = ["board", "result", "chat"];
const MIN_W = 180;
const DEFAULT_LAYOUT: DuoLayout = { order: ["board", "result", "chat"], widths: { board: 0.42, result: 0.3, chat: 0.28 }, terms: false, termsPct: 30 };

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** A saved layout as far as it is sound; the default for anything missing or broken. */
function cleanLayout(v: unknown): DuoLayout {
  const o = (v && typeof v === "object" ? v : {}) as Partial<DuoLayout>;
  const order = Array.isArray(o.order) && o.order.length === KEYS.length && KEYS.every((k) => o.order!.includes(k))
    ? [...o.order] : [...DEFAULT_LAYOUT.order];
  const widths = { ...DEFAULT_LAYOUT.widths };
  for (const k of KEYS) { const w = Number(o.widths?.[k]); if (w > 0.02 && w < 10) widths[k] = w; }
  const pct = Number(o.termsPct);
  return { order, widths, terms: o.terms === true, termsPct: pct >= 10 && pct <= 85 ? pct : DEFAULT_LAYOUT.termsPct };
}

export class DuoPanels {
  /** The panels' row (goes into the page's work card). */
  readonly root = h("div", "duo-panels");
  /** The strip at the tab's right edge: the terminals are there, a click slides them out or hides them. */
  readonly strip = h("div", "duo-tstrip");
  private readonly arrow = h("span", "duo-tarrow");
  private layout = cleanLayout(undefined);
  private slideTimer = 0;
  private slideEnd?: () => void;
  /** The layout changed by the user (kept with the Duo and as the next Duo's default). */
  onChange?: (l: DuoLayout) => void;
  /** The terminals came out (their size is final): fit them. */
  onTermsShown?: () => void;

  constructor(private readonly page: HTMLElement, private readonly panels: Record<PanelKey, DuoPanel>) {
    for (const k of KEYS) {
      const p = panels[k];
      p.root.classList.add("duo-panel");
      p.root.dataset.panel = k;
      p.head.classList.add("duo-grip");
      p.head.title = t("duo.moveTip");
      p.head.addEventListener("mousedown", (e) => this.grab(k, e));
    }
    this.strip.append(this.arrow, h("span", "duo-tnames", `${t("duo.claude")} · ${t("duo.codex")}`));
    this.strip.addEventListener("click", () => this.setTerms(!this.layout.terms, true));
    this.apply(undefined);
  }

  /** A saved layout (or none: the default), without animation. */
  apply(v: unknown) {
    this.layout = cleanLayout(v);
    this.place();
    if (!this.layout.terms && !this.page.classList.contains("terms-off")) this.keepWidth();
    this.page.classList.toggle("terms-off", !this.layout.terms);
    this.page.style.setProperty("--duo-terms-pct", `${this.layout.termsPct}%`);
    this.drawStrip();
  }

  /** The terminals' column dragged to this share of the page; save once the drag ends. */
  setTermsPct(pct: number, save = false) {
    this.layout.termsPct = Math.round(Math.min(85, Math.max(10, pct)) * 100) / 100;
    this.page.style.setProperty("--duo-terms-pct", `${this.layout.termsPct}%`);
    if (save) this.changed();
  }
  save() { this.changed(); }

  /** The terminals slide out or hide; they keep running either way. */
  setTerms(on: boolean, save = false) {
    if (this.layout.terms === on) return;
    this.layout.terms = on;
    const left = this.page.querySelector<HTMLElement>(":scope > .left");
    if (!on && !this.page.classList.contains("terms-sliding")) this.keepWidth();
    this.page.classList.add("terms-sliding");
    requestAnimationFrame(() => this.page.classList.toggle("terms-off", !on));
    clearTimeout(this.slideTimer);
    this.slideEnd?.();
    // the slide is over when the column's transition ends (a busy machine runs it late), not after a fixed time
    const done = () => {
      this.slideEnd?.();
      clearTimeout(this.slideTimer);
      this.page.classList.remove("terms-sliding");
      if (on) this.onTermsShown?.();
    };
    const ended = (e: TransitionEvent) => { if (e.target === left && e.propertyName === "flex-basis") done(); };
    left?.addEventListener("transitionend", ended);
    this.slideEnd = () => { left?.removeEventListener("transitionend", ended); this.slideEnd = undefined; };
    this.slideTimer = window.setTimeout(done, 2000); // nothing to animate (or the event lost): not stuck sliding
    this.drawStrip();
    if (save) this.changed();
  }

  // ---------- internals ----------

  private changed() { this.onChange?.(JSON.parse(JSON.stringify(this.layout)) as DuoLayout); }

  /** While they slide and stay hidden the terminals keep their width (the column clips them): never squeezed to
   *  nothing, so neither refitted nor their programs resized (a width change makes Claude reprint its whole
   *  transcript), and their scroll position stays true (a zero-wide terminal loses it and opens at the top). */
  private keepWidth() {
    const term = this.page.querySelector<HTMLElement>(":scope > .left > .term");
    const w = term?.clientWidth ? getComputedStyle(term).width : `${Math.round(this.page.clientWidth * this.layout.termsPct / 100)}px`;
    this.page.style.setProperty("--duo-term-w", w);
  }

  private drawStrip() {
    this.arrow.textContent = this.layout.terms ? "›" : "‹";
    this.strip.title = t(this.layout.terms ? "duo.termsHide" : "duo.termsShow");
    this.strip.classList.toggle("on", this.layout.terms);
  }

  /** The panels in their order with a divider between each two; each panel's share as its flex grow. */
  private place() {
    const kids: HTMLElement[] = [];
    this.layout.order.forEach((k, i) => {
      if (i > 0) {
        const s = h("div", "duo-psplit");
        const a = this.layout.order[i - 1], b = k;
        s.addEventListener("mousedown", (e) => this.resize(a, b, e));
        kids.push(s);
      }
      const p = this.panels[k].root;
      p.style.flex = `${this.layout.widths[k]} 1 0px`;
      kids.push(p);
    });
    this.root.replaceChildren(...kids);
  }

  /** A divider dragged: the two panels on its sides share their width anew (the others keep theirs). */
  private resize(a: PanelKey, b: PanelKey, e: MouseEvent) {
    e.preventDefault();
    const pa = this.panels[a].root, pb = this.panels[b].root;
    const wa = pa.getBoundingClientRect().width, wb = pb.getBoundingClientRect().width, x0 = e.clientX;
    const share = this.layout.widths[a] + this.layout.widths[b];
    document.body.classList.add("resizing");
    const move = (ev: MouseEvent) => {
      const na = Math.min(wa + wb - MIN_W, Math.max(MIN_W, wa + ev.clientX - x0));
      this.layout.widths[a] = (share * na) / (wa + wb);
      this.layout.widths[b] = share - this.layout.widths[a];
      pa.style.flex = `${this.layout.widths[a]} 1 0px`;
      pb.style.flex = `${this.layout.widths[b]} 1 0px`;
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("resizing");
      this.changed();
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }

  /** A panel taken by its header: once moved a little, it follows the mouse; dropped on another panel's left or right
   *  half, it goes before or after that panel (a bar on that side shows it); dropped elsewhere, nothing changes. */
  private grab(key: PanelKey, e: MouseEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, select, textarea, a")) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY;
    const self = this.panels[key].root;
    let moving = false, target: { key: PanelKey; after: boolean } | undefined;
    const ghost = h("div", "duo-ghost", t(`duo.${key}`));
    const drop = h("div", "duo-drop");
    const move = (ev: MouseEvent) => {
      if (!moving) {
        if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return;
        moving = true;
        document.body.classList.add("duo-moving");
        self.classList.add("moving");
        document.body.append(ghost);
        this.root.append(drop);
      }
      ghost.style.left = `${ev.clientX + 12}px`;
      ghost.style.top = `${ev.clientY + 10}px`;
      target = undefined;
      for (const k of this.layout.order) {
        if (k === key) continue;
        const r = this.panels[k].root.getBoundingClientRect();
        if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) continue;
        target = { key: k, after: ev.clientX > r.left + r.width / 2 };
        const box = this.root.getBoundingClientRect();
        drop.style.left = `${(target.after ? r.left + r.width / 2 : r.left) - box.left}px`;
        drop.style.width = `${r.width / 2}px`;
        drop.classList.toggle("after", target.after);
      }
      drop.hidden = !target;
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("duo-moving");
      self.classList.remove("moving");
      ghost.remove();
      drop.remove();
      if (!moving || !target) return;
      const order = this.layout.order.filter((k) => k !== key);
      order.splice(order.indexOf(target.key) + (target.after ? 1 : 0), 0, key);
      if (order.join() === this.layout.order.join()) return;
      this.layout.order = order;
      this.place();
      this.changed();
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }
}
