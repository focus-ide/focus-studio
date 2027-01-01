// The scheme as code in the Workflow frame (flowCode.ts writes it): its tabs, the lines with how the run stands beside them, the card of a square at the right - the very card of the scheme, flowFrame.ts makes it.
// The lines are made once for a scheme; while a run goes on only what stands beside a line is put anew, and only where it is another by now.
import type { FlowAi, FlowGiven, FlowRun, FlowScheme } from "../../flowTypes.js";
import { h, named } from "../helpers.js";
import { t } from "../i18n.js";
import { panByHand } from "../pan.js";
import { type CodeEyes, type CodeLine, type CodeMark, type CodePiece, type CodeState, codeStates, type CodeTab, type CodeText, flowCode, lasted } from "./flowCode.js";
import { still } from "./flowMoves.js";
import { sign } from "./flowParts.js";

/** What the card at the right shows: a square (each: inside of that "for each"), or what the run came to. */
export interface CodeAt { square?: string; each?: string }
export interface CodeDeeds {
  /** The card as it is now; placed: it stands on the page, this wide. Undefined: there is nothing to show. */
  card(at: CodeAt): { el: HTMLElement; placed(width: number): void } | undefined;
  /** No card is open any more. */
  shut(): void;
  parcel(name: string, each: string | undefined, at: HTMLElement): void;
  ai(ais: FlowAi[], each: string | undefined, at: HTMLElement): void;
  thing(each: string, key: string): void;
  /** Pictures to choose from, small; a click: large. */
  picture(given: FlowGiven, no: number): HTMLElement;
  /** Something goes on at this square now. */
  atWork(square: string): boolean;
}
interface Row { el: HTMLElement; line: HTMLElement; sign: HTMLElement; note?: HTMLElement; mark?: HTMLElement; more?: HTMLElement; state: string; now?: CodeMark }
interface Spot { tab: CodeTab["id"]; top: number; left: number; line?: number }

/** So often it is told anew how long somebody is at it. */
const TICK_MS = 20_000;
/** What is gone to stands so far down in the view; so many places are remembered. */
const DOWN = 0.22, TRAIL = 50;
const FAMILIES = ["claude", "codex", "gemini", "grok"];

export class FlowCodeView {
  readonly root = h("div", "flow-code");
  private readonly tabs = h("div", "flow-ctabs");
  private readonly back = named(h("button", "flow-cback"), t("flow.codeBackTip"));
  private readonly scroll = h("div", "flow-clines");
  private readonly side = h("div", "flow-cside");
  private readonly shutBtn = named(h("button", "flow-x", "×"), t("flow.close"));
  private text?: CodeText;
  private readonly rows = new Map<CodeTab["id"], { box: HTMLElement; rows: Row[]; eye: { top: number; left: number } }>();
  private at: CodeTab["id"] = "main";
  /** The scheme the lines were made of. */
  private made = "";
  private name = "";
  private open?: CodeAt;
  private trail: Spot[] = [];
  private seen = false;
  private clock = 0;
  private readonly sized = new ResizeObserver(() => requestAnimationFrame(() => { if (this.open && this.side.clientWidth && this.side.clientWidth !== this.wide) this.place?.(this.wide = this.side.clientWidth); }));

  constructor(private readonly deeds: CodeDeeds) {
    this.root.hidden = true;
    this.back.textContent = t("flow.codeBack");
    this.back.append(h("i", "", "Alt+←"));
    this.back.addEventListener("click", () => this.goBack());
    this.shutBtn.addEventListener("click", () => this.close());
    this.scroll.tabIndex = 0;
    this.side.hidden = true;
    const body = h("div", "flow-cwork");
    body.append(this.scroll, this.side);
    this.root.append(this.tabs, body);
    panByHand(this.scroll);
    // only while the keyboard is in the frame: elsewhere the keys belong to others
    this.root.addEventListener("keydown", (e) => {
      const at = e.target as HTMLElement, writes = (at instanceof HTMLTextAreaElement || at instanceof HTMLInputElement) && !!at.value;
      if (e.altKey && e.key === "ArrowLeft" && !e.ctrlKey && !e.shiftKey && !e.metaKey && this.trail.length && !writes) { e.preventDefault(); e.stopPropagation(); this.goBack(); }
      else if (e.key === "Escape" && this.open && !writes) { e.stopPropagation(); this.close(); }
    });
    this.scroll.addEventListener("click", (e) => this.click(e));
    this.sized.observe(this.side);
  }
  dispose() { clearInterval(this.clock); this.sized.disconnect(); }

