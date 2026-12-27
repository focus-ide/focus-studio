// The end of the scheme: what the work came to. Before that a quiet line with what is to come; then the thing itself, large, a model turned by the
// mouse right here, the rest in a row under it, at the side how it got there and what the checkers said last. What belongs to it: flowOutcome.ts.
import type { FlowRun, FlowScheme } from "../../flowTypes.js";
import { markdown } from "../explain/markdown.js";
import { h } from "../helpers.js";
import { t } from "../i18n.js";
import { ModelBox } from "../modelBox.js";
import { seenOf } from "../modelShots.js";
import { viewPictures } from "../pictureDrum.js";
import { bare } from "../pictureSeries.js";
import { fileUrl } from "../pictureView.js";
import { aiMark } from "../subs.js";
import { handAt } from "./flowHomes.js";
import { fileTile, type FlowPack, type FlowPartsApi, openSkins, openThing, packOf, see, type Seen, sign, thingPicture } from "./flowParts.js";
import { expected, type Item, type Outcome, outcomeOf, runTitle, type Step } from "./flowOutcome.js";

/** A page with a model or a sound goes when nobody has seen it for so long. */
const GONE_MS = 1500;
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13l5 5L20 6"/></svg>';

const took = (ms: number) => { const m = Math.round(ms / 60_000); return m < 1 ? t("flow.lessMinute") : m < 60 ? t("time.min", { n: m }) : t("flow.hours", { h: Math.floor(m / 60), m: m % 60 }); };
const wayText = (x: Step) => [x.rounds > 1 ? t("flow.roundsN", { n: x.rounds }) : "", x.picked ? t("flow.pickedOf", { nos: x.picked.nos.map((n) => `№${n}`).join(", "), all: x.picked.of }) : "",
  x.returned ? `${t("flow.sentBack", { n: x.returned })}${x.said ? `: «${x.said.length > 90 ? `${x.said.slice(0, 90).trimEnd()}…` : x.said}»` : ""}` : "", x.over ? t("flow.afterAll") : ""].filter(Boolean).join(", ") || t("flow.once");

export class ResultBox {
  readonly el = h("section", "flow-result");
  private readonly stage = h("div", "flow-big");
  private readonly tools = h("div", "flow-rtools");
  private strip: HTMLElement[] = [];
  private out?: Outcome;
  /** That the one which is looked at is of an earlier round. */
  private readonly old = h("div", "flow-over");
  private pack?: (x: Item) => FlowPack;
  private box?: ModelBox;
  private key = "";
  private at = 0;
  /** Only what is seen runs: one page at a time, taken away when it is out of the view. */
  private inView = false;
  private live = false;
  private gone = 0;
  private turn = 0;
  private readonly watch = new IntersectionObserver((l) => this.looked(l.at(-1)!.isIntersecting), { threshold: 0.1 });

