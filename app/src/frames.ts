// The page of a tab: the chat, at the right until the person swaps the halves, and the place for everything else - the
// AIs' half. The border between them is dragged, the chat may be as narrow as CHAT_LEAST. Without a frame the chat takes
// the page. Frames in the AIs' half dock to its edges or to a side of one another: the AIs open and close them, the person
// drags them by their headers and drags the borders between them. The git panel docks to the left or the right only: a
// column of the whole height that keeps its width in pixels; what it leaves goes to the other frames, and with none of
// them to the map. Only the person makes it take the whole half, by dragging its border. A console that is out stands at
// the chat's edge of the window and takes its place from the chat; what the chat cannot give comes from the AIs' half.
// Every frame stays one element for the tab's life and is only placed (a page inside an iframe starts over when its
// element is moved in the document).
import type { FrameInfo, FrameKind, FrameSide } from "./tabTypes.js";

/** A frame, or two parts side by side ("row") or one above the other ("col"); ratio: the first part's share. */
type Tree = FrameKind | { dir: "row" | "col"; ratio: number; a: Tree; b: Tree };
interface Layout {
  v: 3;
  /** The AIs' half stands at the left, the chat at the right (so until the person swaps them). */
  swap: boolean;
  /** The chat's share of the page, percent. */
  chat: number;
  /** The git column: its side in the AIs' half and its width in pixels, once somebody chose it. */
  git: { side: "left" | "right"; w?: number };
  tree: Tree | null;
  /** The open frames and who opened each. */
  by: Partial<Record<FrameKind, string>>;
  consoleW?: number;
}
interface Rect { x: number; y: number; w: number; h: number }

export const FRAMES: FrameKind[] = ["map", "git", "youtube", "board", "result"];
/** Where a frame goes, and its share, when the AI does not say (git: GIT_W at most). */
const PLACE: Record<FrameKind, { side: FrameSide; share: number }> = {
  map: { side: "left", share: 0.55 }, git: { side: "left", share: 0.42 }, youtube: { side: "bottom", share: 0.4 },
  board: { side: "right", share: 0.5 }, result: { side: "right", share: 0.45 },
};
const GAP = 8;
const GIT_W = 440, GIT_MIN = 220;
/** Git dragged so far that less than this is left beside it takes the whole half: ALL as its width. */
const REST_LEAST = 120, ALL = 100_000;
/** The AIs' half is not dragged narrower than this. */
const HALF_LEAST = 260;
const CONSOLE_W = 690; // as in consoles.ts
/** The chat beside a console gives its place down to the first; the second is the least it is ever wide (narrower, and the
 *  console covers it). */
const CHAT_MIN = 420, CHAT_LEAST = 280;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const h = (tag: string, cls?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
};

const kinds = (n: Tree | null): FrameKind[] => (!n ? [] : typeof n === "string" ? [n] : [...kinds(n.a), ...kinds(n.b)]);
/** The tree without a frame; its neighbour takes the place. */
function without(n: Tree | null, k: FrameKind): Tree | null {
  if (!n || n === k) return null;
  if (typeof n === "string") return n;
  const a = without(n.a, k), b = without(n.b, k);
  return a && b ? { ...n, a, b } : a ?? b;
}
/** The tree with a frame put to a side of another one. */
function beside(n: Tree, at: FrameKind, k: FrameKind, side: FrameSide, share: number): Tree {
  if (n === at) return pair(n, k, side, share);
  return typeof n === "string" ? n : { ...n, a: beside(n.a, at, k, side, share), b: beside(n.b, at, k, side, share) };
}
function pair(rest: Tree, k: FrameKind, side: FrameSide, share: number): Tree {
  const first = side === "left" || side === "top";
  return { dir: side === "left" || side === "right" ? "row" : "col", ratio: first ? share : 1 - share, a: first ? k : rest, b: first ? rest : k };
}
/** A saved tree as far as it makes sense: known frames, each once. */
function readTree(v: any, seen: Set<string>): Tree | null {
  if (typeof v === "string") {
    if (v === "git" || !FRAMES.includes(v as FrameKind) || seen.has(v)) return null;
    seen.add(v);
    return v as FrameKind;
  }
  if (!v || typeof v !== "object") return null;
  const a = readTree(v.a, seen), b = readTree(v.b, seen);
  return a && b ? { dir: v.dir === "col" ? "col" : "row", ratio: clamp(Number(v.ratio) || 0.5, 0.1, 0.9), a, b } : a ?? b;
}

