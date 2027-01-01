// The page of a tab: the chat, a column of its own at the right (at the left after the person moved it there), and the AIs'
// half beside it, where the frames stand in ready sets. The chat has one width in every set and never takes the free
// place: with nothing to show the half is empty and the skin's picture is seen there. Git is a narrow column at the edge
// away from the chat, of one width too; between git and the chat stand one or two big frames, always in the same order.
// Instead of a ready set an AI may lay the frames out by a line of its own (arrange.ts): that is the set "own".
// YouTube is in every set: under git, or, without git, floating over the corner away from the chat, where it moves nobody.
// Folded it is a thin bar. The AIs choose the set, the person asks them for another in the chat.
// Only the borders and the floating video's corner are dragged; a double click on one gives it its usual size back. A
// console that is out stands at the chat's edge of the window and takes its place from the empty half, then from the chat,
// then from the frames. Every frame stays one element for the tab's life and is only placed (a page inside an iframe
// starts over when its element is moved in the document).
import type { FrameKind, FrameSet, FramesInfo } from "../tabTypes.js";
import { framesOf, layPlaces, leastWide, readPlaces, type Rect, type Spot, without, writePlaces } from "./arrange.js";
import { drag } from "./helpers.js";
import { t } from "./i18n.js";

type Big = "map" | "board" | "result" | "workflow";
export type ReadySet = Exclude<FrameSet, "own">;
/** What stands in a set: the git column, and the big frames from left to right. */
export const SETS: Record<ReadySet, { git: boolean; big: Big[] }> = {
  none: { git: false, big: [] },
  git: { git: true, big: [] },
  code: { git: true, big: ["map"] },
  code_result: { git: true, big: ["map", "result"] },
  result: { git: false, big: ["result"] },
  board: { git: false, big: ["board"] },
  board_result: { git: false, big: ["board", "result"] },
  map_board: { git: false, big: ["map", "board"] },
  workflow: { git: false, big: ["workflow"] },
  workflow_result: { git: false, big: ["workflow", "result"] },
};
export const SET_IDS = Object.keys(SETS) as ReadySet[];
/** The set that shows one more frame, by the set that is there. */
const WITH: Record<"git" | Big, Partial<Record<FrameSet, ReadySet>>> = {
  git: { none: "git", result: "code_result", board: "git", board_result: "code_result", map_board: "code", workflow: "git", workflow_result: "code_result" },
  map: { none: "code", git: "code", result: "code_result", board: "map_board", board_result: "map_board", workflow: "code", workflow_result: "code_result" },
  board: { none: "board", git: "board", code: "map_board", code_result: "board_result", result: "board_result", workflow: "board", workflow_result: "board_result" },
  result: { none: "result", git: "code_result", code: "code_result", board: "board_result", map_board: "board_result", workflow: "workflow_result" },
  workflow: { none: "workflow", git: "workflow", code: "workflow", code_result: "workflow_result", result: "workflow_result", board: "workflow", board_result: "workflow_result", map_board: "workflow" },
};
const FRAMES: FrameKind[] = ["map", "git", "youtube", "board", "result", "workflow"];

interface Layout {
  v: 4;
  /** The chat stands at the right (so until the person moves it). */
  swap: boolean;
  set: FrameSet;
  /** Set "own": how they lie. */
  own?: string;
  /** Who chose the set: a member's id, "user" (a click that needs a frame), "focus". */
  by: string;
  /** Sizes somebody dragged; without one the usual size. The chat: percent of the page; git: pixels. */
  chat?: number;
  git?: number;
  /** The first big frame's share of a set with two. */
  split: Partial<Record<FrameSet, number>>;
  /** YouTube unfolded; its height under git and its width when it floats, in pixels. */
  yt: { open: boolean; h?: number; w?: number };
  consoleW?: number;
  /** The message box's height, in pixels. */
  input?: number;
}
/** A border that is dragged: to: the mouse, from the left top corner of the AIs' half; reset: the usual size again. */
interface Border { cls: string; at: Rect; to: (x: number, y: number) => void; reset: () => void }

const GAP = 8;
const CHAT_SHARE = 0.3, CHAT_W = 460;
/** The chat beside a console gives its place down to the first; the second is the least it is ever wide (narrower, and the
 *  console covers it). */