  /** open: tells all that was given under a parcel's name. */
  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: FlowPartsApi, private readonly open: (parcel: string, at: HTMLElement) => void) {
    this.watch.observe(this.stage);
  }

  dispose() { this.watch.disconnect(); clearTimeout(this.gone); this.clear(); }

  /** Draws it anew when something of it changed: a page that is being looked at stays. */
  set(s: FlowScheme, r: FlowRun | undefined, title = r ? runTitle(r) : "") {
    const key = `${s.block}|${r?.no}|${title}|${r?.state}|${r?.state === "done" ? r.givens.at(-1)?.no : expected(s).join("|")}`;
    if (key === this.key) return;
    this.key = key;
    this.clear();
    this.at = 0;
    this.out = r?.state === "done" ? outcomeOf(s, r) : undefined;
    this.pack = (x) => packOf(s, x.given, r!.givens);
    this.el.classList.toggle("done", !!this.out);
    if (this.out) this.draw(s, r!, this.out, title); else this.quiet(s, r);
  }

  private quiet(s: FlowScheme, r: FlowRun | undefined) {
    const names = expected(s), more = names.length > 3 ? "…" : "";
    this.el.replaceChildren(h("b", "", t("flow.result")), h("span", "", r?.state === "stopped" ? t("flow.resultStopped") : r?.state === "cut" ? t("flow.resultCut") : names.length ? t("flow.resultWill", { what: names.slice(0, 3).join(", ") + more }) : t("flow.resultWait")));
  }

  private draw(s: FlowScheme, r: FlowRun, o: Outcome, about: string) {
    const head = h("header", ""), ok = h("i", "flow-ok"), title = h("span", "flow-rtitle", about), look = h("div", "flow-rlook"), side = h("div", "flow-rside");
    ok.innerHTML = CHECK;
    title.title = r.givens[0]?.text ?? "";
    head.append(ok, h("b", "", t("flow.result")), title, h("span", "flow-rtook", [took(o.ms), t("flow.aiCalls", { n: o.calls })].join(" · ")));
    const row = h("div", "flow-strip");
    this.strip = o.items.length > 1 ? o.items.map((x, i) => this.tile(x, i)) : [];
    row.append(...this.strip);
    if (o.items.length) look.append(this.old, this.stage, ...(this.strip.length ? [row] : []), this.tools); else look.append(h("div", "flow-none", t("flow.resultNone")));
    if (o.steps.length) side.append(h("h4", "", t("flow.way")), ...o.steps.map((x) => { const e = h("div", "flow-step"); e.append(h("b", "", x.name), h("small", "", wayText(x))); return e; }));
    if (o.words.length) side.append(h("h4", "", t("flow.lastWords")), ...o.words.slice(0, 4).map(({ q, given }) => {
      const b = h("button", "flow-last"), ai = handAt(s, q, q.who)?.ai, mark = aiMark({ kind: ai?.kind ?? "claude" });
      mark.title = q.who;
      b.append(mark, h("span", "", given.text.replace(/^\s*#+\s*/gm, "").replace(/\*\*|`/g, "").trim().slice(0, 400)));
      b.title = `${q.who}: ${q.what}`;
      b.addEventListener("click", (e) => { e.stopPropagation(); this.open(given.parcel, b); });
      return b;
    }));
    const body = h("div", "flow-rbody");
    body.append(look, ...(side.childElementCount ? [side] : []));
    this.el.replaceChildren(head, body);
    if (o.items.length) this.choose(0);
  }

  private tile(x: Item, i: number): HTMLElement {
    const b = h("button", "flow-small"), pic = h("span", `flow-spic ${x.thing?.model ? "model" : ""}`.trim()), f = x.file, img = x.thing && thingPicture(this.id, this.api, x.thing);
    if (img) pic.append(img);
    else if (f?.kind === "video") pic.append(Object.assign(document.createElement("video"), { src: fileUrl(f.path), preload: "metadata", muted: true }));
    else { pic.innerHTML = sign(f ? (f.kind === "model" ? "model" : "file") : "text"); if (f) pic.append(h("i", "", /\.([^.]{1,6})$/.exec(f.name)?.[1] ?? "")); }
    b.append(pic, h("small", "", x.stale ? `${x.label} · ${t("flow.earlier")}` : x.label));
    b.title = f ? f.name : x.parcel;
    b.addEventListener("click", () => this.choose(i));
    return b;
  }

  private choose(i: number) {
    const all = this.out!.items, x = all[i], file = x.file ?? all.find((y) => y.file)?.file;
    this.at = i;
    this.old.hidden = !x.stale;
    this.old.textContent = x.stale ? t("flow.stale", { parcel: x.parcel }) : "";
    this.strip.forEach((e, k) => e.classList.toggle("on", k === i));
    const button = (cls: string, text: string, go: () => void) => { const b = h("button", cls, text); b.addEventListener("click", (e) => { e.stopPropagation(); go(); }); return b; };
    const seen = (y: Item): Seen => seenOf(y.thing!, y.label), other = all.find((y) => y.file?.kind === "image" && y.given.of !== undefined && y !== x) ?? undefined, pair = x.given.of !== undefined && x.file ? all.find((y) => y !== x && y.file) : other;
    this.tools.replaceChildren(button("main", t("flow.large"), () => this.large(x)),
      ...(x.file && pair ? [button("", t("flow.beside", { what: pair.label }), () => see(this.id, this.page, this.api, [seen(x), seen(pair)]))] : []),
      ...(x.thing?.skins.length ? [button("", t("flow.skins"), () => openSkins(this.page, this.api, x.thing!))] : []),
      ...(file ? [button("", t("flow.folder"), () => this.api.flowReveal(this.id, file.path))] : []));
    this.clear();
    this.fill();
  }

  private clear() { this.turn++; this.live = false; this.box?.dispose(); this.box = undefined; this.stage.replaceChildren(); }
  private looked(on: boolean) {
    this.inView = on;
    clearTimeout(this.gone);
    if (on) this.fill(); else if (this.live) this.gone = window.setTimeout(() => { if (!this.inView) this.clear(); }, GONE_MS);
  }

  /** One of them over the page; of a picture the others that came out at its sides. */
  private large(x: Item) {
    const f = x.file;
    if (!f) this.open(x.parcel, this.stage); else if (f.kind === "image" || f.kind === "video") this.pictures(f.path); else openThing(this.id, this.page, this.api, x.thing!, this.pack?.(x));
  }
  private pictures(path: string) {
    const items = this.out!.items, pics = items.flatMap(({ file: f, label }, i) => (f?.kind === "image" || f?.kind === "video" ? [{ path: f.path, name: f.name, kind: f.kind, n: i + 1, label: bare(f.name) === label ? label : `${label} \u00b7 ${f.name}` }] : []));
    viewPictures(this.page, { title: t("flow.result"), rounds: [{ no: 1, all: items.length, pics }] }, path, (p) => this.api.chatThumb(p));
  }

  private fill() {
    const x = this.out?.items[this.at], f = x?.file, turn = this.turn;
    if (!x || !this.inView || this.stage.childElementCount) return;
    const name = h("span", "flow-sname", f && f.name.replace(/\.[^.]*$/, "") !== x.label ? `${x.label} · ${f.name}` : x.label);
    if (!f) {
      const text = h("div", "flow-stext");
      text.append(...markdown(x.given.text));
      this.stage.append(text);
    } else if (f.kind === "image") {
      const img = document.createElement("img");
      Object.assign(img, { src: fileUrl(f.path), alt: f.name, draggable: false });
      img.addEventListener("click", () => this.large(x));
      this.stage.append(img, name);
    } else if (f.kind === "video") {
      this.live = true;
      this.stage.append(Object.assign(document.createElement("video"), { src: fileUrl(f.path), controls: true, preload: "metadata" }));
    } else if (x.thing?.model) this.stage.append((this.box = new ModelBox(this.id, this.page, this.api, seenOf(x.thing), name.textContent!, x.label, () => this.large(x))).el);
    else {
      this.live = true;
      const wait = h("div", "flow-swait", t("flow.opening"));
      this.stage.append(wait);
      void this.api.resultLook(this.id, [seenOf(x.thing!)]).catch(() => "").then((url) => {
        if (turn !== this.turn) return;
        if (!url) { this.live = false; this.stage.replaceChildren(fileTile(this.id, this.page, this.api, f)); return; }
        const page = document.createElement("iframe");
        page.setAttribute("sandbox", "allow-scripts allow-same-origin");
        page.addEventListener("load", () => wait.remove());
        page.src = url;
        this.stage.append(page, name);
      });
    }
  }
}
