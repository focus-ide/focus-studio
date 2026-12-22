// The consoles of a tab's AIs: one terminal per AI, all alive and at their real size all the time (the menus their
// programs show are read off these screens), one of them at a time slides out at the chat's edge of the window; the chat gives it the place. Its header has
// the AI's name and a cross; another AI's console takes its place at once.
import type { FocusApi } from "../bridge.js";
import type { MemberInfo } from "../tabTypes.js";
import { familyClass } from "./members.js";
import { llmIcon } from "./llmIcons.js";
import { t } from "./i18n.js";
import { terminalTheme } from "./skins.js";

declare const Terminal: any;
declare const FitAddon: any;

/** A console that cannot be measured yet starts at this size. */
const COLS = 120, ROWS = 40;
/** Smaller than this the console's box is squeezed, not a size to work in. */
const MIN_COLS = 10, MIN_ROWS = 3;
/** Lines kept above the screen. */
const SCROLLBACK = 10_000;
/** The box changing (its edge dragged, the window resized) is fitted once it has been still this long: every change
 *  resizes the program's pty, and Claude prints its whole conversation again on a new width. */
const FIT_QUIET_MS = 120;
const WIDTH = 690, MIN_WIDTH = 360;
/** An AI asking at its start whether to trust the folder does it within this time. */
const TRUST_MS = 120_000;

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** A terminal at the end of its output shows the end: its scrollbar is put back there too (it can drift while the
 *  terminal is hidden, and the next wheel turn would then jump to the top). Scrolled up by the person: left alone. */
function keepAtEnd(term: any) {
  const b = term.buffer?.active;
  if (!b || b.viewportY < b.baseY) return;
  const vp = term.element?.querySelector(".xterm-viewport") as HTMLElement | null;
  if (vp && vp.scrollHeight - vp.clientHeight - vp.scrollTop > 1) vp.scrollTop = vp.scrollHeight;
}

/** The terminals' text size: one for the whole window (kept by renderer.ts). */
export interface FontControl { get(): number; set(px: number): void; reset(): void }
interface Console { box: HTMLElement; term: any; fit: any; born: number; started: boolean; trust?: boolean }