  /** So high a card may be; which one is open. */
  get room() { return this.side.clientHeight; }
  get shown(): CodeAt | undefined { return this.open; }

  /** The scheme and its run as they are now. */
  set(s: FlowScheme, r: FlowRun | undefined, eyes: CodeEyes) {
    const made = JSON.stringify([s.block, s.input, s.result, s.stages, s.parcels, s.ais.map((a) => ({ ...a, prompt: "" })), s.squares, s.watchers, s.arrows]);
    if (made !== this.made) {
      this.made = made;
      this.name = s.block;
      const eye = [...this.rows].map(([id, x]) => [id, id === this.at ? this.eye : x.eye] as const);
      this.text = flowCode(s);
      this.rows.clear();
      this.trail = [];
      for (const x of this.text.tabs) { const box = h("div", "flow-cpage"), rows = x.lines.map((l, i) => this.row(l, i)); box.append(...rows.map((y) => y.el)); this.rows.set(x.id, { box, rows, eye: eye.find(([id]) => id === x.id)?.[1] ?? { top: 0, left: 0 } }); }
      this.show(this.rows.has(this.at) ? this.at : "main");
    }
    for (const x of this.text!.tabs) if (x.id !== "common") codeStates(x.lines, s, r, eyes).forEach((state, i) => this.tell(this.rows.get(x.id)!.rows[i], x.lines[i], state));
    this.tick();
  }
  /** Seen or not: nothing is counted for nobody. */
  setShown(on: boolean) {
    if (on === this.seen) return;
    this.seen = on;
    clearInterval(this.clock);
    if (on) { this.tick(); this.clock = window.setInterval(() => this.tick(), TICK_MS); }
  }
  private tick() { for (const { rows } of this.rows.values()) for (const x of rows) if (x.now) { const text = nowText(x.now); if (x.mark!.textContent !== text) x.mark!.textContent = text; } }

  // ---- the lines ----

  private row(l: CodeLine, i: number): Row {
    const el = h("div", "flow-crow"), line = h("div", `flow-cl${l.squares.length || l.of || l.ais || l.run ? " has" : ""}`), no = h("b", ""), mark = h("i", l.human ? "human" : ""), code = h("pre");
    line.dataset.line = String(i);
    no.append(mark, String(i + 1));
    code.append(...l.p.map(piece));
    line.append(no, code);
    let note: HTMLElement | undefined;
    if (l.note) { note = h("pre", "note"); note.style.marginLeft = `${l.gap}ch`; note.append(...l.note.map(piece)); line.append(note); }
    el.append(line);
    return { el, line, sign: mark, note, state: "{}" };
  }
  /** How it stands beside a line; nothing is touched where that is as it was. */
  private tell(x: Row, l: CodeLine, state: CodeState) {
    const { mark, pics, things } = state, key = JSON.stringify([mark, things, pics?.files.map((y) => [y.f.path, y.on])]);
    if (key === x.state) return;
    x.state = key;
    x.now = mark?.since === undefined ? undefined : mark;
    x.line.className = `flow-cl${x.line.classList.contains("has") ? " has" : ""}${x.line.classList.contains("sel") ? " sel" : ""}${mark ? ` ${mark.k}` : ""}`;
    x.sign.className = mark ? mark.k : l.human ? "human" : "";
    if (mark && ["ok", "old"].includes(mark.k)) x.sign.innerHTML = sign("pick"); else x.sign.replaceChildren();
    if (!mark) { x.mark?.remove(); x.mark = undefined; }
    else {
      if (!x.mark) x.line.insertBefore(x.mark = h("s"), x.note ?? null);
      x.mark.textContent = nowText(mark);
      x.mark.title = mark.tip ?? "";
    }
    x.more?.remove();
    x.more = undefined;
    if (!pics && !things) return;
    x.more = h("div", `flow-cmore${pics ? " choose" : ""}`);
    if (things) x.more.append(...things.map((y) => { const b = h("button", `flow-thing ${y.cls}${y.at ? " at" : ""}`, y.key); b.title = y.tip; b.addEventListener("click", () => this.deeds.thing(l.squares[0], y.key)); return b; }));
    if (pics) x.more.append(...pics.files.map(({ f, on }, n) => { const p = this.deeds.picture(pics.given, pics.given.files.indexOf(f)); p.classList.toggle("on", on); p.append(h("em", "", String(n + 1))); return p; }));
    x.el.append(x.more);
  }