const CHAT_MIN = 420, CHAT_LEAST = 280;
const GIT_W = 440, GIT_MIN = 220, GIT_H = 200;
const BIG_LEAST = 260;
/** Two big frames in a place narrower than this stand one above the other. */
const STACK = 760;
/** The video: its folded bar, the least sizes, how far it floats from the edges. */
const BAR = 30, BAR_W = 300, YT_W = 440, YT_LEAST = 240, YT_H = 130, OFF = 12;
/** The YouTube frame's height with a 16:9 picture in it (the head, the link field and the margins around it). */
const ytHeight = (w: number) => Math.round(((w - 14) * 9) / 16 + 72);
const CONSOLE_W = 690; // as in consoles.ts
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const h = (tag: string, cls?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
};

/** The set nearest to a list of frames (a layout kept by an earlier version). */
function nearest(open: string[]): ReadySet {
  let best: ReadySet = "none", most = 0;
  for (const id of SET_IDS) {
    const has = [...(SETS[id].git ? ["git"] : []), ...SETS[id].big], n = has.filter((k) => open.includes(k)).length;
    const score = n * 2 - (has.length - n);
    if (score > most) { most = score; best = id; }
  }
  return best;
}
const size = (v: unknown, lo: number, hi: number) => (Number(v) >= lo && Number(v) <= hi ? Number(v) : undefined);