export class Frames {
  readonly root = h("div", "halves");
  private readonly split = h("div", "half-split");
  private readonly ai = h("section", "half ai");
  private layout: Layout = { v: 3, swap: true, chat: 46, git: { side: "left" }, tree: null, by: {} };
  /** The page's width; a hidden tab has none, the last one counts. */
  private pageW = 1600;
  private consoleOut = false;
  /** The AIs' half as wide as it is drawn. */
  private aiW = 0;
  /** Where a frame held by its header would go. */
  private readonly drop = h("div", "fr-drop");
  private splits: HTMLElement[] = [];
  /** After every change of what is open or where: the AIs are told, the tab reacts. */
  onChange?: (list: FrameInfo[]) => void;
  /** A frame came onto the page or left it. */
  onShown?: (kind: FrameKind, on: boolean) => void;
  /** Sizes or places changed (the video's window follows its frame). */
  onMoved?: () => void;
  private readonly shown = new Set<FrameKind>();

  constructor(private readonly chat: HTMLElement, private readonly overlay: HTMLElement,
    private readonly parts: Record<FrameKind, HTMLElement>, private readonly keep: (layout: unknown) => void) {
    this.chat.classList.add("half", "chat");
    this.root.append(this.chat, this.split, this.ai, this.overlay);
    for (const k of FRAMES) {
      parts[k].classList.add("fr");
      parts[k].dataset.frame = k;
      parts[k].hidden = true;
      this.ai.append(parts[k]);
      parts[k].addEventListener("mousedown", (e) => this.grab(k, e));
    }
    this.drop.hidden = true;
    this.ai.append(this.drop);
    this.split.addEventListener("mousedown", (e) => drag(e, (ev) => {
      const r = this.root.getBoundingClientRect(), x = this.layout.swap ? r.right - ev.clientX : ev.clientX - r.left;
      const [lo, hi] = this.chatEnds;
      this.layout.chat = (clamp(x - GAP / 2, lo, hi) / r.width) * 100;
      this.draw();
    }, () => this.save()));
    new ResizeObserver(() => { if (this.root.clientWidth && this.root.clientWidth !== this.pageW) this.draw(); }).observe(this.root);
    this.draw();
  }

  /** The least and the most of the chat, in pixels. */
  private get chatEnds(): [number, number] {
    const lo = Math.min(CHAT_LEAST, this.pageW * 0.5);
    return [lo, Math.max(lo, this.pageW - GAP - HALF_LEAST)];
  }
  /** The git column's width in an AIs' half that wide. */
  private gitIn(half: number) {
    const w = this.layout.git.w ?? Math.min(GIT_W, half * PLACE.git.share), room = half - GAP - REST_LEAST;
    return w >= ALL || room < GIT_MIN ? half : clamp(w, GIT_MIN, room);
  }

  /** The AIs' half and the place the chat gives to a console that is out. */
  private sizes() {
    const [lo, hi] = this.chatEnds, chat = clamp((this.pageW * this.layout.chat) / 100, lo, hi);
    const ai = this.two ? Math.floor(this.pageW - chat - GAP) : 0;
    if (!this.consoleOut) return { ai, push: 0 };
    const push = (this.layout.consoleW ?? CONSOLE_W) + GAP, left = this.pageW - push - (ai ? GAP : 0);
    const less = ai ? clamp(left - Math.min(chat, CHAT_MIN), Math.min(ai, HALF_LEAST), ai) : 0;
    return left - less >= CHAT_LEAST ? { ai: less, push } : { ai, push: 0 };
  }
  /** A console came out, went away or is dragged to another width. */
  setConsole(out: boolean, width?: number) {
    this.consoleOut = out;
    if (width) this.layout.consoleW = width;
    this.draw();
  }

  /** The layout kept with the tab. Frames opened before it came stay. */
  apply(v: any) {
    if (v && typeof v === "object" && (v.v === 1 || v.v === 2 || v.v === 3)) {
      const early = this.open_();
      const tree = readTree(v.tree, new Set());
      const by: Layout["by"] = {};
      for (const k of [...kinds(tree), ...(v.by?.git ? ["git" as const] : [])]) by[k] = String(v.by?.[k] ?? "focus");
      const was = this.layout;
      // version 1: the chat stood at the left unless it was swapped; before version 3 git had other places and widths
      this.layout = {
        v: 3, swap: v.v === 1 || !!v.swap, chat: clamp(Number(v.chat) || 46, 2, 98),
        git: v.v === 3 ? { side: v.git?.side === "right" ? "right" : "left", w: Number(v.git?.w) || undefined } : { side: "left" },
        tree, by, consoleW: Number(v.consoleW) || undefined,
      };
      for (const k of early) if (!by[k]) this.put(k, was.by[k] ?? "focus");
      this.fill();
    }
    this.draw();
    this.changed(false);
  }
  get consoleWidth() { return this.layout.consoleW; }
  set consoleWidth(px: number | undefined) { this.layout.consoleW = px; this.save(); }