  private get lines() { return this.text?.tabs.find((x) => x.id === this.at)?.lines ?? []; }
  private get eye() { return { top: this.scroll.scrollTop, left: this.scroll.scrollLeft }; }
  private show(id: CodeTab["id"]) {
    const was = this.rows.get(this.at), next = this.rows.get(id);
    if (!next) return;
    if (was && was !== next) was.eye = this.eye;
    this.at = id;
    const title = { main: this.name, stages: "Stages", common: "Common methods" }; // a part of the code: English in every language, as all of it
    this.tabs.replaceChildren(...this.text!.tabs.map((x) => { const b = h("button", x.id === id ? "on" : "", title[x.id]); b.addEventListener("click", () => { if (x.id !== this.at) { this.leave(); this.show(x.id); } }); return b; }), this.back);
    this.back.hidden = !this.trail.length;
    this.scroll.replaceChildren(next.box);
    this.scroll.scrollTo({ ...next.eye, behavior: "instant" });
    this.select();
  }

  // ---- clicks ----

  private click(e: MouseEvent) {
    const at = e.target as HTMLElement, el = at.closest<HTMLElement>(".flow-cl");
    if (!el || (getSelection()?.type === "Range" && this.scroll.contains(getSelection()!.anchorNode))) return; // (words were marked, not a line clicked)
    const no = Number(el.dataset.line), l = this.lines[no], x = pieces.get(at.closest("span")!);
    if (x?.to) { this.go(x.to, no); return; }
    if (x?.parcel) { this.deeds.parcel(x.parcel, l.each, at); e.stopPropagation(); return; }
    if (l.ais) { this.deeds.ai(l.ais, l.each, at); e.stopPropagation(); return; }
    if (l.stage) { this.go(`st:${l.stage}`, no); return; }
    if (l.run) { this.openCard({}); return; }
    const square = x?.sq ?? l.of ?? (l.squares.length > 1 ? l.squares.find((id) => this.deeds.atWork(id)) : undefined) ?? l.squares[0];
    if (square) this.openCard({ square, ...(l.each ? { each: l.each } : {}) });
  }

  /** To where something is written, and lit for a moment. from: the line one comes from. */
  private go(anchor: string, from?: number): boolean {
    const to = this.text?.anchors.get(anchor);
    if (!to) return false;
    this.leave(from);
    const near = to.tab === this.at;
    if (!near) this.show(to.tab);
    this.bring(to.line, near);
    this.flash(to.line);
    return true;
  }
  private leave(line?: number) { this.trail = [...this.trail, { tab: this.at, line, ...this.eye }].slice(-TRAIL); this.back.hidden = false; }
  private goBack() {
    const p = this.trail.pop();
    if (!p) return;
    if (p.tab !== this.at) this.show(p.tab); else this.back.hidden = !this.trail.length;
    this.scroll.scrollTo({ top: p.top, left: p.left, behavior: still.matches ? "instant" : "smooth" });
    if (p.line !== undefined) this.flash(p.line);
    this.scroll.focus({ preventScroll: true });
  }
  private bring(line: number, smooth: boolean) {
    const el = this.rows.get(this.at)?.rows[line]?.el;
    if (el) this.scroll.scrollTo({ top: el.offsetTop - this.scroll.clientHeight * DOWN, left: 0, behavior: smooth && !still.matches ? "smooth" : "instant" });
  }
  private flash(line: number) {
    const el = this.rows.get(this.at)?.rows[line]?.line, lit = { boxShadow: "inset 0 0 0 1px var(--fc-lit-line)", backgroundColor: "var(--fc-lit)" };
    el?.animate([lit, { ...lit, offset: 0.55 }, { boxShadow: "inset 0 0 0 1px transparent", backgroundColor: "transparent" }], { duration: 1700, easing: "ease-out" });
  }