export class Frames {
  readonly root = h("div", "halves");
  private readonly split = h("div", "half-split");
  private readonly ai = h("section", "half ai");
  private layout: Layout = { v: 4, swap: true, set: "none", by: "focus", split: {}, yt: { open: false } };
  /** The page's size; a hidden tab has none, the last one counts. */
  private pageW = 1600;
  private pageH = 900;
  private consoleOut = false;
  /** The tab is in a project; without one git has nothing to show and leaves its place to the big frames. */
  private project = true;
  private borders: HTMLElement[] = [];
  /** Asked for before the kept layout came. */
  private early?: { kind: FrameKind; by: string }[] = [];
  /** After every change of what is shown or of who chose it: the AIs are told, the tab reacts. */
  onChange?: (info: FramesInfo) => void;
  /** A frame came onto the page or left it (YouTube: unfolded or folded). */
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
    parts.youtube.addEventListener("fold", () => this.video(!this.layout.yt.open)); // its own button
    this.split.addEventListener("mousedown", (e) => drag(e, (ev) => {
      const r = this.root.getBoundingClientRect(), x = this.layout.swap ? r.right - ev.clientX : ev.clientX - r.left;
      const [lo, hi] = this.chatEnds;
      this.layout.chat = (clamp(x - GAP / 2, lo, hi) / r.width) * 100;
      this.draw();
    }, () => this.save()));
    this.split.addEventListener("dblclick", () => { delete this.layout.chat; this.draw(); this.save(); });
    new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: hh } = this.root;
      if (w && (w !== this.pageW || hh !== this.pageH)) this.draw();
    }).observe(this.root);
    this.draw();
  }

  // ---- what is shown ----

  /** The arrangement of set "own"; its shares change with the borders. */
  private tree?: Spot;
  /** YouTube has a place in it, and is unfolded. */
  private get docked() { return this.layout.set === "own" && this.layout.yt.open && framesOf(this.tree!).includes("youtube"); }
  /** What the set shows in this tab. */
  private get now(): { git: boolean; big: Big[] } {
    if (this.layout.set === "own") { const all = framesOf(this.tree!); return { git: all.includes("git"), big: all.filter((k): k is Big => k !== "git" && k !== "youtube") }; }
    const { git, big } = SETS[this.layout.set];
    return { git: git && (this.project || !big.length), big };
  }
  has(k: FrameKind): boolean {
    return k === "youtube" ? this.layout.yt.open : k === "git" ? this.now.git : this.now.big.includes(k);
  }
  get info(): FramesInfo {
    const { git, big } = this.now;
    return { set: this.layout.set, frames: [...(git ? ["git" as const] : []), ...big], by: this.layout.by, ...(this.layout.set === "own" ? { own: this.layout.own } : {}) };
  }
  /** The chat stands at the left. */
  get chatLeft() { return !this.layout.swap; }

  /** A frame is wanted on the page: the set that has it too. */
  open(k: FrameKind, by: string) {
    if (this.early) this.early.push({ kind: k, by });
    if (k === "youtube") return this.video(true);
    if (this.layout.set === "own") { if (!this.has(k)) this.arrange(`(${this.layout.own}) | ${k} 40`, by); return; } // it gets a place beside them
    const to = WITH[k][this.layout.set]; // none: it is in the set (git may have no place there: the tab is in no project)
    if (to) this.choose(to, by);
  }
  choose(set: ReadySet, by: string) {
    if (set !== this.layout.set) this.layout.by = by;
    this.layout.set = set;
    this.layout.own = this.tree = undefined;
    this.draw();
    this.changed();
  }
  /** The frames laid out by a line of one's own; answers what is wrong with it, "" when they lie so. */
  arrange(text: string, by: string): string {
    const tree = readPlaces(text);
    if (typeof tree === "string") return tree;
    this.tree = tree;
    Object.assign(this.layout, { set: "own", own: writePlaces(tree), by });
    if (framesOf(tree).includes("youtube")) this.layout.yt.open = true;
    this.draw();
    this.changed();
    return "";
  }
  /** YouTube unfolded or folded into its bar. */
  video(on: boolean) {
    if (on === this.layout.yt.open) return;
    this.layout.yt.open = on;
    this.draw();
    this.save();
  }
  /** The chat to the other side, git and YouTube with the half's outer edge; the big frames keep their order. */
  swap() { this.layout.swap = !this.layout.swap; this.draw(); this.changed(); }
  /** The tab entered a project or left it. */
  setProject(on: boolean) {
    if (on === this.project) return;
    this.project = on;
    this.draw();
    this.changed(false);
  }
  /** A console came out, went away or is dragged to another width. */
  setConsole(out: boolean, width?: number) {
    this.consoleOut = out;
    if (width) this.layout.consoleW = width;
    this.draw();
  }
  get consoleWidth() { return this.layout.consoleW; }
  set consoleWidth(px: number | undefined) { this.layout.consoleW = px; this.save(); }

  get inputHeight() { return this.layout.input; }
  set inputHeight(px: number | undefined) { this.layout.input = px; this.save(); }

  /** The layout kept with the tab. What was asked for before it came is shown too. */
  apply(v: any) {
    if (v && typeof v === "object" && v.v >= 1 && v.v <= 4) {
      const l: Layout = {
        v: 4, swap: v.v === 1 || !!v.swap, set: "none", by: "focus", split: {}, yt: { open: false },
        chat: size(v.chat, 2, 98), consoleW: Number(v.consoleW) || undefined, input: size(v.input, 40, 10_000), // version 1: the chat stood at the left unless it was swapped
      };
      if (v.v === 4) {
        if (Object.hasOwn(SETS, v.set)) { l.set = v.set; l.by = String(v.by ?? "focus"); }
        const tree = v.set === "own" ? readPlaces(String(v.own ?? "")) : "";
        this.tree = typeof tree === "string" ? undefined : tree;
        if (this.tree) Object.assign(l, { set: "own", own: writePlaces(this.tree), by: String(v.by ?? "focus") });
        l.git = size(v.git, GIT_MIN, 10_000);
        for (const id of SET_IDS) { const s = size(v.split?.[id], 0.05, 0.95); if (s) l.split[id] = s; }
        l.yt = { open: !!v.yt?.open, h: size(v.yt?.h, YT_H, 10_000), w: size(v.yt?.w, YT_LEAST, 10_000) };
      } else { // frames docked freely
        const open = Object.keys(v.by ?? {});
        l.set = nearest(open);
        l.yt.open = open.includes("youtube");
        l.git = size(v.git?.w, GIT_MIN, 10_000);
        if (v.chat === 46) l.chat = undefined; // nobody has dragged it
      }
      this.layout = l;
    }
    const early = this.early ?? [];
    this.early = undefined;
    for (const e of early) this.open(e.kind, e.by);
    this.draw();
    this.changed(false);
  }

  // ---- sizes ----

  /** The AIs' half is not made narrower than this by the chat's border. */
  private get least() {
    if (this.layout.set === "own") return Math.min(this.pageW * 0.6, leastWide(this.tree!, (k) => (k === "git" ? GIT_MIN : BIG_LEAST), GAP));
    const { git, big } = this.now;
    return !git && !big.length ? 120 : (git ? GIT_MIN + GAP : 0) + (big.length ? BIG_LEAST : 0);
  }
  /** The least and the most of the chat, in pixels. */
  private get chatEnds(): [number, number] {
    const lo = Math.min(CHAT_LEAST, this.pageW * 0.5);
    return [lo, Math.max(lo, this.pageW - GAP - this.least)];
  }
  /** The most of the git column in a half that wide. */
  private gitMost(half: number) { return Math.max(GIT_MIN, half - GAP - (this.now.big.length ? BIG_LEAST : 0)); }
  private gitIn(half: number) { return clamp(this.layout.git ?? Math.min(GIT_W, half * 0.42), GIT_MIN, this.gitMost(half)); }
  private ytFloat(half: number) { return clamp(this.layout.yt.w ?? Math.min(YT_W, half * 0.4), YT_LEAST, half - 2 * OFF); }

  /** The AIs' half and the place a console that is out gets beside the chat. */
  private sizes() {
    const [lo, hi] = this.chatEnds;
    const chat = clamp(this.layout.chat ? (this.pageW * this.layout.chat) / 100 : Math.max(CHAT_W, this.pageW * CHAT_SHARE), lo, hi);
    const ai = Math.floor(this.pageW - chat - GAP);
    if (!this.consoleOut) return { ai, push: 0 };
    const push = (this.layout.consoleW ?? CONSOLE_W) + GAP, room = this.pageW - push - GAP, tight = Math.min(chat, CHAT_MIN);
    const { git, big } = this.now;
    // what the half really needs: the frames all of it, git its column, an empty one the video
    const need = big.length ? ai : git ? this.gitIn(ai) + GAP : this.layout.yt.open ? this.ytFloat(ai) + 2 * OFF : this.least;
    let less = clamp(room - chat, Math.min(need, ai), ai);
    if (room - less < tight) less = Math.max(room - tight, Math.min(ai, this.least));
    return room - less >= CHAT_LEAST ? { ai: less, push } : { ai, push: 0 };
  }

  /** YouTube over the corner away from the chat. */
  private float(at: Map<FrameKind, Rect>, borders: Border[], W: number, H: number) {
    const yt = this.layout.yt, left = this.layout.swap, v = yt.open ? this.ytFloat(W) : Math.min(BAR_W, W - 2 * OFF), y = yt.open ? Math.min(ytHeight(v), H - 2 * OFF) : BAR;
    const r = { x: left ? OFF : W - OFF - v, y: H - OFF - y, w: v, h: y };
    at.set("youtube", r);
    if (yt.open) borders.push({ cls: `yt-grip ${left ? "at-r" : "at-l"}`, at: { x: left ? r.x + v - 13 : r.x - 5, y: r.y - 5, w: 18, h: 18 }, reset: () => { delete yt.w; },
      to: (mx, my) => { yt.w = Math.round(clamp(Math.max((left ? mx : W - mx) - OFF, ((H - my - OFF - 72) * 16) / 9 + 14), YT_LEAST, W - 2 * OFF)); } });
  }

  /** Every frame's place in a half that big, and the borders. */
  private place(W: number, H: number) {
    const at = new Map<FrameKind, Rect>(), borders: Border[] = [], l = this.layout, yt = l.yt;
    if (l.set === "own") {
      const tree = this.docked || !framesOf(this.tree!).includes("youtube") ? this.tree : without(this.tree!, "youtube"), p = tree && layPlaces(tree, { x: 0, y: 0, w: W, h: H }, GAP);
      if (!this.docked) this.float(at, borders, W, H);
      for (const [k, r] of p?.at ?? []) at.set(k, r);
      for (const b of p?.borders ?? []) borders.push({ cls: b.row ? "row" : "col", at: b.at, to: (x, y) => { b.to(x, y); this.tree = tree!; l.own = writePlaces(tree!); }, reset: () => undefined });
      return { at, borders };
    }
    const { git, big } = this.now, left = l.swap; // git and YouTube at the edge away from the chat
    let x = 0, w = W;
    if (git) {
      const g = this.gitIn(W), gx = left ? 0 : W - g, most = Math.max(YT_H, H - GAP - GIT_H);
      const y = yt.open ? clamp(yt.h ?? ytHeight(g), YT_H, most) : BAR;
      at.set("git", { x: gx, y: 0, w: g, h: H - y - GAP });
      at.set("youtube", { x: gx, y: H - y, w: g, h: y });
      borders.push({ cls: "row", at: { x: left ? g : gx - GAP, y: 0, w: GAP, h: H }, reset: () => { delete l.git; },
        to: (mx) => { l.git = Math.round(clamp((left ? mx : W - mx) - GAP / 2, GIT_MIN, this.gitMost(W))); } });
      if (yt.open) borders.push({ cls: "col", at: { x: gx, y: H - y - GAP, w: g, h: GAP }, reset: () => { delete yt.h; },
        to: (_mx, my) => { yt.h = Math.round(clamp(H - my - GAP / 2, YT_H, most)); } });
      x = left ? g + GAP : 0;
      w = W - g - GAP;
    } else this.float(at, borders, W, H);
    if (big.length === 1) at.set(big[0], { x, y: 0, w, h: H });
    if (big.length === 2) {
      const row = w >= STACK, all = (row ? w : H) - GAP, end = Math.min(160, all / 2), set = l.set;
      const a = Math.round(clamp((l.split[set] ?? 0.5) * all, end, all - end));
      at.set(big[0], row ? { x, y: 0, w: a, h: H } : { x, y: 0, w, h: a });
      at.set(big[1], row ? { x: x + a + GAP, y: 0, w: all - a, h: H } : { x, y: a + GAP, w, h: all - a });
      borders.push({ cls: row ? "row" : "col", at: row ? { x: x + a, y: 0, w: GAP, h: H } : { x, y: a, w, h: GAP }, reset: () => { delete l.split[set]; },
        to: (mx, my) => { l.split[set] = clamp(((row ? mx - x : my) - GAP / 2) / all, 0.05, 0.95); } });
    }
    return { at, borders };
  }

  private draw() {
    this.pageW = this.root.clientWidth || this.pageW;
    this.pageH = this.root.clientHeight || this.pageH;
    const s = this.sizes(), { at, borders } = this.place(s.ai, this.pageH), yt = this.parts.youtube;
    this.root.classList.toggle("swap", this.layout.swap);
    this.root.style.setProperty("--ai-w", `${s.ai}px`);
    this.root.style.setProperty("--con-push", `${s.push}px`);
    const put = (el: HTMLElement, r: Rect) => Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    for (const k of FRAMES) {
      const r = at.get(k);
      this.parts[k].hidden = !r;
      if (r) put(this.parts[k], r);
      // the video over the corner: what is under it can be scrolled above it
      const v = at.get("youtube"), over = r && v && k !== "youtube" && v.x < r.x + r.w && r.x < v.x + v.w && v.y < r.y + r.h && r.y < v.y + v.h;
      this.parts[k].style.setProperty("--covered", `${over ? Math.ceil(r.y + r.h - v.y + OFF) : 0}px`);
    }
    yt.classList.toggle("folded", !this.layout.yt.open);
    yt.classList.toggle("float", this.layout.set === "own" ? !this.docked : !this.now.git);
    const fold = yt.querySelector<HTMLElement>(".yt-fold");
    if (fold) { fold.title = t(this.layout.yt.open ? "yt.fold" : "yt.unfold"); fold.setAttribute("aria-label", fold.title); }
    while (this.borders.length > borders.length) this.borders.pop()!.remove();
    while (this.borders.length < borders.length) { const el = h("div"); this.borders.push(el); this.ai.append(el); }
    borders.forEach((b, i) => {
      const el = this.borders[i];
      el.className = `fr-split ${b.cls}`;
      put(el, b.at);
      el.onmousedown = (e) => drag(e, (ev) => {
        const r = this.ai.getBoundingClientRect();
        b.to(ev.clientX - r.left, ev.clientY - r.top);
        this.draw();
      }, () => this.save());
      el.ondblclick = () => { b.reset(); this.draw(); this.save(); };
    });
    for (const k of FRAMES) {
      const on = this.has(k);
      if (on === this.shown.has(k)) continue;
      if (on) this.shown.add(k); else this.shown.delete(k);
      this.onShown?.(k, on);
    }
    this.onMoved?.();
  }

  private changed(save = true) {
    if (save) this.save();
    this.onChange?.(this.info);
  }
  private save() { if (!this.early) this.keep(this.layout); }
}
