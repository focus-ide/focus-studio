// Pictures that were given together, over the whole page of the tab: the one looked at stands in the middle, its neighbours at its sides, turned
// away and darker. The row is turned sideways by the mouse wheel, the hand (it runs on by itself) and the arrow keys; the rounds of a parcel stand over it, a click on
// the middle one shows it at its full size. Where each stands and how it moves: pictureSeries.ts.
import { runOut, Trail } from "./drum.js";
import { h, named } from "./helpers.js";
import { mmss } from "./clips.js";
import { t } from "./i18n.js";
import { markTools } from "./marking.js";
import { type Caption, captions, bare, type Pic, type PicRound, restOf, sameIn, soft, standsOf, Wheel } from "./pictureSeries.js";
import { menuOpen, pictureMenu } from "./pictureMenu.js";
import { fileUrl, viewPicture } from "./pictureView.js";

/** series: each file is a thing of its own, known by its name; round: the one that is opened (else the last); choose: the user is to choose
 *  among the pictures of a round - on: is it taken; toggle: takes it or lets it go, answers why that cannot be; given: they are of a workflow's parcel, a remark
 *  tells the round. */
export interface PicPack {
  title?: string; series?: boolean; given?: true; rounds: PicRound[]; round?: number;
  choose?: { round: number; on(n: number): boolean; toggle(n: number): string };
}
/** The pictures and clips among files, as one round. */
export const roundOf = (files: { path: string; name: string; kind: string }[], no = 1, text?: string, fresh?: number[]): PicRound => ({
  no, all: files.length, ...(text ? { text } : {}), ...(fresh ? { fresh } : {}),
  pics: files.flatMap((f, i) => (f.kind === "image" || f.kind === "video" ? [{ path: f.path, name: f.name, kind: f.kind, n: i + 1 }] : [])),
});
/** There is something to turn. */
export const turns = (p: PicPack) => p.rounds.reduce((n, r) => n + r.pics.length, 0) > 1;

const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13l5 5L20 6"/></svg>';
/** More of them are told by a number, not by dots. */
const MOST_DOTS = 12;
/** Of the page: the most a picture takes of its width; what is left over it and under it. */
const WIDE = .6, OVER = 78, UNDER = 148;
/** How fast a step by the keys, the wheel or a click settles; a hand is followed; the row makes room for a picture whose size has come (1/s). */
const SPRING = 13, FOLLOW = 45, ROOM = 14;
/** A picture is looked at so large at most; the wheel's turn that makes it e times larger. */
const LARGEST = 10, ZOOM = 650;
/** So many places from the middle the pictures themselves are read; the small ones stand in until then. */
const AHEAD = 2;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Card { p: Pic; el: HTMLElement; shade: HTMLElement; ratio: number; w: number; size: { w: number; h: number }; state: "" | "small" | "whole"; asked: { small?: true; whole?: true }; video?: HTMLVideoElement; ready: Promise<void>; come: () => void }
/** The pictures of one round in their row. */
interface Row { el: HTMLElement; round: PicRound; cards: Card[]; words: (Caption | undefined)[] }

/** Opens it at a picture; a single one of a message as it is, a clip and what a workflow gave always here. thumb: the address of a small copy. */
export function viewPictures(page: HTMLElement, pack: PicPack, path: string, thumb: (path: string) => Promise<string>) {
  if (turns(pack) || pack.given || pack.rounds.some((r) => r.pics.some((p) => p.path === path && p.kind === "video"))) new PictureDrum(page, { ...pack, rounds: pack.rounds.filter((r) => r.pics.length) }, path, thumb); else viewPicture(page, path);
}