  /** There are two halves: they can change places. */
  get two() { return this.open_().length > 0; }
  swap() { this.layout.swap = !this.layout.swap; this.draw(); this.changed(); }

  has(k: FrameKind) { return k in this.layout.by; }
  private open_(): FrameKind[] { return FRAMES.filter((k) => this.has(k)); }

  /** Opens a frame at an edge (one already open moves there; without a side it stays where it is), with a share of the
   *  AIs' half (percent). */
  open(k: FrameKind, by: string, side?: FrameSide, size?: number) {
    const share = size ? clamp(size, 10, 90) / 100 : undefined;
    if (k === "map" && this.layout.by.map === "focus") this.layout.by.map = by; // no longer there only to fill the place
    if (this.has(k) && !side) { if (share) this.resize(k, share); }
    else this.put(k, this.layout.by[k] ?? by, side, share);
    this.draw();
    this.changed();
  }

  close(k: FrameKind): boolean {
    if (!this.has(k)) return false;
    delete this.layout.by[k];
    if (k !== "git") this.layout.tree = without(this.layout.tree, k);
    else if (this.layout.tree === "map" && this.layout.by.map === "focus") { this.layout.tree = null; delete this.layout.by.map; }
    this.fill();
    this.draw();
    this.changed();
    return true;
  }

  /** Beside git there is always something: with no other frame open, the map. */
  private fill() {
    if (!this.has("git") || this.layout.tree) return;
    this.layout.tree = "map";
    this.layout.by.map ??= "focus";
  }

  private put(k: FrameKind, by: string, side: FrameSide = PLACE[k].side, share?: number, at?: FrameKind) {
    this.layout.by[k] = by;
    if (k === "git") {
      if (side === "left" || side === "right") this.layout.git.side = side;
      if (share) this.layout.git.w = Math.round(this.halfW * share);
      this.fill();
      return;
    }
    if (this.layout.git.w === ALL) delete this.layout.git.w; // git over the whole half gives place to a new frame
    if (k !== "map" && this.layout.tree === "map" && this.layout.by.map === "focus") { this.layout.tree = null; delete this.layout.by.map; } // it only filled the place
    const rest = without(this.layout.tree, k), s = share ?? PLACE[k].share;
    this.layout.tree = !rest ? k : at && kinds(rest).includes(at) ? beside(rest, at, k, side, s) : pair(rest, k, side, s);
  }
  private get halfW() { return this.aiW || this.pageW * (1 - this.layout.chat / 100) - GAP; }

  private resize(k: FrameKind, share: number) {
    if (k === "git") { this.layout.git.w = Math.round(this.halfW * share); return; }
    const walk = (n: Tree | null): boolean => {
      if (!n || typeof n === "string") return false;
      if (n.a === k) n.ratio = share; else if (n.b === k) n.ratio = 1 - share; else return walk(n.a) || walk(n.b);
      return true;
    };
    walk(this.layout.tree);
  }

  // ---- a frame dragged by its header ----

