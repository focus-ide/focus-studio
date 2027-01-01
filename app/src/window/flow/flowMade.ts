// What a step made last, as its card shows it at the right: a model cut out along its edge, one or a few, one over another; pictures as a fan, many of
// them as small tiles; a text by its first lines. One rule for all: how large, from which side and in what order comes from the things themselves.
import type { FlowFile } from "../../flowTypes.js";
import { h } from "../helpers.js";
import { t } from "../i18n.js";
import { modelShot, seenOf } from "../modelShots.js";
import { fileUrl } from "../pictureView.js";
import { extOf, type Thing, thingsIn } from "../things.js";
import { type FlowPartsApi, sign } from "./flowParts.js";

/** It takes no more than this share of the card: what is wider is drawn smaller. */
const SHARE = 0.45, WORDS = 176;
/** Smaller than that nothing is seen of it: then there is none. */
const TOO_SMALL = 0.36;
/** So many models, pictures of a fan, texts at most; so many tiles in a row, two rows of them. */
const MODELS = 4, FAN = 5, TEXTS = 3, TILES = 4;
/** A single model stands so much higher than its card, two of them nearly as high, more a little lower. */
const TALL = [0, 1.2, 1, 0.88];

interface Pic { src: string; a: number }
/** The picture of a thing; seen: how broad it is, by its height. Pictures that were seen once, by the file: put anew with their card, they are there at once. */
const known = new Map<string, Pic>();
/** The same thing as it was the round before, by its name in its run: seen until the new one has come. */
const kin = new Map<string, Pic>();
/** So many of them are kept: the one that was not seen for the longest goes first. */
const KEPT = 400;
function keep(all: Map<string, Pic>, key: string, x: Pic) { all.delete(key); all.set(key, x); if (all.size > KEPT) all.delete(all.keys().next().value!); }
const kinOf = (key: string) => key.replace(/([\\/])call-\d+(?=[\\/])/, "$1");
export function picture(key: string, get: () => Promise<string | undefined>, seen: (a: number) => void): HTMLImageElement {
  const img = document.createElement("img"), has = known.get(key), none = () => { known.delete(key); img.replaceWith(Object.assign(h("i", "flow-nopic"), { innerHTML: sign(key.startsWith("cut|") ? "model" : "image") })); };
  Object.assign(img, { alt: "", draggable: false, decoding: "sync" });
  if (has) { keep(known, key, has); img.addEventListener("error", none, { once: true }); img.src = has.src; seen(has.a); return img; }
  const same = kinOf(key), last = kin.get(same), next = last ? new Image() : img;
  if (last) { img.src = last.src; seen(last.a); } else img.classList.add("comes");
  next.addEventListener("load", () => { const a = next.naturalWidth / Math.max(1, next.naturalHeight), x = { src: next.src, a }; keep(known, key, x); keep(kin, same, x); img.src = next.src; img.classList.remove("comes"); if (!last || Math.abs(a - last.a) > 0.02) seen(a); }, { once: true });
  next.addEventListener("error", none, { once: true });
  void get().then((src) => { if (src) next.src = src; else none(); });
  return img;
}

/** el: as large as it is; high: how high it stands over the card's lower edge. */
export class Made {
  readonly el = h("div", "flow-made");
  private readonly inner = h("div", "flow-madein");
  private w = 0;
  private place: () => void = () => undefined;
  private room = 0;
  /** A single model stands out over the upper edge. */
  private readonly tall: number = 0;