class PictureDrum {
  private readonly el = h("div", "chat-view pics");
  private readonly rowBox = h("div", "pics-rows");
  private readonly name = h("b", "");
  private readonly more = h("span", "");
  private readonly words = h("div", "pics-words");
  private readonly dots = h("div", "pics-dots");
  private readonly rounds: HTMLButtonElement[];
  private readonly take?: HTMLButtonElement;
  private readonly why = h("div", "pics-why");
  private readonly all: (Caption | undefined)[][];
  private row: Row;
  /** Which round is looked at, or is about to be. */
  private round: number;
  /** Where the row stands, how fast it goes, where it goes to; counted in pictures. */
  private pos: number;
  private speed = 0;
  private to: number;
  private mid = -1;
  /** Let go in motion: from where, since when, for how long. */
  private coast?: { from: number; at: number; ms: number };
  private hand = false;
  /** The middle picture at its full size: how large, and how far it is moved; where that goes. */
  private zoom?: { k: number; x: number; y: number; to: { k: number; x: number; y: number }; card: Card; end?: true };
  private box = { w: 1, h: 1 };
  private frame = 0;
  private last = 0;
  private readonly before = document.activeElement as HTMLElement | null;
  private readonly sized = new ResizeObserver(() => this.measure());
  /** Remarks right on the picture. */
  private readonly tools: ReturnType<typeof markTools>;

  constructor(private readonly page: HTMLElement, private readonly pack: PicPack, path: string, private readonly thumb: (path: string) => Promise<string>) {
    this.all = captions(pack.rounds);
    const wanted = pack.rounds.findIndex((r) => r.no === pack.round && r.pics.some((p) => p.path === path)), last = pack.rounds.map((r) => r.pics.some((p) => p.path === path)).lastIndexOf(true);
    this.round = wanted >= 0 ? wanted : Math.max(0, last);
    this.pos = this.to = Math.max(0, pack.rounds[this.round].pics.findIndex((p) => p.path === path));

    const top = h("div", "pics-top"), rounds = h("div", "pics-rounds"), close = named(h("button", "pics-x", "×"), t("chat.closeImage")) as HTMLButtonElement;
    if (pack.title) top.append(h("b", "", pack.title));
    this.rounds = pack.rounds.length < 2 ? [] : pack.rounds.map((r, i) => {
      const b = named(h("button", "", String(r.no)), t("flow.round", { no: r.no })) as HTMLButtonElement;
      b.addEventListener("click", () => void this.turnTo(i));
      return b;
    });
    if (this.rounds.length) { rounds.append(h("span", "", t("pics.rounds")), ...this.rounds); top.append(rounds); }
    close.addEventListener("click", () => this.close());
    this.row = this.rowOf(this.round);
    this.mid = Math.round(this.pos);
    this.tools = markTools(page, { box: this.el, over: true, about: () => this.about(), rect: () => (this.large ? this.el : this.row.cards[this.mid].el).getBoundingClientRect(), still: () => this.row.cards[this.mid].video?.pause() });
    this.mid = -1;
    top.append(...this.tools.els, close);
    const foot = h("div", "pics-foot");
    this.words.append(this.name, this.more);
    foot.append(this.words, this.dots);
    this.el.append(this.rowBox, top, foot);
    if (pack.choose) {
      const b = this.take = h("button", "pics-take") as HTMLButtonElement, side = h("div", "pics-side");
      b.addEventListener("click", () => this.choose());
      side.append(this.why, b);
      foot.append(side);
    }
    this.el.tabIndex = -1;
    this.el.setAttribute("role", "dialog");
    this.el.setAttribute("aria-label", pack.title ?? t("pics.title"));
    this.rowBox.append(this.row.el);
    this.marks();
    document.addEventListener("keydown", this.key, true);
    this.moves();
    page.append(this.el);
    this.sized.observe(this.el);
    this.measure();
    this.el.focus({ preventScroll: true });
  }

  private close() {
    document.removeEventListener("keydown", this.key, true);
    cancelAnimationFrame(this.frame);
    this.sized.disconnect();
    this.tools.off();
    this.el.remove();
    if (this.before?.isConnected) this.before.focus({ preventScroll: true });
  }

