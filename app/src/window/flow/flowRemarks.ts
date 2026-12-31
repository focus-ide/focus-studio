// Open remarks on the work, a row each: what is wrong, the number with the way it came to be, who found it, and "Let it be" with a reason if there is one. The same rows stand in the
// user's square and in the case. A row stays the same element while it is there: what is being written in it is not lost when something else changes. It belongs to one run, and a decision goes with
// what stood before the user as they opened its form: when that is something else by now, they see what changed and say it once more. A row whose form is open stays under their hands, even when there is nothing to decide
// any more: it says so, and goes when they close it.
import type { FlowCasePoint, FlowLet, FlowLetAnswer } from "../../flowTypes.js";
import { h, named, words } from "../helpers.js";
import { lang, t } from "../i18n.js";
import type { Drafts } from "./flowDrafts.js";

export interface RemarkDeeds {
  let(a: FlowLet): Promise<FlowLetAnswer>;
  /** Where a reason lies that was written and not said yet. */
  drafts: Drafts;
  /** A reason was begun, or taken back. */
  begun(): void;
  /** Who found it or spoke of it, as the frame draws them. */
  by(who: string): Node[];
  /** The rows became higher or lower. */
  onSize(): void;
}
/** Under what a reason not said yet is kept: of which run, for which remark. */
export const reasonOf = (run: number, point: number) => `${run}|remark|${point}`;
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
const told = (x: Stand) => [x.value === undefined ? "" : [count(x.value), x.unit].filter(Boolean).join(" "), t(`flow.fate_${x.state}`), t("flow.version", { no: x.version })].filter(Boolean).join(", ");

/** So long after a change was told nothing is decided: a click may have been meant for what stood there before. */
const JUST = 700;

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
  /** What the user was told of a change: how it was, how it is, and when they were told. */
  private news?: { was: Stand; now: Stand; at: number };
  private readonly yes = h("button", "flow-let main", t("flow.letBeIt")) as HTMLButtonElement;
  /** There is nothing to decide any more, and the form is still open. */
  private over = false;

  /** again: the row has its place anew. */
  constructor(private readonly run: number, private readonly id: number, private readonly deeds: RemarkDeeds, private readonly again: () => void) {
    const no = named(h("button", "flow-x", "×"), t("flow.close")) as HTMLButtonElement;
    no.type = "button";
    this.why.addEventListener("input", () => { deeds.drafts.set(this.key, { text: this.why.value }); deeds.begun(); });
    this.ask.hidden = this.note.hidden = true;
    this.ask.append(this.why, this.yes, no);
    this.ask.addEventListener("submit", (e) => { e.preventDefault(); void this.do(true); });
    this.why.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.open(false); } });
    no.addEventListener("click", () => this.open(false));
    this.go.addEventListener("click", () => { if (this.p.state === "allowed") void this.do(false); else this.open(true); });
    this.el.append(h("i", "flow-remdot"), this.what, this.go, this.body, this.ask, this.note);
  }
  /** Its form is open: it is not taken from under the hands. gone: the remark is not there any more; else it was let be, by the decision that is just being said maybe. */
  inHand(gone: boolean): boolean { return !this.ask.hidden && (gone || !this.busy); }
  private open(on: boolean) {
    if (this.over) { this.forget(); this.shut(); this.again(); this.deeds.onSize(); return; }
    this.before = on ? standOf(this.p) : undefined;
    this.ask.hidden = !on;
    this.go.hidden = on;
    this.say("");
    this.deeds.onSize();
    if (on) { this.why.value = this.deeds.drafts.get(this.key)?.text ?? ""; this.why.focus({ preventScroll: true }); }
  }
  /** The reason was said, or there is nothing to say it of. */
  private forget() { this.deeds.drafts.set(this.key); this.deeds.begun(); }
  private get key() { return reasonOf(this.run, this.id); }
  private say(text: string) { this.news = undefined; this.note.textContent = text; this.note.hidden = !text; }
  /** It stands otherwise than the user had it before them: what changed, and nothing is decided yet. */
  private changed(was: Stand, now: Stand) {
    const same = was.state === now.state || (now.state !== "allowed" && now.state !== "fixed" && now.state !== "nofault");
    if (this.before) this.before = now;
    this.say(t(same ? "flow.remMoved" : "flow.remSettled", { was: told(was), now: told(now) }));
    this.news = { was, now, at: Date.now() };
  }
  /** Closed by the checker, or let be at another place (now: how it stands), while its form is open: what was written can still be read and copied. */
  settle(now?: FlowCasePoint) {
    if (this.over) return;
    if (now) this.changed(this.before ?? standOf(this.p), standOf(now)); else if (!["fixed", "nofault"].includes(this.news?.now.state ?? "")) this.say(t("flow.remGone"));
    this.over = this.yes.hidden = this.why.readOnly = true;
    this.el.classList.add("over");
    this.look = "";
    this.deeds.onSize();
  }
  private async do(allow: boolean) {
    if (this.busy || this.over || Date.now() - (this.news?.at ?? 0) < JUST) return;
    const was = this.before ?? standOf(this.p), now = standOf(this.p), why = allow ? this.why.value.trim() : "";
    if (!alike(was, now)) { this.changed(was, now); this.deeds.onSize(); return; }
    if (allow && this.p.hard && !why) { this.say(t("flow.letNeeds")); this.deeds.onSize(); this.why.focus({ preventScroll: true }); return; }
    this.busy = this.why.readOnly = true;
    this.el.classList.add("busy");
    const got = await this.deeds.let({ run: this.run, point: this.p.id, state: was.state, version: was.version, value: was.value, count: was.count, allow, why }).catch((e): FlowLetAnswer => ({ why: words(e) }));
    this.busy = false;
    this.why.readOnly = this.over;
    this.el.classList.remove("busy");
    if (got.now) this.changed(was, got.now); else if (got.why) this.say(got.why); else { this.forget(); this.shut(); this.again(); }
    this.deeds.onSize();
  }
  /** The form is not there any more: it was said, here or at the other place where this remark stands. */
  private shut() { this.before = undefined; this.over = this.yes.hidden = this.why.readOnly = false; this.ask.hidden = true; this.go.hidden = false; this.say(""); }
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
    if (this.over) { this.over = this.yes.hidden = this.why.readOnly = false; this.say(""); } // (it is open again)
    this.look = look;
    this.p = p;
    this.el.className = `flow-rem ${p.state}${p.claim && p.state !== "allowed" ? " claim" : ""}${this.busy ? " busy" : ""}`;
    const way = numberWay(p), by = h("div", "flow-remby"), tells = p.state === "disputed" ? t("flow.remDisputed", { why: p.why ?? "" }) : p.claim ? (p.claim === "-" ? t("flow.remClaim") : t("flow.remClaimWhy", { why: p.claim })) : "";
    by.append(...this.deeds.by(p.by), ...(p.old ? [h("span", "", t("flow.remOld", { no: p.version }))] : []));
    this.what.textContent = [p.thing ?? p.item, p.what].filter(Boolean).join(": ");
    this.body.replaceChildren(...(way ? [way] : []), ...(p.where ? [h("div", "flow-remwhere", p.where)] : []), by, ...(p.let ? this.letBy(p.let) : p.word ? [this.judged(p.word, p.by)] : []), ...(tells ? [h("div", "flow-remtells stands", tells)] : []));
    this.why.placeholder = t(p.hard ? "flow.letWhyHard" : "flow.letWhy");
    this.go.textContent = t(p.state === "allowed" ? "flow.letBack" : "flow.letBeIt");
    this.go.classList.toggle("back", p.state === "allowed");
    if (still) this.ask.hidden = this.go.hidden = true; else if (was && (was === "allowed") !== (p.state === "allowed")) this.shut(); else if (this.ask.hidden) this.go.hidden = false;
    // what they were told of a change is told anew when it changes again
    const now = standOf(p), n = this.news;
    if (n && !this.busy && !alike(n.now, now)) { if (alike(n.was, now)) { this.say(""); if (this.before) this.before = now; } else this.changed(n.was, now); this.deeds.onSize(); }
  }
}

