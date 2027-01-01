// The row above the scheme: first the scheme itself, then its runs on view, a copy each, with the picture of what it is making. All of one colour; how a
// copy stands is told by a small sign and by its second line. What stays between two drawings stays the same element, so that a sign turns and blinks on evenly.
import type { FlowCopy } from "../../flowTypes.js";
import { h, named } from "../helpers.js";
import { t } from "../i18n.js";
import { modelShot, seenOf } from "../modelShots.js";
import { fileUrl } from "../pictureView.js";
import { thingsIn } from "../things.js";
import { picture } from "./flowMade.js";
import { type FlowPartsApi, took } from "./flowParts.js";
import { waitsFor } from "./flowSlots.js";

type Look = "wait" | "work" | "stuck" | "done" | "off" | "queued"; // (queued: all in it waits for a free AI)
const pic = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const SIGNS: Record<Look, string> = {
  wait: "!", work: pic('<circle cx="12" cy="12" r="9" opacity=".28"/><path d="M12 3a9 9 0 0 1 9 9"/>'), done: pic('<path d="M4 13l5 5L20 6"/>'),
  queued: pic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.500 2"/>'), stuck: pic('<path d="M12 4v10M12 19.500v.1"/>'), off: pic('<path d="M8.500 5v14M15.500 5v14"/>'),
};
const SCHEME = pic('<circle cx="6" cy="5.500" r="2.500"/><circle cx="18" cy="12" r="2.500"/><circle cx="6" cy="18.500" r="2.500"/><path d="M8.500 5.500h3a4 4 0 0 1 4 4M8.500 18.500h3a4 4 0 0 0 4-4"/>');
interface Tab { el: HTMLElement; time: HTMLElement; name: HTMLElement; note: HTMLElement; sign: HTMLElement; pic: HTMLElement; made?: string; shut?: HTMLElement; look?: Look; since?: number }

const waited = (since: number) => `${t("flow.copyWaits")} · ${took(Date.now() - since)}`;

export class CopyTabs {
  readonly root = h("div", "flow-copies");
  private readonly tabs = new Map<number, Tab>();
  private at?: number;