  /** What the middle one is, in words. */
  private about() {
    const { pack, row } = this, { p, video: v } = row.cards[Math.max(0, this.mid)], one = pack.series ? bare(p.name) : row.round.all > 1 ? p.label ?? t("pics.no", { no: p.n }) : "";
    return { what: [[pack.title ?? t("pics.title"), one].filter(Boolean).join(" "), ...(pack.given || pack.rounds.length > 1 ? [t("flow.round", { no: row.round.no })] : []), ...(v ? [mmss(v.currentTime)] : [])].join(", "), paths: [p.path] };
  }

  // ---- the pictures ----

  private rowOf(i: number): Row {
    const round = this.pack.rounds[i], el = h("div", "pics-row"), cards = round.pics.map((p): Card => {
      const one = h("div", "pics-one"), shade = h("i", "pics-shade");
      const tag = this.pack.series ? bare(p.name) : String(p.n);
      one.append(shade, h("i", "pics-n", tag), ...(round.fresh?.includes(p.n) && round.fresh.length < round.all ? [h("i", "pics-new", t("flow.new"))] : []));
      if (this.pack.choose?.round === round.no) { const on = h("i", "pics-on"); on.innerHTML = CHECK; one.append(on); }
      let come = () => {};
      const ready = new Promise<void>((ok) => { come = ok; });
      return { p, el: one, shade, ratio: 0, w: 0, size: { w: 0, h: 0 }, state: "", asked: {}, ready, come };
    });
    el.append(...cards.map((c) => c.el));
    return { el, round, cards, words: this.all[i] };
  }

  /** Its size is known: it takes its place; it is not seen before that. */
  private sizeOf(c: Card, w: number, hh: number) {
    if (!w || !hh || c.ratio) return;
    c.ratio = w / hh;
    this.fit(c, { w, h: hh });
  }
  private natural = new WeakMap<Card, { w: number; h: number }>();
  /** In the middle: as large as there is room, a small one no more than twice its size. */
  private fit(c: Card, natural?: { w: number; h: number }) {
    if (natural) this.natural.set(c, natural);
    const n = this.natural.get(c), W = this.box.w * WIDE, H = Math.max(120, this.box.h - OVER - UNDER);
    if (!n) return;
    const k = Math.min(W / n.w, H / n.h, Math.max(2, 420 / Math.max(n.w, n.h)));
    c.size = { w: Math.round(n.w * k), h: Math.round(n.h * k) };
    c.el.style.width = `${c.size.w}px`;
    c.el.style.height = `${c.size.h}px`;
    c.el.style.margin = `${-c.size.h / 2}px 0 0 ${-c.size.w / 2}px`;
  }

  /** Reads what is near the middle: the small copies at once, the pictures themselves after them. */
  private load(row: Row, mid: number) {
    for (const [i, c] of row.cards.entries()) {
      const far = Math.abs(i - mid);
      if (far > AHEAD + 2) continue;
      if (c.p.kind === "video") { if (!c.video) this.clip(c); continue; }
      const put = (src: string, state: "small" | "whole") => {
        const img = new Image();
        img.alt = c.p.name;
        img.draggable = false;
        img.src = src;
        void img.decode().then(() => {
          if (state === "small" && c.state) return;
          const old = c.el.querySelector("img");
          c.el.insertBefore(img, c.shade); // over the small one, which goes when this one is drawn
          c.state = state;
          if (state === "whole") this.natural.set(c, { w: img.naturalWidth, h: img.naturalHeight });
          this.sizeOf(c, img.naturalWidth, img.naturalHeight);
          if (old) requestAnimationFrame(() => requestAnimationFrame(() => old.remove()));
          if (state === "whole") this.fit(c);
          c.come();
          this.run();
        }, () => { if (state === "small") c.asked.small = true; else if (!c.state) { c.el.insertBefore(h("span", "pics-none", c.p.name || c.p.path), c.shade); this.sizeOf(c, 720, 480); c.come(); this.run(); } });
      };
      if (!c.asked.small) { c.asked.small = true; void this.thumb(c.p.path).then((p) => { if (!c.state && p !== c.p.path) put(fileUrl(p), "small"); }, () => undefined); }
      if (far <= AHEAD && !c.asked.whole) { c.asked.whole = true; put(fileUrl(c.p.path), "whole"); }
    }
  }
  private clip(c: Card) {
    const v = c.video = document.createElement("video");
    Object.assign(v, { preload: "auto", src: fileUrl(c.p.path), playsInline: true });
    v.addEventListener("loadeddata", () => { this.sizeOf(c, v.videoWidth, v.videoHeight); c.state = "whole"; c.come(); this.run(); });
    v.addEventListener("error", () => { this.sizeOf(c, 16, 9); c.come(); this.run(); });
    c.el.insertBefore(v, c.shade);
  }