/** Those of one run that are open; under them, folded, what the user let be. folds: only how many they are is seen until it is asked for. */
export class RemarkList {
  readonly root = h("div", "flow-rems");
  private readonly head: HTMLElement;
  private readonly open = h("div", "flow-remrows");
  private readonly let_ = h("div", "flow-remrows");
  private readonly more = h("button", "flow-remmore");
  private readonly rows = new Map<number, Row>();
  private shown = false;
  private last: [FlowCasePoint[], boolean, string] = [[], false, ""];

  constructor(private readonly run: number, private readonly deeds: RemarkDeeds, private readonly folds = false) {
    this.root.hidden = true;
    this.head = h(folds ? "button" : "div", `flow-remhead${folds ? " folds" : ""}`);
    if (folds) {
      this.root.classList.add("shut");
      this.head.setAttribute("aria-expanded", "false");
      this.head.addEventListener("click", () => { this.head.setAttribute("aria-expanded", String(!this.root.classList.toggle("shut"))); deeds.onSize(); });
    }
    this.more.addEventListener("click", () => { this.shown = !this.shown; this.let_.hidden = !this.shown; this.more.setAttribute("aria-expanded", String(this.shown)); deeds.onSize(); });
    this.let_.hidden = true;
    this.root.append(this.head, this.open, this.more, this.let_);
  }
  /** still: the run is over, nothing is decided any more; empty: what is said when there are none, else the list is not there then. */
  set(all: FlowCasePoint[], still: boolean, empty = "") {
    this.last = [all, still, empty];
    const kept = new Map<number, { row: Row; at: number }>(), was = Array.from(this.open.children);
    for (const [id, row] of [...this.rows]) {
      const p = all.find((x) => x.id === id), at = was.indexOf(row.el);
      if (!still && at >= 0 && (!p || p.state === "allowed") && row.inHand(!p)) { row.settle(p); kept.set(id, { row, at }); }
      else if (!p) { row.el.remove(); this.rows.delete(id); }
    }
    const open = all.filter((p) => p.state !== "allowed"), allowed = all.filter((p) => p.state === "allowed" && !kept.has(p.id));
    const rowOf = (p: FlowCasePoint) => { let r = this.rows.get(p.id); if (!r) this.rows.set(p.id, r = new Row(this.run, p.id, this.deeds, () => this.set(...this.last))); r.set(p, still); return r; };
    const up = open.map(rowOf);
    for (const { row, at } of [...kept.values()].sort((a, b) => a.at - b.at)) up.splice(at, 0, row);
    for (const [list, box] of [[up, this.open], [allowed.map(rowOf), this.let_]] as const) for (const [i, r] of list.entries()) if (box.children[i] !== r.el) box.insertBefore(r.el, box.children[i] ?? null);
    this.head.textContent = open.length ? t("flow.remOpen", { n: open.length }) : empty;
    this.head.classList.toggle("none", !open.length);
    this.head.hidden = !this.head.textContent;
    this.more.hidden = !allowed.length;
    this.more.textContent = t("flow.remLet", { n: allowed.length });
    if (!allowed.length) { this.shown = false; this.let_.hidden = true; }
    this.root.hidden = !up.length && !allowed.length && !empty;
  }
}
