// Open remarks on the work, a row each: what is wrong, the number with the way it came to be, who found it, and "Let it be" with a reason if there is one. The same rows stand in the
// user's square and in the case. A row stays the same element while it is there: what is being written in it is not lost when something else changes. It belongs to one run, and a decision goes with
// what stood before the user as they opened its form: when that is something else by now, they see what changed and say it once more.
import type { FlowCasePoint, FlowLet, FlowLetAnswer } from "../../flowTypes.js";
import { h, named, words } from "../helpers.js";
import { lang, t } from "../i18n.js";
import type { Drafts } from "./flowDrafts.js";

export interface RemarkDeeds {
  let(a: FlowLet): Promise<FlowLetAnswer>;
  /** Where a reason lies that was written and not said yet. */
  drafts: Drafts;
  /** Who found it or spoke of it, as the frame draws them. */
  by(who: string): Node[];
  /** The rows became higher or lower. */
  onSize(): void;
}
export const count = (n: number) => n.toLocaleString(lang());
/** "3,450 → you said 5,000 → now 5,428". */
export function numberWay(p: FlowCasePoint): HTMLElement | undefined {
  if (p.value === undefined || (p.limit === undefined && !p.said && p.what.includes(String(p.value)))) return undefined;
  const el = h("div", "flow-remno"), step = (x: HTMLElement) => { if (el.childElementCount) el.append(h("i", "", "→")); el.append(x); };
  if (p.limit !== undefined) { const x = h("span", "", count(p.limit)); x.title = t("flow.remLimit"); step(x); }
  if (p.said) { const x = h("span", "said", t("flow.remSaid", { no: count(p.said.value) })); x.title = `«${p.said.text}»`; step(x); }
  step(h("b", "", t(el.childElementCount && !p.old ? "flow.remNow" : "flow.remNo", { no: [count(p.value), p.unit].filter(Boolean).join(" ") })));
  return el;
}

/** How a remark stands. */
type Stand = NonNullable<FlowLetAnswer["now"]>;
const standOf = ({ state, version, value, count: n, unit }: FlowCasePoint): Stand => ({ state, version, value, count: n, unit });
const alike = (a: Stand, b: Stand) => a.state === b.state && a.version === b.version && a.value === b.value && (a.count ?? 1) === (b.count ?? 1);
const told = (x: Stand) => [x.value === undefined ? "" : [count(x.value), x.unit].filter(Boolean).join(" "), x.state === "open" ? "" : t(`flow.fate_${x.state}`), t("flow.version", { no: x.version })].filter(Boolean).join(", ");

class Row {
  readonly el = h("div", "flow-rem");
  private readonly what = h("div", "flow-remwhat");
  private readonly body = h("div", "flow-rembody");
  private readonly go = h("button", "flow-let") as HTMLButtonElement;
  private readonly ask = h("form", "flow-remask");
  private readonly why = h("input", "flow-remwhy") as HTMLInputElement;
  private readonly note = h("div", "flow-why");
  private p!: FlowCasePoint;
  private look = "";
  private busy = false;
  /** How it stood as the form was opened, or as the user was told of it last. */
  private before?: Stand;