  /** A press on a frame's header that moves: the frame goes where it is let go - to an edge of the AIs' half, or to a side
   *  of the frame under the mouse; git to the left or the right edge. */
  private grab(k: FrameKind, e: MouseEvent) {
    const on = e.target as HTMLElement;
    if (e.button !== 0 || !on.closest(HEADS) || on.closest("button, input, a, select, textarea")) return;
    const x0 = e.clientX, y0 = e.clientY;
    let to: Drop | undefined, moving = false;
    const move = (ev: MouseEvent) => {
      if (!moving && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
      if (!moving) { moving = true; document.body.classList.add("resizing", "frame-moving"); this.parts[k].classList.add("moving"); }
      to = this.dropAt(k, ev);
      this.drop.hidden = !to;
      if (to) Object.assign(this.drop.style, { left: `${to.at.x * 100}%`, top: `${to.at.y * 100}%`, width: `${to.at.w * 100}%`, height: `${to.at.h * 100}%` });
    };
    const end = (ev?: Event) => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", end);
      window.removeEventListener("keydown", esc, true);
      document.body.classList.remove("resizing", "frame-moving");
      this.parts[k].classList.remove("moving");
      this.drop.hidden = true;
      if (!moving || !to || ev?.type !== "mouseup") return;
      this.put(k, this.layout.by[k] ?? "user", to.side, k === "git" ? undefined : to.beside ? 0.5 : undefined, to.beside);
      this.draw();
      this.changed();
    };
    const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); end(); } };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", end);
    window.addEventListener("keydown", esc, true);
  }

  private dropAt(k: FrameKind, e: MouseEvent): Drop | undefined {
    const all = this.ai.getBoundingClientRect(), x = (e.clientX - all.left) / all.width, y = (e.clientY - all.top) / all.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return undefined;
    const frames = this.rects().frames;
    if (k === "git") {
      const w = Math.min(frames.get("git")!.w, 0.5);
      return x < 0.5 ? { side: "left", at: { x: 0, y: 0, w, h: 1 } } : { side: "right", at: { x: 1 - w, y: 0, w, h: 1 } };
    }
    const g = frames.get("git"), free: Rect = !g ? { x: 0, y: 0, w: 1, h: 1 } : { x: g.x > 0 ? 0 : g.w, y: 0, w: 1 - g.w, h: 1 };
    if (this.layout.tree === k || !holds(free, x, y)) return undefined; // alone there, or over git
    const edge = near(free, x, y, all);
    if (edge.px < 48) return { side: edge.side, at: part(free, edge.side, PLACE[k].share) };
    for (const [o, r] of frames) {
      if (o === k || o === "git" || !holds(r, x, y)) continue;
      const side = near(r, x, y, all).side;
      return { side, beside: o, at: part(r, side, 0.5) };
    }
    return undefined;
  }

  /** The open frames with where they stand. */
  list(): FrameInfo[] {
    const rects = this.rects().frames;
    return this.open_().map((kind) => {
      const by = this.layout.by[kind]!, r = rects.get(kind);
      if (!r) return { kind, by, side: "left", note: "out of sight: the user widened git over the whole AI half" };
      if (r.w > 0.99 && r.h > 0.99) return { kind, by, side: this.layout.swap ? "left" : "right", note: "the whole AI half" };
      const side: FrameSide = r.w < 0.99 && r.x < 0.01 ? "left" : r.w < 0.99 && r.x + r.w > 0.99 ? "right" : r.y < 0.01 ? "top" : "bottom";
      return { kind, by, side };
    });
  }

  /** Every open frame's place and the borders between them, in shares of the AIs' half. */
  private rects() {
    const frames = new Map<FrameKind, Rect>(), borders: { at: Rect; dir: "row" | "col"; area: Rect; git?: boolean; set: (share: number) => void }[] = [];
    const walk = (n: Tree, r: Rect) => {
      if (typeof n === "string") { frames.set(n, r); return; }
      const row = n.dir === "row", k = clamp(n.ratio, 0.1, 0.9);
      walk(n.a, row ? { ...r, w: r.w * k } : { ...r, h: r.h * k });
      walk(n.b, row ? { ...r, x: r.x + r.w * k, w: r.w * (1 - k) } : { ...r, y: r.y + r.h * k, h: r.h * (1 - k) });
      borders.push({ dir: n.dir, area: r, set: (s) => { n.ratio = s; },
        at: row ? { x: r.x + r.w * k, y: r.y, w: 0, h: r.h } : { x: r.x, y: r.y + r.h * k, w: r.w, h: 0 } });
    };
    let rest: Rect = { x: 0, y: 0, w: 1, h: 1 };
    const { tree, git } = this.layout;
    if (this.has("git")) {
      const g = clamp(this.gitIn(this.halfW) / this.halfW, 0, 1), left = git.side === "left";
      frames.set("git", { x: left ? 0 : 1 - g, y: 0, w: g, h: 1 });
      rest = { x: left ? g : 0, y: 0, w: 1 - g, h: 1 };
      borders.push({ dir: "row", area: { x: 0, y: 0, w: 1, h: 1 }, at: { x: left ? g : 1 - g, y: 0, w: 0, h: 1 }, git: true,
        set: (s) => { const w = (left ? s : 1 - s) * this.halfW; git.w = this.halfW - w - GAP < REST_LEAST ? ALL : Math.round(Math.max(w, GIT_MIN)); } });
      if (g > 0.999) return { frames, borders };
    }
    if (tree) walk(tree, rest);
    return { frames, borders };
  }

  private draw() {
    this.pageW = this.root.clientWidth || this.pageW;
    const s = this.sizes(), two = this.two;
    this.aiW = s.ai;
    const { frames, borders } = this.rects();
    this.root.classList.toggle("swap", this.layout.swap);
    this.root.classList.toggle("two", two);
    this.root.style.setProperty("--ai-w", `${s.ai}px`);
    this.root.style.setProperty("--con-push", `${s.push}px`);
    const pct = (v: number, add = 0) => `calc(${(v * 100).toFixed(3)}% + ${add}px)`;
    for (const k of FRAMES) {
      const el = this.parts[k], r = frames.get(k);
      el.hidden = !r;
      if (!r) continue;
      // half of the gap at every side that has a neighbour
      const l = r.x > 0.001 ? GAP / 2 : 0, tp = r.y > 0.001 ? GAP / 2 : 0;
      const rt = r.x + r.w < 0.999 ? GAP / 2 : 0, bt = r.y + r.h < 0.999 ? GAP / 2 : 0;
      el.style.left = pct(r.x, l); el.style.top = pct(r.y, tp);
      el.style.width = pct(r.w, -l - rt); el.style.height = pct(r.h, -tp - bt);
    }
    while (this.splits.length > borders.length) this.splits.pop()!.remove();
    while (this.splits.length < borders.length) { const s = h("div"); this.splits.push(s); this.ai.append(s); }
    borders.forEach((b, i) => {
      const s = this.splits[i], row = b.dir === "row";
      s.className = `fr-split ${b.dir}`;
      // git over the whole half: its border stays at hand, inside
      s.style.left = pct(b.at.x, !row ? 0 : b.at.x < 0.001 ? 0 : b.at.x > 0.999 ? -GAP : -GAP / 2); s.style.top = pct(b.at.y, row ? 0 : -GAP / 2);
      s.style.width = row ? `${GAP}px` : pct(b.at.w); s.style.height = row ? pct(b.at.h) : `${GAP}px`;
      s.onmousedown = (e) => drag(e, (ev) => {
        const all = this.ai.getBoundingClientRect();
        const share = row ? ((ev.clientX - all.left) / all.width - b.area.x) / b.area.w : ((ev.clientY - all.top) / all.height - b.area.y) / b.area.h;
        b.set(b.git ? clamp(share, 0, 1) : clamp(share, 0.1, 0.9));
        this.draw();
      }, () => this.save());
    });
    for (const k of FRAMES) {
      const on = frames.has(k);
      if (on === this.shown.has(k)) continue;
      if (on) this.shown.add(k); else this.shown.delete(k);
      this.onShown?.(k, on);
    }
    this.onMoved?.();
  }

  private changed(save = true) {
    if (save) this.save();
    this.onChange?.(this.list());
  }
  private save() { this.keep(this.layout); }
}

