// The case of a run, over the scheme: above what holds now - the work as it is, the remarks that are open, what the user said last -, under it all that happened, from the beginning down:
// words, versions, reviews, decisions, each with its author and the time. What stands in it main has worked out (main/flow/caseView.ts); the words and files are those of the run. An entry stays
// the same element while nothing in it changes, and its pictures are asked for when it comes into view: a run may be long.
import type { FlowCase, FlowCasePoint, FlowEvent, FlowGiven, FlowRun, FlowScheme } from "../../flowTypes.js";
import { h, named } from "../helpers.js";
import { t } from "../i18n.js";
import { clock } from "../members.js";
import { type Thing, thingsIn } from "../things.js";
import type { FlowApi } from "./flowApi.js";
import { decidedOn, focusMark, openThing, packOf, sign, thingPicture } from "./flowParts.js";
import { count, RemarkList, type RemarkDeeds } from "./flowRemarks.js";

/** Small pictures of an entry; so many letters of its words are seen until they are asked for. */
const MINI = 4, SEEN = 260;
/** So many of the remarks a check found again, or no more, are named. */
const NAMED = 3;
const CODE = "code";
/** So far below the view pictures are asked for already. */
const AHEAD = "400px";
type Said = NonNullable<FlowEvent["points"]>[number];
const checks = (e: FlowEvent) => e.kind === "review" && e.who[0] === CODE;
/** The entries of the history: programs that looked at the same thing one after another stand in one. */
export function entriesOf(events: FlowEvent[]): FlowEvent[][] {
  const out: FlowEvent[][] = [];
  for (const e of events) { const g = out.at(-1), at = g?.[0]; if (g && at && checks(e) && checks(at) && e.part?.call === at.part?.call && e.part?.key === at.part?.key) g.push(e); else out.push([e]); }
  return out;
}
/** Something of it is not to be seen before the run is over. */
const hides = (s: FlowScheme): boolean => s.parcels.some((p) => p.content.hidden) || s.squares.some((q) => !!q.each && hides(q.each.scheme));

export interface CaseLook { no: number; title: string; s: FlowScheme; r: FlowRun; c: FlowCase; still: boolean; /** The numbers of all runs on view. */ all: number[] }
export interface CaseDeeds extends Pick<RemarkDeeds, "let" | "drafts" | "begun"> {
  /** Names as the frame draws them: a mark and the name in its colour; cls: the colours of the first. */
  who(names: string[], square?: string): { nodes: Node[]; cls: string };
  /** The scheme comes to this square. */
  goTo(square: string): void;
  close(): void;
}