  // ---- the card ----

  /** A square: its line comes into view when it is out of it, its card opens. */
  goTo(square: string, flash = true) {
    const at = this.find((l) => !l.stage && l.squares.includes(square));
    if (!at) return;
    if (at.tab !== this.at) this.show(at.tab);
    const el = this.rows.get(this.at)!.rows[at.line].el, top = el.offsetTop - this.scroll.scrollTop;
    if (top < 0 || top + el.offsetHeight > this.scroll.clientHeight) this.bring(at.line, true);
    if (flash) this.flash(at.line);
    const { each } = this.lines[at.line];
    this.openCard({ square, ...(each ? { each } : {}) });
  }
  private find(is: (l: CodeLine) => boolean): { tab: CodeTab["id"]; line: number } | undefined {
    for (const x of this.text?.tabs ?? []) { const line = x.lines.findIndex(is); if (line >= 0) return { tab: x.id, line }; }
    return undefined;
  }
  /** Where a square stands: not where its whole stage is called. */
  private lineOf({ square, each }: CodeAt) { return this.find((l) => (square ? !l.stage && l.squares.includes(square) && l.each === each : !!l.run)); }
  private select() {
    const at = this.open && this.lineOf(this.open);
    for (const [id, { rows }] of this.rows) rows.forEach((x, i) => x.line.classList.toggle("sel", at?.tab === id && at.line === i));
  }
  openCard(at: CodeAt) {
    const same = this.open && this.open.square === at.square && this.open.each === at.each;
    this.open = at;
    this.select();
    if (!same) this.side.scrollTop = 0;
    this.renew();
  }
  close() {
    if (!this.open) return;
    const had = this.side.contains(document.activeElement);
    this.open = this.place = undefined;
    this.side.hidden = true;
    this.side.replaceChildren();
    this.select();
    this.deeds.shut();
    if (had) this.scroll.focus({ preventScroll: true });
  }
  private place?: (width: number) => void;
  private wide = 0;
  /** What is in the card has come and is of another size. */
  refit() { this.place?.(this.wide); }
  /** The open card as it is now: the keyboard stays in its field, what is scrolled in it stays so. */
  renew() {
    if (!this.open) return;
    const { side } = this, on = document.activeElement as HTMLElement | null, inside = on && side.contains(on) ? on : undefined, sel = inside instanceof HTMLTextAreaElement ? [inside.selectionStart, inside.selectionEnd] as const : undefined;
    const top = side.scrollTop, fields = Array.from(side.querySelectorAll<HTMLElement>("textarea, .voice-ghost"), (x) => [x, x.scrollTop] as const).filter(([, y]) => y), card = this.deeds.card(this.open);
    if (!card) { this.close(); return; }
    side.hidden = false;
    side.replaceChildren(this.shutBtn, card.el);
    this.place = card.placed;
    this.wide = side.clientWidth;
    card.placed(this.wide);
    side.scrollTop = top;
    for (const [x, y] of fields) x.scrollTop = y;
    if (inside?.isConnected && inside !== document.activeElement) { inside.focus({ preventScroll: true }); if (sel) (inside as HTMLTextAreaElement).setSelectionRange(...sel); }
  }
}

const pieces = new WeakMap<Element, CodePiece>();
const hints = { to: () => t("flow.codeGo"), parcel: (name: string) => t("flow.codeParcel", { name }) };
function piece(p: CodePiece): HTMLElement {
  const el = h("span", FAMILIES.includes(p.c) ? `ai fam-${p.c}` : p.c, p.s);
  if (p.c === "sec") el.prepend(h("i"));
  if (p.to || p.parcel) { el.classList.add("go"); el.title = p.to ? hints.to() : hints.parcel(p.parcel!); }
  pieces.set(el, p);
  return el;
}
const nowText = (m: CodeMark) => { const ms = m.since === undefined ? 0 : Date.now() - m.since; return ms < 60_000 ? m.text : `${m.text}, ${lasted(Math.floor(ms / 60_000) * 60_000)}`; };