  constructor(private readonly run: number, private readonly id: number, private readonly deeds: RemarkDeeds) {
    const yes = h("button", "flow-let main", t("flow.letBeIt")) as HTMLButtonElement, no = named(h("button", "flow-x", "×"), t("flow.close")) as HTMLButtonElement;
    no.type = "button";
    this.why.addEventListener("input", () => deeds.drafts.set(this.key, { text: this.why.value }));
    this.ask.hidden = this.note.hidden = true;
    this.ask.append(this.why, yes, no);
    this.ask.addEventListener("submit", (e) => { e.preventDefault(); void this.do(true); });
    this.why.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.open(false); } });
    no.addEventListener("click", () => this.open(false));
    this.go.addEventListener("click", () => { if (this.p.state === "allowed") void this.do(false); else this.open(true); });
    this.el.append(h("i", "flow-remdot"), this.what, this.go, this.body, this.ask, this.note);
  }
  private open(on: boolean) {
    this.before = on ? standOf(this.p) : undefined;
    this.ask.hidden = !on;
    this.go.hidden = on;
    this.say("");
    this.deeds.onSize();
    if (on) { this.why.value = this.deeds.drafts.get(this.key)?.text ?? ""; this.why.focus({ preventScroll: true }); }
  }
  private get key() { return `${this.run}|remark|${this.id}`; }
  private say(text: string) { this.note.textContent = text; this.note.hidden = !text; }
  /** It stands otherwise than the user had it before them: what changed, and nothing is decided yet. */
  private changed(was: Stand, now: Stand) {
    const same = was.state === now.state || (now.state !== "allowed" && now.state !== "fixed" && now.state !== "nofault");
    if (this.before) this.before = now;
    this.say(t(same ? "flow.remMoved" : "flow.remSettled", { was: told(was), now: told(now) }));
  }
  private async do(allow: boolean) {
    if (this.busy) return;
    const was = this.before ?? standOf(this.p), now = standOf(this.p), why = allow ? this.why.value.trim() : "";
    if (!alike(was, now)) { this.changed(was, now); this.deeds.onSize(); return; }
    if (allow && this.p.hard && !why) { this.say(t("flow.letNeeds")); this.deeds.onSize(); this.why.focus({ preventScroll: true }); return; }
    this.busy = this.why.readOnly = true;
    this.el.classList.add("busy");
    const got = await this.deeds.let({ run: this.run, point: this.p.id, state: was.state, version: was.version, value: was.value, count: was.count, allow, why }).catch((e): FlowLetAnswer => ({ why: words(e) }));
    this.busy = this.why.readOnly = false;
    this.el.classList.remove("busy");
    if (got.now) this.changed(was, got.now); else if (got.why) this.say(got.why); else { this.deeds.drafts.set(this.key); this.shut(); }
    this.deeds.onSize();
  }
  /** The form is not there any more: it was said, here or at the other place where this remark stands. */
  private shut() { this.before = undefined; this.ask.hidden = true; this.go.hidden = false; this.say(""); }
  /** The user's own words by which it is let be, and who took them so. */
  private letBy(l: NonNullable<FlowCasePoint["let"]>): HTMLElement[] {
    const el = h("div", "flow-remtells yours"), who = h("span", "flow-remwho"), by = l.by ? h("div", "flow-evnote", [t("flow.caseBy", { who: l.by }), l.note].filter(Boolean).join(": ")) : undefined;
    who.append(...this.deeds.by(""));
    if (l.text) el.append(who, l.by ? `«${l.text}»` : l.text);
    return [...(l.text ? [el] : []), ...(by ? [by] : [])];
  }
  /** What the judges said of it last; whose words they are is not said twice. */
  private judged(w: NonNullable<FlowCasePoint["word"]>, by: string): HTMLElement {
    const el = h("div", "flow-remtells");
    if (w.who !== by) { const who = h("span", "flow-remwho"); who.append(...this.deeds.by(w.who)); who.title = w.who; el.append(who); }
    el.append(w.why);
    if (w.version) el.append(h("small", "", t("flow.remWordOf", { no: w.version })));
    return el;
  }
  set(p: FlowCasePoint, still: boolean) {
    const look = JSON.stringify([p, still]);
    if (look === this.look) return;
    const was = this.p?.state;
    this.look = look;
    this.p = p;
    this.el.className = `flow-rem ${p.state}${p.claim && p.state !== "allowed" ? " claim" : ""}${this.busy ? " busy" : ""}`;
    const way = numberWay(p), by = h("div", "flow-remby"), tells = p.state === "disputed" ? t("flow.remDisputed", { why: p.why ?? "" }) : p.claim ? (p.claim === "-" ? t("flow.remClaim") : t("flow.remClaimWhy", { why: p.claim })) : "";
    by.append(...this.deeds.by(p.by), ...(p.old ? [h("span", "", t("flow.remOld", { no: p.version }))] : []));
    this.what.textContent = [p.thing ?? p.item, p.what].filter(Boolean).join(": ");
    this.body.replaceChildren(...(way ? [way] : []), ...(p.where ? [h("div", "flow-remwhere", p.where)] : []), by, ...(p.let ? this.letBy(p.let) : p.word ? [this.judged(p.word, p.by)] : []), ...(tells ? [h("div", "flow-remtells", tells)] : []));
    this.why.placeholder = t(p.hard ? "flow.letWhyHard" : "flow.letWhy");
    this.go.textContent = t(p.state === "allowed" ? "flow.letBack" : "flow.letBeIt");
    this.go.classList.toggle("back", p.state === "allowed");
    if (still) this.ask.hidden = this.go.hidden = true; else if (was && (was === "allowed") !== (p.state === "allowed")) this.shut(); else if (this.ask.hidden) this.go.hidden = false;
  }
}

/** Those of one run that are open; under them, folded, what the user let be. */
export class RemarkList {
  readonly root = h("div", "flow-rems");
  private readonly head = h("div", "flow-remhead");
  private readonly open = h("div", "flow-remrows");
  private readonly let_ = h("div", "flow-remrows");
  private readonly more = h("button", "flow-remmore");
  private readonly rows = new Map<number, Row>();
  private shown = false;

  constructor(private readonly run: number, private readonly deeds: RemarkDeeds) {
    this.root.hidden = true;
    this.more.addEventListener("click", () => { this.shown = !this.shown; this.let_.hidden = !this.shown; this.more.setAttribute("aria-expanded", String(this.shown)); deeds.onSize(); });
    this.let_.hidden = true;
    this.root.append(this.head, this.open, this.more, this.let_);
  }
  /** still: the run is over, nothing is decided any more; empty: what is said when there are none, else the list is not there then. */
  set(all: FlowCasePoint[], still: boolean, empty = "") {
    const open = all.filter((p) => p.state !== "allowed"), allowed = all.filter((p) => p.state === "allowed");
    for (const [id, r] of [...this.rows]) if (!all.some((p) => p.id === id)) { r.el.remove(); this.rows.delete(id); }
    for (const [list, box] of [[open, this.open], [allowed, this.let_]] as const) for (const [i, p] of list.entries()) {
      let r = this.rows.get(p.id);
      if (!r) this.rows.set(p.id, r = new Row(this.run, p.id, this.deeds));
      r.set(p, still);
      if (box.children[i] !== r.el) box.insertBefore(r.el, box.children[i] ?? null);
    }
    this.head.textContent = open.length ? t("flow.remOpen", { n: open.length }) : empty;
    this.head.classList.toggle("none", !open.length);
    this.head.hidden = !this.head.textContent;
    this.more.hidden = !allowed.length;
    this.more.textContent = t("flow.remLet", { n: allowed.length });
    if (!allowed.length) { this.shown = false; this.let_.hidden = true; }
    this.root.hidden = !open.length && !allowed.length && !empty;
  }
}