  /** H: the height of the card it is made for; open: a click on a thing; resized: its pictures have come and it is of another width now. */
  constructor(id: string, api: FlowPartsApi, files: FlowFile[], private readonly H: number, open: (x: Thing) => void, resized: () => void) {
    const things = thingsIn(files), models = things.filter((x) => x.model), pics = things.filter((x) => x.main.kind === "image"), texts = things.filter((x) => !x.model && x.main.kind !== "image");
    const click = (el: HTMLElement, x: Thing) => { el.title = x.name; el.addEventListener("click", (e) => { e.stopPropagation(); open(x); }); return el; };
    const more = (n: number) => h("b", "flow-more", `+${n}`);
    this.el.append(this.inner);
    if (models.length) {
      const list = models.slice(0, MODELS), n = list.length, high = H * TALL[Math.min(n, 3)], shapes = list.map(() => 0.86);
      if (n === 1) this.tall = high;
      const all = list.map((x, i) => {
        const el = click(h("span", "flow-cut"), x);
        el.append(picture(`cut|${x.main.path}|${x.skins.length}`, () => modelShot(id, api, seenOf(x), true).then((s) => s?.src), (a) => { shapes[i] = a; if (this.w) { this.place(); resized(); } }));
        return el;
      });
      this.place = () => {
        let x = 0;
        all.forEach((el, i) => { const k = Math.min(1, 1.5 / shapes[i]), w = high * k * shapes[i]; el.style.cssText = `left:${x}px;bottom:${n === 1 ? 8 : 10}px;height:${high * k}px;width:${w}px;z-index:${9 - i}`; this.w = x + w; x += w * 0.7; });
      };
      this.inner.append(...all, ...(models.length > MODELS ? [more(models.length - MODELS)] : []));
    } else if (pics.length > FAN) {
      const s = (H - 40) / 2, shown = pics.length > TILES * 2 ? TILES * 2 - 1 : pics.length, cols = Math.min(TILES, Math.ceil(pics.length / 2)), put = (el: HTMLElement, i: number) => { el.style.cssText = `left:${(i % cols) * (s + 7)}px;top:${16 + Math.floor(i / cols) * (s + 7)}px;width:${s}px;height:${s}px`; return el; };
      this.inner.append(...pics.slice(0, shown).map((x, i) => put(click(this.tile(api, x, "small"), x), i)), ...(shown < pics.length ? [put(click(h("b", "flow-tile small last", `+${pics.length - shown}`), pics[shown]), shown)] : []));
      this.w = cols * (s + 7) - 7;
    } else if (pics.length) {
      const n = pics.length, high = H * (n === 1 ? 0.82 : 0.72), w = high * 1.22, step = n > 1 ? w * 0.4 : 0;
      this.inner.append(...pics.map((x, i) => { const el = click(this.tile(api, x), x); el.style.cssText = `left:${step * i}px;top:${(H - high) / 2 + Math.abs(i - (n - 1) / 2) * 4}px;width:${w}px;height:${high}px;z-index:${i};--turn:${(i - (n - 1) / 2) * 3.2}deg`; return el; }));
      this.w = w + step * (n - 1);
    } else if (texts.length) {
      const list = texts.slice(0, TEXTS), n = list.length;
      this.inner.append(...list.map((x, i) => {
        const el = click(h("div", "flow-sheet"), x), lines = h("pre", ""), size = x.main.size ?? 0;
        el.append(h("u", "", x.main.name), lines);
        el.style.cssText = `left:${i * 26}px;top:${16 + i * 9}px;height:${H - 32 - (n - 1) * 9}px;z-index:${i}`;
        void api.flowLines(id, x.main.path).then((l) => { if (l.length) lines.textContent = l.join("\n"); else { lines.className = "bare"; lines.textContent = `${extOf(x.main.name).toUpperCase()} · ${size > 1e6 ? `${(size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1000))} KB`}`; } }).catch(() => undefined);
        return el;
      }), ...(texts.length > TEXTS ? [more(texts.length - TEXTS)] : []));
      this.w = 210 + (n - 1) * 26;
    }
    this.place();
    this.inner.style.height = `${H}px`;
    if (things.length) this.el.setAttribute("aria-label", t("flow.files", { n: things.length }));
  }
  /** As it was fitted into its card. */
  get width() { return this.w * this.room; }
  get empty() { return !this.w; }
  private tile(api: FlowPartsApi, x: Thing, cls = "") {
    const el = h("span", `flow-tile ${cls}`.trim());
    el.append(picture(x.main.path, () => api.chatThumb(x.main.path).catch(() => x.main.path).then(fileUrl), () => undefined));
    return el;
  }
  /** Into a card as wide as this, whose words begin there: they keep room for themselves. */
  fit(card: number, from: number) {
    const room = Math.min(1, (card * SHARE) / this.w, (card - from - WORDS) / this.w);
    this.room = room < TOO_SMALL ? 0 : room;
    this.el.hidden = !this.room;
    this.inner.style.width = `${this.w}px`;
    this.inner.style.transform = this.room < 1 ? `scale(${this.room})` : "";
    this.el.style.width = `${Math.round(this.w * this.room)}px`;
    this.el.style.height = `${Math.round(this.H * this.room)}px`;
  }
  /** So far it stands out over a card of this height. */
  rise(card: number) { return this.tall ? Math.max(0, this.room * (this.tall - this.H / 2 + 8) - card / 2) : 0; }
}
