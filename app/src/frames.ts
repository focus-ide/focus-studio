// The page of a tab: the chat on one half, the frames the AIs open on the other; no frames - the chat takes it all. The
// halves change places with one button, the border between them is dragged. The git panel is a column of its own, the
// whole height of the AIs' half, at its left or right; the other frames share the rest: each new one is put to an edge,
// the borders between them are dragged too. The person closes nothing: the AIs open, move and close the frames.
// Every frame stays one element for the tab's life and is only placed (a page inside an iframe starts over when its
// element is moved in the document).
import type { FrameInfo, FrameKind, FrameSide } from "./tabTypes.js";
import { t } from "./i18n.js";

/** A frame, or two parts side by side ("row") or one above the other ("col"); ratio: the first part's share. */
type Tree = FrameKind | { dir: "row" | "col"; ratio: number; a: Tree; b: Tree };
interface Layout {
  v: 1;
  /** The AIs' half stands at the left. */
  swap: boolean;
  /** The chat's share of the page, percent. */
  chat: number;
  /** The git column: its side and its share of the AIs' half. */
  git: { side: "left" | "right"; share: number };
  tree: Tree | null;
  /** The open frames and who opened each. */
  by: Partial<Record<FrameKind, string>>;
  consoleW?: number;
}
interface Rect { x: number; y: number; w: number; h: number }

export const FRAMES: FrameKind[] = ["map", "git", "youtube", "board", "result"];
/** Where a frame goes, and its share, when the AI does not say. */
const PLACE: Record<FrameKind, { side: FrameSide; share: number }> = {
  map: { side: "left", share: 0.55 }, git: { side: "right", share: 0.42 }, youtube: { side: "bottom", share: 0.4 },
  board: { side: "right", share: 0.5 }, result: { side: "right", share: 0.45 },
};
const GAP = 8;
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

const SWAP = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13"/></svg>';