  // ---- drawing ----

  private measure() {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.box = { w: r.width, h: r.height };
    this.rowBox.style.setProperty("--far", `${Math.round(r.width * .95)}px`);
    for (const c of this.row.cards) { this.fit(c); c.w = c.size.w; }
    this.draw();
    this.run();
  }

  /** How wide each counts in the row: one that has not come yet as wide as those that have. */
  private widths(): number[] {
    const known = this.row.cards.find((c) => c.ratio)?.size.w ?? this.box.w * WIDE * .8;
    return this.row.cards.map((c) => c.w || known);
  }
  /** How far the hand goes for one picture. */
  private pace() { const w = this.widths(), i = Math.max(0, Math.min(w.length - 1, Math.round(this.pos))); return Math.max(140, w[i] * .72); }

  private draw() {
    const z = this.zoom, stands = standsOf(this.pos, this.widths()), mid = Math.max(0, Math.min(stands.length - 1, Math.round(this.pos)));
    this.row.cards.forEach((c, i) => {
      const s = stands[i], out = !s.seen || !c.ratio, st = c.el.style, big = z?.card === c ? z : undefined;
      c.el.classList.toggle("gone", out);
      if (out) return;
      st.transform = `translate(${(s.x + (big?.x ?? 0)).toFixed(2)}px, ${(big?.y ?? 0).toFixed(2)}px) rotateY(${s.turn.toFixed(3)}deg) scale(${(s.size * (big?.k ?? 1)).toFixed(5)})`;
      st.zIndex = String(big ? 200 : 100 - Math.round(s.far * 10));
      st.opacity = String(s.seen);
      c.shade.style.opacity = s.shade.toFixed(3);
    });
    if (mid !== this.mid) this.here(mid);
  }