  /** pick: this run is to be looked at (0: the scheme); shut: one that is over goes off the view. */
  constructor(private readonly id: string, private readonly api: FlowPartsApi, private readonly pick: (no: number) => void, private readonly shut: (no: number) => void) {
    this.root.setAttribute("role", "tablist");
    this.root.hidden = true;
    // a wheel turns the row when there are more than fit
    this.root.addEventListener("wheel", (e) => { if (!e.deltaX && this.root.scrollWidth > this.root.clientWidth) { this.root.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  }

  /** stages: what may be written under a name, so that a tab is as wide from the beginning; at: the one that is looked at; asks: an AI of this copy waits for the user's word, for a permission. */
  set(copies: FlowCopy[], stages: string[], at: number, asks: (c: FlowCopy) => boolean) {
    this.root.hidden = !copies.length;
    for (const [no, x] of [...this.tabs]) if (no && !copies.some((c) => c.no === no)) { x.el.remove(); this.tabs.delete(no); }
    const base = this.tab(0);
    base.name.textContent = t("flow.base");
    base.note.textContent = t("flow.baseNote");
    const long = [...stages, t("flow.copyWaits")].reduce((a, b) => (b.length > a.length ? b : a), "");
    let before: HTMLElement = base.el;
    for (const c of copies) {
      const x = this.tab(c.no), look = this.lookOf(c, asks(c)), over = c.state === "done" || c.state === "stopped";
      if (before.nextElementSibling !== x.el) before.after(x.el);
      before = x.el;
      const note = look === "wait" ? t("flow.copyWaits") : look === "queued" ? waitsFor(c.place!) : c.state === "cut" ? t(c.wakes ? "flow.copyWakes" : "flow.copyCut") : c.state === "stopped" ? t("flow.copyStopped") : look === "done" ? t("flow.copyDone") : look === "stuck" ? t("flow.copyStands") : c.doing;
      x.name.textContent = c.title;
      this.worked(c.no, c.time);
      x.since = look === "wait" && c.waits.length ? Math.min(...c.waits.map((w) => w.since)) : undefined;
      x.note.textContent = x.since ? waited(x.since) : note;
      if (over) delete x.note.dataset.long; else x.note.dataset.long = long;
      x.el.title = [c.title, ...(c.waits.length ? c.waits.map((w) => w.what) : c.doing && c.state === "running" ? [c.doing] : [])].join("\n");
      if (x.look !== look) { x.look = look; x.sign.className = `flow-csign ${look}`; x.sign.innerHTML = look === "wait" ? SIGNS.wait : ""; }
      this.draw(x, c, look);
      for (const k of ["wait", "queued"] as const) x.el.classList.toggle(k, look === k);
      x.el.classList.toggle("over", over);
      named(x.shut!, t("flow.copyShut", { name: c.title }));
      x.shut!.hidden = !over;
    }
    for (const [no, x] of this.tabs) { x.el.classList.toggle("on", no === at); x.el.setAttribute("aria-selected", String(no === at)); }
    if (this.at !== at) { this.at = at; this.tabs.get(at)?.el.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  }
  /** Told anew from time to time: how long a run has been waiting for the user. */
  tell() { for (const x of this.tabs.values()) if (x.since && x.note.textContent !== waited(x.since)) x.note.textContent = waited(x.since); }
  /** How long there was work in it, the user's time to answer aside. */
  worked(no: number, ms: number | undefined) {
    const x = this.tabs.get(no), text = ms ? took(ms) : "";
    if (!x || x.time.textContent === text) return;
    x.time.textContent = text;
    x.time.title = text && t("flow.workedTip");
  }
  /** The picture of what it makes, the newest model or picture; none yet: how it stands. */
  private draw(x: Tab, c: FlowCopy, look: Look) {
    const things = thingsIn(c.made ?? []), thing = things.find((y) => y.model) ?? things.find((y) => y.main.kind === "image"), made = `${thing?.main.path ?? look}|${look === "work"}`;
    if (x.made === made) return;
    x.made = made;
    x.pic.className = `flow-cpic${thing?.model ? " model" : ""}`;
    if (!thing) x.pic.innerHTML = SIGNS[look === "wait" ? "work" : look];
    else this.show(x, thing.model ? picture(`cut|${thing.main.path}|${thing.skins.length}`, () => modelShot(this.id, this.api, seenOf(thing), true).then((s) => s?.src), () => undefined)
      : picture(thing.main.path, () => this.api.chatThumb(thing.main.path).catch(() => thing.main.path).then(fileUrl), () => undefined));
    x.el.querySelector(".flow-cring")?.remove();
    if (look === "work" && thing) { const ring = h("span", "flow-cring"); ring.innerHTML = SIGNS.work; x.el.append(ring); }
  }
  /** (the picture before it stays until the new one has come) */
  private show(x: Tab, img: HTMLImageElement) {
    if (!img.classList.contains("comes") || !x.pic.querySelector("img")) { x.pic.replaceChildren(img); return; }
    const made = x.made;
    img.addEventListener("load", () => { if (x.made === made) x.pic.replaceChildren(img); }, { once: true });
  }
  private lookOf(c: FlowCopy, asks: boolean): Look {
    if (c.state === "running") return c.waits.length || asks ? "wait" : c.stands ? "stuck" : c.place ? "queued" : "work";
    return c.state === "done" ? "done" : "off";
  }
  private tab(no: number): Tab {
    const has = this.tabs.get(no);
    if (has) return has;
    const el = h("div", `flow-copy${no ? "" : " base"}`), name = h("b", ""), note = h("small", ""), sign = h("span", "flow-csign"), pic = h("span", "flow-cpic"), word = h("span", "flow-cword"), top = h("span", "flow-ctop"), time = h("i", "flow-ctime"), x: Tab = { el, time, name, note, sign, pic };
    el.setAttribute("role", "tab");
    el.tabIndex = 0;
    top.append(name, time);
    word.append(top, note);
    if (!no) pic.innerHTML = SCHEME;
    el.append(pic, word);
    if (no) {
      x.shut = h("button", "flow-cshut", "×");
      x.shut.addEventListener("click", (e) => { e.stopPropagation(); this.shut(no); });
      el.append(sign, x.shut);
    }
    el.addEventListener("click", () => this.pick(no));
    el.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); this.pick(no); } });
    if (!no) this.root.prepend(el);
    this.tabs.set(no, x);
    return x;
  }
}