/** The frames' headers: what a frame is dragged by. */
const HEADS = ".panel-head, .files-head, .yt-head, .duo-phead, .duo-rbar";
interface Drop { side: FrameSide; beside?: FrameKind; at: Rect }
const holds = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
/** The side of a rectangle nearest to a point, and how far it is in pixels. */
function near(r: Rect, x: number, y: number, all: DOMRect): { side: FrameSide; px: number } {
  const to: [FrameSide, number][] = [["left", (x - r.x) * all.width], ["right", (r.x + r.w - x) * all.width], ["top", (y - r.y) * all.height], ["bottom", (r.y + r.h - y) * all.height]];
  const [side, px] = to.reduce((a, b) => (b[1] < a[1] ? b : a));
  return { side, px };
}
/** The part of a rectangle at its side. */
function part(r: Rect, side: FrameSide, k: number): Rect {
  const w = r.w * k, hh = r.h * k;
  return side === "left" ? { ...r, w } : side === "right" ? { ...r, x: r.x + r.w - w, w } : side === "top" ? { ...r, h: hh } : { ...r, y: r.y + r.h - hh, h: hh };
}

/** A border held by the mouse until it is let go. */
function drag(e: MouseEvent, move: (e: MouseEvent) => void, done: () => void) {
  if (e.button !== 0) return;
  e.preventDefault();
  document.body.classList.add("resizing");
  const up = () => {
    window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up);
    document.body.classList.remove("resizing");
    done();
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}