  /** Another one is in the middle. */
  private here(mid: number) {
    this.mid = mid;
    this.load(this.row, mid);
    const { round, cards, words } = this.row, p = cards[mid].p, c = words[mid], file = bare(p.name), series = this.pack.series;
    const name = p.label ?? [...(series ? [] : [t("pics.no", { no: p.n })]), ...(c?.name ? [c.name] : series ? [file] : [])].join(" ");
    const own = !c && !series && !/^[\d\s._-]*$/.test(file) && file !== p.label ? p.name : "";
    const more = c?.more || own;
    if (this.name.textContent !== name || this.more.textContent !== more) {
      this.name.textContent = name;
      this.more.textContent = this.more.title = more;
      if (!still()) this.words.animate([{ opacity: .3 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
    }
    if (cards.length > MOST_DOTS) this.dots.textContent = t("pics.of", { no: mid + 1, all: cards.length });
    else Array.from(this.dots.children).forEach((d, i) => { d.classList.toggle("on", i === mid); d.setAttribute("aria-current", String(i === mid)); });
    cards.forEach((x, i) => {
      x.el.classList.toggle("mid", i === mid);
      if (x.video && i !== mid) { x.video.pause(); x.video.controls = false; }
    });
    const v = cards[mid].video;
    if (v) v.controls = true;
    if (this.take) this.take.hidden = this.pack.choose!.round !== round.no;
    this.say("");
    this.taken();
    this.tools.now();
  }
  /** The dots and the rounds, for the row that is looked at. */
  private marks() {
    const n = this.row.cards.length;
    this.dots.replaceChildren(...(n < 2 || n > MOST_DOTS ? [] : this.row.cards.map((c, i) => { const b = named(h("button", ""), t("pics.no", { no: c.p.n })); b.addEventListener("click", () => this.go(i)); return b; })));
    this.rounds.forEach((b, i) => { b.classList.toggle("on", i === this.round); b.setAttribute("aria-pressed", String(i === this.round)); });
  }

  private choose() {
    const c = this.pack.choose;
    if (!c || c.round !== this.row.round.no) return;
    this.say(c.toggle(this.row.cards[this.mid].p.n));
    this.taken();
  }
  private taken() {
    const c = this.pack.choose;
    if (!c || !this.take) return;
    if (c.round === this.row.round.no) for (const x of this.row.cards) x.el.classList.toggle("taken", c.on(x.p.n));
    const on = c.on(this.row.cards[this.mid].p.n);
    this.take.innerHTML = on ? CHECK : "";
    this.take.append(t(on ? "pics.chosen" : "pics.choose"));
    this.take.classList.toggle("on", on);
    this.take.setAttribute("aria-pressed", String(on));
  }
  private say(text: string) { this.why.textContent = text; }

  /** Another round: the same picture of it comes into view over the one that is there. */
  private async turnTo(i: number) {
    if (i < 0 || i >= this.pack.rounds.length || i === this.round) return;
    this.leave();
    this.round = i;
    this.rounds.forEach((b, k) => b.classList.toggle("on", k === i));
    const next = this.rowOf(i), at = sameIn(this.row.round.pics, Math.max(0, this.mid), next.round.pics, this.pack.series);
    this.load(next, at);
    await Promise.race([next.cards[at].ready, new Promise((ok) => setTimeout(ok, 700))]);
    if (this.round !== i || !this.el.isConnected) return; // another one was asked for meanwhile
    const old = this.row;
    this.row = next;
    this.pos = this.to = at;
    this.speed = 0;
    this.coast = undefined;
    for (const c of next.cards) { this.fit(c); c.w = c.size.w; }
    for (const c of old.cards) c.video?.pause();
    this.rowBox.prepend(next.el);
    this.marks();
    this.mid = -1;
    this.draw();
    this.run();
    if (still()) { old.el.remove(); return; }
    void old.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: "ease-out", fill: "forwards" }).finished.catch(() => undefined).then(() => old.el.remove());
  }

  // ---- motion ----

  private get end() { return this.row.cards.length - 1; }
  /** On to one of them, from wherever the row is, with the speed it has. */
  private go(i: number) {
    this.leave();
    this.coast = undefined;
    this.to = Math.max(0, Math.min(this.end, i));
    if (still()) { this.pos = this.to; this.speed = 0; }
    this.run();
  }
  private by(n: number) { this.go(Math.round(this.to) + n); }

  private run() {
    if (this.frame) return;
    this.last = performance.now();
    const step = (now: number) => {
      this.frame = 0;
      if (!this.el.isConnected) { this.close(); return; }
      const dt = Math.max(0, Math.min(.034, (now - this.last) / 1000)), was = this.pos;
      this.last = now;
      let on = false;
      if (this.coast) {
        const c = this.coast, rest = Math.max(0, 1 - Math.max(0, now - c.at) / c.ms);
        this.pos = this.to - (this.to - c.from) * rest ** 3;
        if (dt) this.speed = (this.pos - was) / dt;
        if (rest) on = true; else { this.coast = undefined; this.speed = 0; }
      } else if (this.hand) {
        this.pos += (this.to - this.pos) * (1 - Math.exp(-FOLLOW * dt));
        on = true;
      } else if (Math.abs(this.to - this.pos) > .0004 || Math.abs(this.speed) > .004) { // a spring that does not swing past its place
        const x = this.pos - this.to, e = Math.exp(-SPRING * dt), v = this.speed + SPRING * x;
        this.pos = this.to + (x + v * dt) * e;
        this.speed = (this.speed - SPRING * v * dt) * e;
        on = true;
      } else { this.pos = this.to; this.speed = 0; }
      for (const c of this.row.cards) if (c.size.w && c.w !== c.size.w) {
        c.w = !c.w || Math.abs(c.size.w - c.w) < .5 ? c.size.w : c.w + (c.size.w - c.w) * (1 - Math.exp(-ROOM * dt));
        on = true;
      }
      const z = this.zoom;
      if (z) {
        const part = 1 - Math.exp(-16 * dt), near = Math.abs(z.to.k - z.k) < .002 * z.to.k && Math.hypot(z.to.x - z.x, z.to.y - z.y) < .3;
        if (near || still()) Object.assign(z, z.to); else { z.k += (z.to.k - z.k) * part; z.x += (z.to.x - z.x) * part; z.y += (z.to.y - z.y) * part; on = true; }
        if ((near || still()) && z.end) this.zoom = undefined;
      }
      this.draw();
      if (on) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  // ---- at its full size ----

  /** The point of the page the middle of the row stands at. */
  private centre() { return { x: this.box.w / 2, y: OVER + (this.box.h - OVER - UNDER) / 2 }; }
  /** No edge of a large picture comes further into the page than its middle allows. */
  private hold(z: { k: number; x: number; y: number }, c: Card) {
    const m = this.centre(), room = (size: number, page: number, mid: number, v: number) => { const free = Math.max(0, (size * z.k - page) / 2), off = page / 2 - mid; return Math.max(off - free, Math.min(off + free, v)); };
    return { k: z.k, x: room(c.size.w, this.box.w, m.x, z.x), y: room(c.size.h, this.box.h, m.y, z.y) };
  }
  /** Larger or smaller around a point of the page. */
  private around(k: number, px: number, py: number) {
    const c = this.zoom?.card ?? this.row.cards[this.mid], from = this.zoom?.to ?? { k: 1, x: 0, y: 0 }, m = this.centre(), r = this.el.getBoundingClientRect();
    const x = px - r.left - m.x, y = py - r.top - m.y, part = k / from.k;
    const to = this.hold({ k, x: x - (x - from.x) * part, y: y - (y - from.y) * part }, c);
    if (this.zoom && !this.zoom.end) this.zoom.to = to; else this.zoom = { k: this.zoom?.k ?? 1, x: this.zoom?.x ?? 0, y: this.zoom?.y ?? 0, to, card: c };
    this.el.classList.add("large");
    this.run();
  }
  private enlarge(px: number, py: number) {
    const c = this.row.cards[this.mid], n = this.natural.get(c);
    if (!n || c.p.kind === "video" || this.coast || this.hand) return;
    const whole = Math.min(this.box.w / c.size.w, this.box.h / c.size.h);
    this.around(Math.max(whole, Math.min(whole * 2.5, n.w / c.size.w / devicePixelRatio)), px, py);
  }
  private leave() {
    if (!this.zoom || this.zoom.end) return;
    Object.assign(this.zoom, { to: { k: 1, x: 0, y: 0 }, end: true });
    this.el.classList.remove("large");
    this.run();
  }
  private get large() { return !!this.zoom && !this.zoom.end; }

  // ---- the hand, the wheel, the keys ----

  private moves() {
    const wheel = new Wheel();
    pictureMenu(this.el, (e) => { const el = (e.target as HTMLElement).closest(".pics-one"), p = this.row.cards.find((c) => c.el === el)?.p; return p?.kind === "image" ? p.path : ""; });
    let down: { x: number; y: number; pos: number; card: number; moved: boolean; trail: Trail; pan?: { x: number; y: number } } | undefined;
    this.el.addEventListener("pointerdown", (e) => {
      const at = e.target as HTMLElement;
      if (e.button || at.closest("button") || at.closest(".pics-words")) return;
      const el = at.closest(".pics-one"), card = this.row.cards.findIndex((c) => c.el === el), v = this.row.cards[card]?.video;
      if (v && card === this.mid && e.clientY > v.getBoundingClientRect().bottom - 56) return; // its own buttons
      e.preventDefault();
      this.el.focus({ preventScroll: true });
      this.el.setPointerCapture(e.pointerId);
      const running = !!this.coast || Math.abs(this.speed) > .2;
      if (!this.large && running) { this.coast = undefined; this.to = this.pos; this.speed = 0; }
      down = { x: e.clientX, y: e.clientY, pos: this.pos, card, moved: running && !this.large, trail: new Trail(e.clientX, e.timeStamp), ...(this.large ? { pan: { x: this.zoom!.to.x, y: this.zoom!.to.y } } : {}) };
      if (down.moved) this.hand = true;
    });
    this.el.addEventListener("pointermove", (e) => {
      if (!down) return;
      if (!e.buttons) { up(e); return; }
      if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) return;
      if (!down.moved) { down.moved = true; this.el.classList.add("held"); }
      down.trail.add(e.clientX, e.timeStamp);
      if (down.pan) {
        if (!this.zoom) return;
        Object.assign(this.zoom.to, this.hold({ k: this.zoom.to.k, x: down.pan.x + e.clientX - down.x, y: down.pan.y + e.clientY - down.y }, this.zoom.card));
      } else { this.hand = true; this.to = soft(down.pos - (e.clientX - down.x) / this.pace(), this.end); }
      this.run();
    });
    const up = (e: PointerEvent) => {
      const d = down;
      if (!d) return;
      down = undefined;
      this.el.classList.remove("held");
      if (d.pan) { if (!d.moved) this.leave(); return; }
      if (!d.moved) {
        if (e.type === "pointercancel") return;
        if (d.card < 0) this.close(); else if (d.card !== this.mid) this.go(d.card); else if (this.row.cards[d.card].video) { const v = this.row.cards[d.card].video!; if (v.paused) void v.play(); else v.pause(); } else this.enlarge(e.clientX, e.clientY);
        return;
      }
      d.trail.add(e.clientX, e.timeStamp);
      this.hand = false;
      const v = -d.trail.speed() / this.pace(), out = this.pos < 0 || this.pos > this.end;
      this.to = restOf(this.pos, out ? 0 : v, this.end);
      if (!out && v && (this.to - this.pos) / v > 0 && !still()) this.coast = { from: this.pos, at: performance.now(), ms: runOut(this.to - this.pos, v) }; else this.speed = 0;
      if (still()) this.pos = this.to;
      this.run();
    };
    this.el.addEventListener("pointerup", up);
    this.el.addEventListener("pointercancel", up);
    this.el.addEventListener("wheel", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (down) return;
      const line = e.deltaMode ? 33 : 1, d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * line;
      if (this.large || e.ctrlKey) {
        if (this.row.cards[this.mid].p.kind === "video") return;
        const k = (this.large ? this.zoom!.to.k : 1) * Math.exp(-e.deltaY * line / (e.ctrlKey ? ZOOM / 4 : ZOOM));
        if (k <= 1.02) this.leave(); else this.around(Math.min(LARGEST, k), e.clientX, e.clientY);
        return;
      }
      const n = wheel.add(d, e.timeStamp);
      if (n) this.by(n);
    }, { passive: false });
  }

  private readonly key = (e: KeyboardEvent) => {
    if (!this.el.isConnected) { this.close(); return; } // its tab is closed
    if (menuOpen() || getComputedStyle(this.el).visibility === "hidden" || this.page.querySelector(".mark-window") || e.ctrlKey || e.altKey || e.metaKey) return;
    const at = document.activeElement, mine = !at || at === document.body || this.el.contains(at);
    if (e.key === "Escape") { if (this.large) this.leave(); else this.close(); }
    else if (!mine) return;
    else if (e.key === "ArrowRight") this.by(1);
    else if (e.key === "ArrowLeft") this.by(-1);
    else if (e.key === "ArrowUp") void this.turnTo(this.round - 1);
    else if (e.key === "ArrowDown") void this.turnTo(this.round + 1);
    else if (e.key === "Home") this.go(0);
    else if (e.key === "End") this.go(this.end);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
}
