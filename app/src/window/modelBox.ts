// A 3D model that is turned right where it stands: a square of the Workflow frame, the result. First its picture, then, while it is seen, the live
// one over it. Of all of them only one is live: the last that came into view or that the mouse went over; the others stand as pictures.
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import { markPlace } from "./marking.js";
import { panFrom } from "./pan.js";
import { gaveShot, lookNow, lookPage, modelShot, type Seen, type ShotApi, shotWanted } from "./modelShots.js";

/** Out of view for so long, it is let go. */
const GONE_MS = 1500;
const wanting: ModelBox[] = [];
let held = 0;
function turn() {
  const now = held ? undefined : wanting.find((x) => x.held) ?? wanting.at(-1);
  for (const x of wanting) if (x !== now) x.rest();
  now?.live();
}
/** Something large is over the page (lookOver.ts): the ones under it rest. Answers with what lets them go on. */
export function restBoxes(): () => void {
  held++;
  turn();
  let on = true;
  return () => { if (on) { on = false; held--; turn(); } };
}

export class ModelBox {
  readonly el = h("div", "model-box");
  private readonly picture = document.createElement("img");
  private page?: ReturnType<typeof lookPage>;
  private no = 0;
  private gone = 0;
  /** What it stands in is dragged by the hand that is over it: it stays live meanwhile, whatever comes into view. */
  held = false;
  /** So many triangles it has. */
  onFacts?: (tris: number) => void;
  private readonly watch = new IntersectionObserver((l) => this.seen(l.at(-1)!.isIntersecting), { threshold: 0.1 });

  /** what: it in words, for a remark; open: it is asked for large. */
  constructor(private readonly id: string, page: HTMLElement, private readonly api: ShotApi, private readonly m: Seen, name: string, what: string, open: () => void) {
    this.off = markPlace(page, { box: this.el, about: () => ({ what, paths: [m.path] }), can: () => !!this.page });
    const large = h("button", "model-large", t("flow.large"));
    this.picture.draggable = false;
    this.picture.alt = name;
    this.picture.hidden = true;
    this.el.append(this.picture, ...(name ? [h("span", "model-name", name)] : []), large);
    this.el.dataset.model = m.path;
    this.el.addEventListener("click", (e) => { e.stopPropagation(); open(); });
    this.el.addEventListener("pointerenter", () => { if (wanting.includes(this) && wanting.at(-1) !== this) { this.want(false); this.want(true); } });
    this.open = open;
    void modelShot(id, api, m).then((x) => { if (x) { this.picture.src = x.src; this.picture.hidden = false; if (x.tris) this.onFacts?.(x.tris); } else if (!this.page) this.el.classList.add("none"); });
    this.watch.observe(this.el);
  }
  private readonly open: () => void;
  private readonly off: () => void;

  private want(on: boolean) {
    const i = wanting.indexOf(this);
    if (i >= 0) wanting.splice(i, 1);
    if (on) wanting.push(this);
    if (!on) this.rest();
    turn();
  }
  private seen(on: boolean) {
    clearTimeout(this.gone);
    if (on && !wanting.includes(this)) this.want(true);
    if (!on) this.gone = window.setTimeout(() => (this.held ? this.seen(false) : this.want(false)), GONE_MS);
  }
  live() {
    if (this.page || this.el.classList.contains("none")) return;
    const no = ++this.no;
    for (const k of [0, 1, 2, 3]) this.el.classList.toggle(`ground-${k}`, lookNow(this.el).ground === k);
    void this.api.resultLook(this.id, [this.m]).catch(() => "").then((url) => {
      if (no !== this.no || !url) return;
      const p = this.page = lookPage(url, { as: "box", set: lookNow(this.el), ...(shotWanted(this.m) ? { shot: true } : {}) }, (x) => {
        if (x.shot) void gaveShot(this.api, this.m, x);
        if (x.ready) { p.el.classList.add("ready"); if (x.tris) this.onFacts?.(x.tris); }
        if (x.open) this.open();
        if (x.pan !== undefined) this.hand(x.pan);
        if (x.failed) { this.rest(); this.el.classList.add("none"); }
      });
      p.el.title = this.picture.alt;
      this.picture.after(p.el);
    });
  }
  private hand(at: { x: number; y: number } | null) {
    const was = this.held;
    this.held = !!at;
    panFrom(this.el, at);
    if (was && !at) turn();
  }
  rest() { this.no++; if (this.held) { this.held = false; panFrom(this.el, null); } this.page?.close(); this.page = undefined; }
  dispose() { this.off(); this.watch.disconnect(); clearTimeout(this.gone); this.want(false); }
}