export class Consoles {
  readonly root = h("section", "console");
  private readonly oval = h("span", "oval");
  private readonly body = h("div", "con-body");
  private readonly all = new Map<string, Console>();
  private members: MemberInfo[] = [];
  private fitTimer = 0;
  /** Whose console is out. */
  current?: string;
  width = WIDTH;
  /** Opened, closed or another one's (undefined: closed). */
  onChange?: (mid: string | undefined) => void;
  /** The box moved or changed its size (the video under it is cut to what is seen). */
  onMoved?: () => void;
  /** Its width changes under the mouse. */
  onSize?: () => void;
  /** The width was dragged. */
  onWidth?: () => void;
  /** Something was drawn on this AI's screen. */
  onScreen?: (mid: string) => void;
  /** Its program asks something about trust at its start. */
  onTrust?: (mid: string) => void;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: FocusApi, private readonly font: FontControl) {
    const head = h("header", "con-head"), x = h("button", "con-x", "×"), grip = h("div", "con-grip");
    x.title = t("member.consoleHide");
    x.addEventListener("click", () => this.close());
    head.append(this.oval, h("span", "con-word", t("member.consoleWord")), x);
    this.root.append(grip, head, this.body);
    grip.addEventListener("mousedown", (e) => this.drag(e));
    // text size: Ctrl+wheel here, Ctrl+= / Ctrl+- / Ctrl+0 in the terminal
    this.body.addEventListener("wheel", (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      font.set(font.get() + (e.deltaY < 0 ? 1 : -1));
    }, { capture: true, passive: false });
    this.root.addEventListener("transitionend", (e) => { if (e.target === this.root) this.onMoved?.(); });
    new ResizeObserver(() => { this.refit(); this.onMoved?.(); }).observe(this.body);
    this.setWidth(WIDTH);
  }

  setWidth(px: number) {
    this.width = Math.max(MIN_WIDTH, Math.round(px) || WIDTH);
    this.root.style.setProperty("--con-w", `${this.width}px`);
  }

  /** The AIs of the tab: a console for each newcomer, those of the ones who left go. run: their programs may start. */
  sync(list: MemberInfo[], run: boolean) {
    this.members = list.filter((m) => !m.gone);
    for (const [mid, c] of this.all) {
      if (this.members.some((m) => m.id === mid)) continue;
      if (this.current === mid) this.close();
      this.all.delete(mid);
      try { c.term.dispose(); } catch { /* gone */ }
      c.box.remove();
    }
    for (const m of this.members) {
      const c = this.all.get(m.id) ?? this.make(m);
      if (!run || c.started) continue;
      c.started = true;
      this.fit(c);
      this.api.memberStart(this.id, m.id, c.term.cols, c.term.rows);
    }
    this.drawHead();
  }

  private make(m: MemberInfo): Console {
    const mid = m.id, box = h("div", "con-term");
    this.body.append(box);
    const term = new Terminal({
      cols: COLS, rows: ROWS, fontFamily: "Cascadia Mono, Menlo, Consolas, monospace", fontSize: this.font.get(), cursorBlink: true,
      scrollback: SCROLLBACK, allowProposedApi: true, allowTransparency: true,
      minimumContrastRatio: 4.5, // readable in every skin, also the programs' own colors on a light one
      theme: terminalTheme(this.page),
    });
    const fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open(box);
    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      if (e.type !== "keydown" || !e.ctrlKey || e.altKey || e.metaKey) return true;
      // Ctrl+C with text selected copies it; without a selection it goes to the program (interrupt)
      if (e.code === "KeyC" && term.hasSelection()) {
        void navigator.clipboard.writeText(term.getSelection()).catch(() => undefined);
        term.clearSelection();
        return false;
      }
      if (e.code === "Equal" || e.code === "NumpadAdd") { e.preventDefault(); this.font.set(this.font.get() + 1); return false; }
      if (e.code === "Minus" || e.code === "NumpadSubtract") { e.preventDefault(); this.font.set(this.font.get() - 1); return false; }
      if (e.code === "Digit0" || e.code === "Numpad0") { e.preventDefault(); this.font.reset(); return false; }
      return true;
    });
    term.onData((d: string) => this.api.memberInput(this.id, mid, d));
    term.onResize(({ cols, rows }: { cols: number; rows: number }) => { if (c.started) this.api.memberResize(this.id, mid, cols, rows); });
    term.onWriteParsed(() => this.onScreen?.(mid));
    const c: Console = { box, term, fit, born: Date.now(), started: false };
    this.all.set(mid, c);
    return c;
  }

  write(mid: string, d: string) {
    const c = this.all.get(mid);
    if (!c) return;
    c.term.write(d);
    if (!c.trust && Date.now() - c.born < TRUST_MS && /trust/i.test(d)) { c.trust = true; this.onTrust?.(mid); }
  }
  /** A gray line of Focus's own in an AI's console. */
  say(mid: string, text: string) { this.all.get(mid)?.term.write(`\r\n\x1b[90m[${text}]\x1b[0m\r\n`); }
  /** Its conversation starts over: an empty console. */
  reset(mid: string) {
    const c = this.all.get(mid);
    if (!c) return;
    c.term.reset();
    c.born = Date.now();
    c.trust = false;
  }

  /** The bottom screen of an AI's console, line by line. */
  screen(mid: string): string[] {
    const term = this.all.get(mid)?.term;
    if (!term) return [];
    const b = term.buffer.active, out: string[] = [];
    for (let y = 0; y < term.rows; y++) out.push(b.getLine(b.baseY + y)?.translateToString(true) ?? "");
    return out;
  }

  /** Every program draws its screen again, asked by a change of size (the terminals of a page loaded anew are empty). */
  redraw() {
    for (const [mid, c] of this.all) {
      const { cols, rows } = c.term;
      this.api.memberResize(this.id, mid, cols, rows - 1);
      setTimeout(() => { if (this.all.has(mid)) this.api.memberResize(this.id, mid, c.term.cols, c.term.rows); }, 300);
    }
  }

  /** focus: the keyboard goes to it (not when it comes out by itself: the person may be typing elsewhere). */
  open(mid: string, focus = true) {
    if (!this.all.has(mid)) return;
    this.current = mid;
    this.drawHead();
    this.root.classList.add("open");
    this.onChange?.(mid);
    this.onMoved?.();
    this.refit(true);
    if (focus) this.all.get(mid)!.term.focus();
  }
  close() {
    if (!this.current) return;
    this.current = undefined;
    this.root.classList.remove("open");
    this.onChange?.(undefined);
    setTimeout(() => this.onMoved?.(), 300); // slid away (with animations off no transition tells it)
  }
  /** The place of the console that is out, in the window (as if it had slid out already). */
  box(): DOMRect | undefined {
    const host = this.current ? this.root.offsetParent?.getBoundingClientRect() : undefined;
    return host && new DOMRect(host.left + this.root.offsetLeft, host.top + this.root.offsetTop, this.root.offsetWidth, this.root.offsetHeight);
  }
  toggle(mid: string) { if (this.current === mid) this.close(); else this.open(mid); }

  private drawHead() {
    for (const [mid, c] of this.all) c.box.classList.toggle("on", mid === this.current);
    const m = this.members.find((x) => x.id === this.current);
    if (!m) return; // sliding away: its name stays till it is out of sight
    this.root.classList.remove(...Array.from(this.root.classList).filter((x) => /^(fam|tint)-/.test(x)));
    this.root.classList.add(...familyClass(m).split(" "));
    this.oval.replaceChildren(llmIcon(m.kind), m.name);
  }

  /** now: at once; else once the box stops changing. A hidden tab keeps its size until it is shown. */
  refit(now = false) {
    clearTimeout(this.fitTimer);
    if (!now) { this.fitTimer = window.setTimeout(() => this.refit(true), FIT_QUIET_MS); return; }
    if (!this.page.classList.contains("on")) return;
    for (const c of this.all.values()) this.fit(c);
  }

  /** Fits a console to the box once its size really changed, never to a squeezed one. */
  private fit(c: Console) {
    let d: { cols: number; rows: number } | undefined;
    try { d = c.fit.proposeDimensions(); } catch { return; }
    if (!d || !(d.cols >= MIN_COLS && d.rows >= MIN_ROWS)) return;
    if (d.cols !== c.term.cols || d.rows !== c.term.rows) { try { c.fit.fit(); } catch { /* not laid out */ } }
    keepAtEnd(c.term);
  }

  setFont(px: number) {
    for (const c of this.all.values()) if (c.term.options.fontSize !== px) c.term.options.fontSize = px;
    this.refit();
  }
  setTheme() {
    const theme = terminalTheme(this.page);
    for (const c of this.all.values()) try { c.term.options.theme = theme; } catch { /* disposed */ }
  }
  dispose() {
    clearTimeout(this.fitTimer);
    for (const c of this.all.values()) try { c.term.dispose(); } catch { /* gone */ }
    this.all.clear();
  }

  /** The console's edge towards the chat dragged. */
  private drag(e: MouseEvent) {
    e.preventDefault();
    const x0 = e.clientX, w0 = this.root.getBoundingClientRect().width, left = !this.root.closest(".swap"); // the chat stands at the left, so does the console
    const max = (this.root.parentElement?.clientWidth ?? innerWidth) - 300;
    document.body.classList.add("resizing");
    const move = (ev: MouseEvent) => { this.setWidth(Math.min(max, w0 + (left ? ev.clientX - x0 : x0 - ev.clientX))); this.onSize?.(); };
    const up = () => {
      window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up);
      document.body.classList.remove("resizing");
      this.onWidth?.();
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }
}