export class Frames {
  readonly root = h("div", "halves");
  private readonly split = h("div", "half-split");
  private readonly ai = h("section", "half ai");
  /** Changes the halves' places (stands in the chat's top row; only while there are two halves). */
  readonly swapBtn = h("button", "swap-btn") as HTMLButtonElement;
  private layout: Layout = { v: 1, swap: false, chat: 46, git: { side: "right", share: PLACE.git.share }, tree: null, by: {} };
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
    }
    this.swapBtn.innerHTML = SWAP;
    this.swapBtn.title = t("frames.swap");
    this.swapBtn.addEventListener("click", () => { this.layout.swap = !this.layout.swap; this.draw(); this.changed(); });
    this.split.addEventListener("mousedown", (e) => drag(e, (ev) => {
      const r = this.root.getBoundingClientRect(), x = ((ev.clientX - r.left) / r.width) * 100;
      this.layout.chat = clamp(this.layout.swap ? 100 - x : x, 20, 80);
      this.draw();
    }, () => this.save()));
    this.draw();
  }

  /** The layout kept with the tab. Frames opened before it came stay. */
  apply(v: any) {
    if (v && typeof v === "object" && v.v === 1) {
      const early = this.open_();
      const tree = readTree(v.tree, new Set());
      const by: Layout["by"] = {};
      for (const k of [...kinds(tree), ...(v.by?.git ? ["git" as const] : [])]) by[k] = String(v.by?.[k] ?? "focus");
      const was = this.layout;
      this.layout = {
        v: 1, swap: !!v.swap, chat: clamp(Number(v.chat) || 46, 20, 80),
        git: { side: v.git?.side === "left" ? "left" : "right", share: clamp(Number(v.git?.share) || PLACE.git.share, 0.1, 0.9) },
        tree, by, consoleW: Number(v.consoleW) || undefined,
      };
      for (const k of early) if (!by[k]) this.put(k, was.by[k] ?? "focus");
    }
    this.draw();
    this.changed(false);
  }
  get consoleWidth() { return this.layout.consoleW; }
  set consoleWidth(px: number | undefined) { this.layout.consoleW = px; this.save(); }

  has(k: FrameKind) { return k in this.layout.by; }
  private open_(): FrameKind[] { return FRAMES.filter((k) => this.has(k)); }

  /** Opens a frame at an edge (one already open moves there; without a side it stays where it is), with a share of the
   *  AIs' half (percent). */
  open(k: FrameKind, by: string, side?: FrameSide, size?: number) {
    const share = size ? clamp(size, 10, 90) / 100 : undefined;
    if (this.has(k) && !side) { if (share) this.resize(k, share); else return; }
    else this.put(k, this.layout.by[k] ?? by, side, share);
    this.draw();
    this.changed();
  }

  close(k: FrameKind): boolean {
    if (!this.has(k)) return false;
    delete this.layout.by[k];
    if (k !== "git") this.layout.tree = without(this.layout.tree, k);
    this.draw();
    this.changed();
    return true;
  }

  private put(k: FrameKind, by: string, side: FrameSide = PLACE[k].side, share?: number) {
    this.layout.by[k] = by;
    if (k === "git") {
      if (side === "left" || side === "right") this.layout.git.side = side;
      if (share) this.layout.git.share = share;
      return;
    }
    const rest = without(this.layout.tree, k), first = side === "left" || side === "top", s = share ?? PLACE[k].share;
    this.layout.tree = !rest ? k
      : { dir: side === "left" || side === "right" ? "row" : "col", ratio: first ? s : 1 - s, a: first ? k : rest, b: first ? rest : k };
  }

  private resize(k: FrameKind, share: number) {
    if (k === "git") { this.layout.git.share = share; return; }
    const walk = (n: Tree | null): boolean => {
      if (!n || typeof n === "string") return false;
      if (n.a === k) n.ratio = share; else if (n.b === k) n.ratio = 1 - share; else return walk(n.a) || walk(n.b);
      return true;
    };
    walk(this.layout.tree);
  }

  /** The open frames with where they stand. */
  list(): FrameInfo[] {
    const rects = this.rects().frames;
    return this.open_().map((kind) => {
      const by = this.layout.by[kind]!, r = rects.get(kind)!;
      if (r.w > 0.99 && r.h > 0.99) return { kind, by, side: this.layout.swap ? "left" : "right", note: "the whole AI half" };
      const side: FrameSide = r.w < 0.99 && r.x < 0.01 ? "left" : r.w < 0.99 && r.x + r.w > 0.99 ? "right" : r.y < 0.01 ? "top" : "bottom";
      return { kind, by, side };
    });
  }

  /** Every open frame's place and the borders between them, in shares of the AIs' half. */
  private rects() {
    const frames = new Map<FrameKind, Rect>(), borders: { at: Rect; dir: "row" | "col"; area: Rect; set: (share: number) => void }[] = [];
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
      const g = tree ? clamp(git.share, 0.1, 0.9) : 1, left = git.side === "left";
      frames.set("git", { x: left ? 0 : 1 - g, y: 0, w: g, h: 1 });
      if (tree) {
        rest = { x: left ? g : 0, y: 0, w: 1 - g, h: 1 };
        borders.push({ dir: "row", area: { x: 0, y: 0, w: 1, h: 1 }, at: { x: left ? g : 1 - g, y: 0, w: 0, h: 1 },
          set: (s) => { git.share = left ? s : 1 - s; } });
      }
    }
    if (tree) walk(tree, rest);
    return { frames, borders };
  }

  private draw() {
    const { frames, borders } = this.rects(), two = frames.size > 0;
    this.root.classList.toggle("swap", this.layout.swap);
    this.root.classList.toggle("two", two);
    this.root.style.setProperty("--chat-pct", `${this.layout.chat}%`);
    this.swapBtn.hidden = !two;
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
      s.style.left = pct(b.at.x, row ? -GAP / 2 : 0); s.style.top = pct(b.at.y, row ? 0 : -GAP / 2);
      s.style.width = row ? `${GAP}px` : pct(b.at.w); s.style.height = row ? pct(b.at.h) : `${GAP}px`;
      s.onmousedown = (e) => drag(e, (ev) => {
        const all = this.ai.getBoundingClientRect();
        const share = row ? ((ev.clientX - all.left) / all.width - b.area.x) / b.area.w : ((ev.clientY - all.top) / all.height - b.area.y) / b.area.h;
        b.set(clamp(share, 0.1, 0.9));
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