export class CaseBox {
  readonly root = h("aside", "flow-case");
  private readonly title = h("b", "");
  private readonly scroll = h("div", "flow-casein");
  private readonly now = h("div", "flow-casenow");
  private readonly work = h("div", "");
  /** Of each run its own: what is being written there stays with it. */
  private readonly lists = new Map<number, RemarkList>();
  private readonly remarks = h("div", "");
  private readonly said = h("div", "");
  private readonly past = h("div", "flow-past");
  private look?: CaseLook;
  private drawn = "";
  private readonly entries = new Map<string, { look: string; el: HTMLElement }>();
  /** The entries whose words, or all of whose files, are open. */
  private readonly whole = new Set<string>();
  /** Pictures that are not asked for yet, by the place they come to. */
  private readonly later = new WeakMap<Element, () => void>();
  private readonly near = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) { this.near.unobserve(x.target); this.later.get(x.target)?.(); } }, { root: this.scroll, rootMargin: AHEAD });

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: FlowApi, private readonly deeds: CaseDeeds) {
    const head = h("header", ""), x = named(h("button", "flow-x", "×"), t("flow.close"));
    x.addEventListener("click", () => deeds.close());
    head.append(this.title, x);
    this.now.append(h("h4", "", t("flow.caseNow")), this.work, this.remarks, this.said);
    this.scroll.append(this.now, h("h4", "", t("flow.casePast")), this.past);
    this.root.append(head, this.scroll);
    this.root.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); deeds.close(); } });
    this.root.hidden = true;
  }

  dispose() { this.near.disconnect(); }

  /** What holds now is seen first, every time it is opened. */
  toTop() { this.scroll.scrollTop = 0; }
  set(look: CaseLook) {
    const was = this.look, other = was?.no !== look.no;
    if (was && !other && was.c === look.c && was.still === look.still && was.title === look.title) return;
    this.look = look;
    if (other) { this.whole.clear(); this.entries.clear(); this.past.replaceChildren(); this.drawn = ""; this.scroll.scrollTop = 0; }
    this.title.textContent = t("flow.caseOf", { name: look.title });
    for (const no of [...this.lists.keys()]) if (!look.all.includes(no)) this.lists.delete(no);
    let list = this.lists.get(look.no);
    if (!list) this.lists.set(look.no, list = new RemarkList(look.no, { let: this.deeds.let, drafts: this.deeds.drafts, begun: this.deeds.begun, onSize: () => undefined, by: (who) => this.deeds.who([who], undefined).nodes }));
    list.set(look.c.points, look.still, t("flow.remNone"));
    if (this.remarks.firstElementChild !== list.root) this.remarks.replaceChildren(list.root);
    const now = JSON.stringify([look.c.words, look.c.work]);
    if (now !== this.drawn) { this.drawn = now; this.drawNow(); }
    if (look.c.events) this.drawPast(look.c.events);
  }
  private drawNow() {
    const { c } = this.look!;
    this.work.replaceChildren(...this.workNow());
    this.said.replaceChildren(...(c.words.length ? [h("div", "flow-remhead plain", t("flow.caseWords")), ...c.words.map((w) => { const el = h("div", "flow-quote"); el.append(h("span", "", `«${w.text}»`), h("time", "", clock(w.at))); return el; })] : []));
  }
  /** Only what is new or was changed is made anew: what is being read stays where it is. */
  private drawPast(events: FlowEvent[]) {
    const had = new Set<string>(), { s, r } = this.look!, shows = hides(s) && ["done", "stopped"].includes(r.state); // (what an entry had to leave out comes into it then)
    for (const [i, g] of entriesOf(events).entries()) {
      const key = g[0].key, look = JSON.stringify([g, shows]), was = this.entries.get(key), el = was?.look === look ? was.el : checks(g[0]) ? this.programs(g) : this.entry(g[0]);
      had.add(key);
      if (was && was.el !== el) was.el.replaceWith(el);
      this.entries.set(key, { look, el });
      if (this.past.children[i] !== el) this.past.insertBefore(el, this.past.children[i] ?? null);
    }
    for (const [key, x] of [...this.entries]) if (!had.has(key)) { x.el.remove(); this.entries.delete(key); }
  }
  /** Its picture, once the place for it comes near the view. */
  private picture(at: HTMLElement, x: Thing) {
    this.later.set(at, () => { const pic = thingPicture(this.id, this.api, x); if (pic) at.append(pic); });
    this.near.observe(at);
  }

  private runOf(e: Pick<FlowEvent, "part">): { s: FlowScheme; r: FlowRun } {
    const { s, r } = this.look!, c = e.part && r.calls.find((x) => x.id === e.part!.call), sub = c?.subs?.find((x) => x.key === e.part!.key);
    return sub?.run ? { s: s.squares.find((q) => q.id === c!.square)!.each!.scheme, r: sub.run } : { s, r };
  }
  private givenOf(e: FlowEvent): FlowGiven | undefined { return e.given === undefined ? undefined : this.runOf(e).r.givens.find((g) => g.no === e.given); }

  /** The work as it is: its picture, whose it is, what it was made without knowing. */
  private workNow(): HTMLElement[] {
    const { c, s, r } = this.look!, w = c.work, g = w && r.givens.find((x) => x.no === w.given), q = s.squares.find((x) => x.id === g?.from);
    if (!w || !g) return [];
    const el = h("div", "flow-nowwork"), all = thingsIn(g.files), x = all.find((y) => y.model) ?? all.find((y) => y.main.kind === "image") ?? all[0], pic = x && thingPicture(this.id, this.api, x), body = h("div", ""), by = h("div", "flow-evby");
    if (pic) { const b = named(h("button", `flow-nowpic${x.model ? " model" : ""}`), t("flow.see", { file: x.name })); b.append(pic); b.addEventListener("click", () => { const { givens } = this.look!.r; openThing(this.id, this.page, this.api, x, packOf(s, givens.find((y) => y.no === g.no) ?? g, givens)); }); el.append(b); }
    by.append(...(q?.each ? [h("span", "", q.what)] : this.deeds.who(q?.team ?? [q?.who ?? ""], g.from).nodes), h("time", "", clock(g.at)));
    body.append(h("div", "flow-nowname", `${g.parcel} · ${t("flow.version", { no: w.version })}`), by, ...(g.text ? [h("div", "flow-nowtext", g.text.trim())] : []));
    el.append(body);
    return [el, ...(w.stale ? [h("div", "flow-behind", t("flow.caseStale"))] : []), ...(w.behind ? [h("div", "flow-behind", t("flow.caseBehind"))] : [])];
  }

  private frameOf(e: FlowEvent, what: string): { el: HTMLElement; card: HTMLElement } {
    const { nodes, cls } = e.term ? { nodes: [h("span", "flow-evterm", t("flow.caseTerm"))], cls: "term" } : this.deeds.who(e.who, e.square), el = h("div", `flow-ev ${e.kind} ${cls}`), card = h("div", "flow-evcard"), head = h("div", "flow-evby");
    head.append(...nodes, ...(what ? [h("span", "flow-evwhat", what)] : []), h("time", "", clock(e.at)), ...this.way(e));
    card.append(head);
    el.append(h("i", "flow-evdot"), card);
    return { el, card };
  }
  /** To the square it was said or made at. */
  private way(e: FlowEvent): HTMLElement[] {
    const q = e.square && this.look!.s.squares.find((x) => x.id === e.square);
    if (!q) return [];
    const b = named(h("button", "flow-evgo"), t("flow.caseGo", { square: q.what }));
    b.innerHTML = sign("go");
    b.addEventListener("click", () => this.deeds.goTo(q.id));
    return [b];
  }
  private entry(e: FlowEvent): HTMLElement {
    const { s } = this.runOf(e), g = this.givenOf(e), at = s.squares.find((q) => q.id === g?.from), thing = e.part?.key ?? e.word?.item, button = g && s.arrows.find((a) => a.from === g.from && a.parcel === g.parcel && a.button)?.button;
    const what = e.kind === "task" ? t("flow.caseTask") : e.kind === "work" ? t(e.same ? "flow.caseSame" : "flow.version", { no: e.version! }) : e.kind === "let" ? t(e.points![0].state === "allowed" ? "flow.caseLet" : "flow.caseOpen")
      : !e.who.length ? button ?? (e.word?.square ? "" : t("flow.caseAll")) : g?.parcel ?? "";
    const { el, card } = this.frameOf(e, [thing, what].filter(Boolean).join(" · ")), w = e.word;
    if (e.kind === "let") card.append(...e.points!.map((p) => this.decided(p)));
    // of a decision taken by a button the words are its own, only the reason is the user's; what was passed on stands as they said it
    if (w && (e.kind !== "let" || w.by)) card.append(...(w.text ? [this.words(e.key, `«${w.text}»`)] : []), ...(w.by ? [h("div", "flow-evnote", [t("flow.caseBy", { who: w.by }), w.note].filter(Boolean).join(": "))] : []));
    else if (!w && g?.text.trim()) card.append(this.words(e.key, g.text.trim()));
    const files = [...(g?.files ?? []), ...(w?.files ?? (g?.along ?? []))];
    if (files.length && !e.same) card.append(this.things(thingsIn(files), g, e));
    const { r } = this.runOf(e), sign_ = g && s.parcels.find((p) => p.name === g.parcel), on = sign_ && e.kind !== "task" && decidedOn(s, sign_, g, r.givens, r.calls);
    if (on && (["done", "stopped"].includes(this.look!.r.state) || !s.parcels.find((p) => p.name === on.parcel)?.content.hidden)) card.append(h("div", "flow-evnote", t("flow.decidedOn", { what: [on.parcel, ...(on.round > 1 ? [t("flow.round", { no: on.round })] : [])].join(" · ") })), ...(on.files.length ? [this.things(thingsIn(on.files), on, { ...e, key: `${e.key} on` })] : []));
    if (e.points?.length && e.kind !== "let") card.append(this.points(e, at?.who === "" || !at));
    return el;
  }
  /** What the user decided of a remark, with its number and with what was measured then. */
  private decided(p: Said): HTMLElement {
    const el = h("div", "flow-evtext", `${p.id}. ${this.nameOf(p)}`), more = [p.why ?? "", p.held ? t("flow.fateHeld", { fate: t(`flow.fate_${p.held}`) }) : ""].filter(Boolean);
    el.append(...more.map((x) => h("small", "flow-evnote", x)));
    return el;
  }
  private nameOf(p: Said): string { return `${p.what}${p.value !== undefined && !p.what.includes(String(p.value)) ? ` (${count(p.value)}${p.unit ? ` ${p.unit}` : ""})` : ""}`; }
  private words(key: string, text: string, cls = "flow-evtext"): HTMLElement {
    const el = h("div", cls), open = this.whole.has(key) || text.length <= SEEN;
    el.textContent = open ? text : `${text.slice(0, SEEN - 30).trimEnd()}… `;
    if (!open) { const b = h("button", "flow-all-of", t("flow.whole")); b.addEventListener("click", () => { this.whole.add(key); el.textContent = text; }); el.append(b); }
    return el;
  }
  private things(all: Thing[], g: FlowGiven | undefined, e: FlowEvent): HTMLElement {
    const row = h("div", "flow-evfiles"), pics = all.filter((x) => x.model || x.main.kind === "image"), rest = all.filter((x) => !pics.includes(x)), key = `${e.key} files`;
    const look = (x: Thing) => { const { s, r } = this.runOf(e); openThing(this.id, this.page, this.api, x, g ? packOf(s, r.givens.find((y) => y.no === g.no) ?? g, r.givens) : undefined); }; // (the run as it is by now: the entry may have been drawn rounds ago)
    const draw = () => {
      const most = this.whole.has(key) ? Infinity : MINI, left = Math.max(0, pics.length - most) + Math.max(0, rest.length - most);
      row.replaceChildren(...pics.slice(0, most).map((x) => {
        const b = named(h("button", `flow-evpic${x.model ? " model" : ""}`), t("flow.see", { file: x.name }));
        this.picture(b, x);
        b.addEventListener("click", () => look(x));
        return b;
      }), ...rest.slice(0, most).map((x) => { const b = h("button", "flow-evfile", x.main.name); b.title = x.main.name; b.addEventListener("click", () => look(x)); return b; }));
      if (left) { const b = h("button", "flow-remmore", t("flow.caseMore", { n: left })); b.addEventListener("click", () => { this.whole.add(key); draw(); }); row.append(b); }
    };
    draw();
    return row;
  }
  /** What is said of remarks, one by one: found, mended, disputed, no fault. Its colour is what became of it: what its author claims, or a judge alone holds, changes nothing. */
  private points(e: FlowEvent, users = false): HTMLElement {
    const el = h("div", "flow-evpoints"), line = (cls: string, what: string, tells: string[]) => { const one = h("div", `flow-evpoint ${cls}`), text = h("span", "", what); text.append(...tells.filter(Boolean).map((x) => h("small", "", x))); one.append(h("i", ""), text); el.append(one); };
    for (const p of e.points ?? []) if (!p.again) {
      const fate = p.claim ? t("flow.fate_claim") : p.held ? t("flow.fateOpinion", { fate: t(`flow.fate_${p.state}`), held: t(`flow.fate_${p.held}`) }) : p.state === "open" ? "" : t(`flow.fate_${p.state}`);
      line(p.claim ? "claim" : p.held ?? p.state, this.nameOf(p), [[fate, p.why].filter(Boolean).join(": "), p.quote ? t("flow.caseQuote", { text: p.quote }) : ""]);
    }
    if (users) return el;
    const again = (e.points ?? []).filter((p) => p.again), moved = again.filter((p) => p.value !== undefined && p.was !== undefined && p.was !== p.value), mended = e.mended ?? [], no = (n: number, unit?: string) => [count(n), unit].filter(Boolean).join(" "), more = (n: number, most: number, key: "flow.caseMended" | "flow.caseMovedToo" | "flow.caseAgain") => (n > most ? t(key, { n: n - most }) : "");
    for (const p of moved.slice(0, NAMED)) line(p.held ?? "open", p.what, [t("flow.caseMoved", { was: no(p.was!, p.unit), now: no(p.value!, p.unit) })]);
    for (const what of mended.slice(0, NAMED)) line("fixed", what, [t("flow.fate_fixed")]);
    const rest = [more(moved.length, NAMED, "flow.caseMovedToo"), more(mended.length, NAMED, "flow.caseMended"), more(again.length - moved.length, 0, "flow.caseAgain")].filter(Boolean).join(", ");
    if (rest) el.append(h("div", "flow-evnote", rest));
    return el;
  }
  /** What a program that checks says in a word or two: how much of it is new and how much is left, whether it looked at all; yellow for as long as something is open, green when it looked and found nothing. */
  private verdict(e: FlowEvent): { cls: string; text: string } {
    const all = e.points ?? [], fresh = all.filter((p) => !p.again).length, again = all.filter((p) => p.again), let_ = again.filter((p) => p.held === "allowed" || p.held === "nofault").length, left = again.length - let_;
    const says = [fresh && left ? t("flow.caseFresh", { n: fresh }) : fresh ? t("flow.remN", { n: fresh }) : "", left ? t("flow.caseLeft", { n: left }) : "", let_ ? t("flow.caseLetBe", { n: let_ }) : "", e.verdict === "part" ? t("flow.casePart") : e.verdict === "none" ? t("flow.caseUnseen") : e.verdict === "clean" ? t("flow.caseClean") : ""];
    return { cls: fresh || left ? "bad" : e.verdict === "clean" ? "ok" : e.verdict || let_ ? "old" : "", text: says.filter(Boolean).join(", ") };
  }
  /** Programs that only write what they found: a line each; the thing they looked at is named once. */
  private programs(all: FlowEvent[]): HTMLElement {
    const n = all.filter((e) => this.verdict(e).cls).length, { el, card } = this.frameOf({ ...all[0], square: all.length > 1 ? undefined : all[0].square }, [all[0].part?.key, all.length > 1 && n ? t("flow.caseChecks", { n }) : ""].filter(Boolean).join(" · ")); // (to take pictures is no check)
    for (const e of all) {
      const { s } = this.runOf(e), g = this.givenOf(e)!, line = h("div", "flow-evcheck"), head = h("div", "flow-evcheckhead"), v = this.verdict(e), says = g.text.trim() || (typeof g.missed === "string" ? g.missed : "");
      head.append(h("i", v.cls), h("span", "", s.squares.find((q) => q.id === g.from)?.what ?? ""), h("small", "", v.text), ...(all.length > 1 ? this.way(e) : []));
      line.append(head);
      if (says && (e.verdict === "none" || e.verdict === "part")) line.append(this.words(`${e.key} says`, says, "flow-evnote says"));
      if (e.points?.length || e.mended?.length) line.append(this.points(e));
      const pics = thingsIn(g.files).filter((x) => x.main.kind === "image");
      if (pics.length && (v.cls === "bad" || all.length === 1 || !v.cls)) line.append(this.things(pics, g, e));
      card.append(line);
    }
    return el;
  }
}
/** The mark and the name of a program. */
export const programNodes = (): Node[] => [focusMark(), h("b", "", "Focus")];
export type { FlowCasePoint };
