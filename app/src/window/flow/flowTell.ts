// The strip under the tabs of the runs, for the run that is looked at: "The case", and "Tell them all" - a field that opens under it, with who hears it now, to this run or to all that
// go on beside each other. What is written there belongs to its run and waits for the user when they look at another one, or when the tab is opened again (flowDrafts.ts).
import type { MemberInfo } from "../../tabTypes.js";
import type { FlowScheme, FlowTold } from "../../flowTypes.js";
import { h, named, words } from "../helpers.js";
import { t } from "../i18n.js";
import { aiMark } from "../subs.js";
import type { FlowApi } from "./flowApi.js";
import type { Drafts } from "./flowDrafts.js";
import { FlowField } from "./flowField.js";
import { sign } from "./flowParts.js";

/** What was said is told in the strip for so long. */
const TOLD_MS = 5000;
const keyOf = (no: number) => `${no}|tell`;
type Who = Pick<MemberInfo, "id" | "name" | "kind" | "tint" | "sub">;
/** Who hears it: a mark and a name each, or that nobody is at work. */
export function hearLine(all: Who[], none: string): HTMLElement {
  const el = h("div", `flow-hears${all.length ? "" : " none"}`);
  if (!all.length) { el.append(h("span", "", none)); return el; }
  el.append(h("span", "", t(all.length > 1 ? "flow.hearMany" : "flow.hearOne")), ...all.map((m) => { const x = h("span", "flow-hearer"); x.append(aiMark(m), h("b", "", m.name)); return x; }));
  return el;
}
/** What the steps do that see only what they are handed: the word to all does not reach them. */
export const shutIn = (s?: FlowScheme): string[] => (s?.squares ?? []).flatMap((q) => [...(q.sees ? [q.what] : []), ...shutIn(q.each?.scheme)]);
/** shut: these steps never hear it, deaf: some of them are at work now. runs: those that go on, heard: up to which word their AIs have them; all: the numbers of all that are on view. */
export interface TellLook { no: number; open: number; writes: boolean; here: Who[]; runs: { no: number; title: string; who: Who[]; heard: Record<string, number> }[]; all: number[]; shut: string[]; deaf: boolean }

/** What was written, and which runs have got it. */
interface Had { what: string; runs: number[] }
const whatOf = (text: string, files: { path: string }[]) => JSON.stringify([text.trim(), files.map((f) => f.path)]);
/** To which of these runs something goes: none of them gets the very same twice; as soon as anything of it is another, it goes to all of them. */
export const stillTo = (runs: number[], what: string, had?: Had) => (had?.what === what ? runs.filter((no) => !had.runs.includes(no)) : runs);

/** What is written to a run and not sent yet. had: some have got it, it did not reach the others. waits: who was at work as it was sent and has not heard it yet. */
interface Desk { no: number; field: FlowField; note: HTMLElement; toAll: boolean; busy: boolean; had?: Had; waits: Map<number, { word: number; who: Who[] }>; heard: Set<string> }

export class TellStrip {
  readonly root = h("div", "flow-strip-bar");
  readonly caseBtn = h("button", "flow-casebtn") as HTMLButtonElement;
  private readonly badge = h("span", "flow-casebadge");
  private readonly tellBtn = h("button", "flow-tellbtn") as HTMLButtonElement;
  private readonly hint = h("span", "flow-tellhint");
  private readonly faces = h("span", "flow-tellfaces");
  /** The field with what stands over it. */
  readonly card = h("div", "flow-tellcard");
  private readonly who = h("div", "");
  private readonly to = h("div", "flow-tellto");
  private readonly desks = new Map<number, Desk>();
  private look?: TellLook;
  private drawn = "";
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: FlowApi, private readonly drafts: Drafts, onCase: () => void) {
    this.caseBtn.innerHTML = sign("case");
    this.caseBtn.append(h("span", "", t("flow.case")), this.badge);
    this.caseBtn.addEventListener("click", onCase);
    this.tellBtn.innerHTML = sign("chat");
    this.tellBtn.append(this.hint, this.faces);
    this.tellBtn.addEventListener("click", () => this.open(this.card.hidden));
    this.card.hidden = this.root.hidden = true;
    this.card.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
    this.card.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); void this.here?.field.attached.add(Array.from(e.dataTransfer?.files ?? [])); });
    this.root.append(this.caseBtn, this.tellBtn);
  }
  dispose() { clearTimeout(this.timer); for (const d of this.desks.values()) d.field.dispose(); document.removeEventListener("pointerdown", this.outside, true); }

  private get here(): Desk | undefined { return this.look && this.desks.get(this.look.no); }
  /** What is written to the run that is looked at and not sent yet. */
  private get kept() { return this.look && this.drafts.get(keyOf(this.look.no)); }
  private desk(no: number): Desk {
    let d = this.desks.get(no);
    if (d) return d;
    const note = h("div", "flow-why"), say = (text: string) => { note.textContent = text; note.hidden = !text; }, field = new FlowField(this.api, this.page, 2, 180, say, () => void this.send(d!));
    d = { no, field, note, toAll: false, busy: false, waits: new Map(), heard: new Set() };
    note.hidden = true;
    field.restore(this.drafts.get(keyOf(no)) ?? {});
    field.onChange = () => {
      this.drafts.set(keyOf(no), field.draft);
      if (!d!.had || d!.had.what === whatOf(field.input.value, field.attached.files)) return;
      d!.had = undefined;
      say("");
      if (this.here === d) this.fill(d!);
    };
    field.input.placeholder = t("flow.tellHint");
    field.input.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.open(false); } });
    this.desks.set(no, d);
    return d;
  }
  set(look: TellLook | undefined) {
    this.root.hidden = !look;
    if (!look) { this.open(false); this.look = undefined; this.drawn = ""; return; }
    const now = JSON.stringify(look), other = this.look?.no !== look.no;
    if (now === this.drawn) return;
    this.drawn = now;
    if (other) this.open(false);
    this.look = look;
    for (const [no, d] of [...this.desks]) if (!look.all.includes(no)) { d.field.dispose(); this.desks.delete(no); }
    this.badge.textContent = look.open ? String(look.open) : "";
    named(this.caseBtn, look.open ? `${t("flow.case")}: ${t("flow.remOpen", { n: look.open })}` : t("flow.case"));
    // a run that is over hears nothing; what was written to it can still be copied
    this.tellBtn.hidden = !look.writes && !this.kept;
    if (this.tellBtn.hidden) this.open(false);
    this.faces.replaceChildren(...look.here.slice(0, 5).map(aiMark), ...(look.here.length > 5 ? [h("small", "", `+${look.here.length - 5}`)] : []));
    if (other) this.told("");
    this.hearing();
    if (!this.card.hidden) this.fill(this.desk(look.no));
  }
  private fill(d: Desk) {
    const { runs, here, no, writes } = this.look!, near = writes && (runs.length > 1 || (runs.length === 1 && runs[0].no !== no)), all = near && d.toAll, left = stillTo(all ? runs.map((r) => r.no) : [no], whatOf(d.field.input.value, d.field.attached.files), d.had), hears = d.had && left.length ? runs.filter((r) => left.includes(r.no)).flatMap((r) => r.who) : all ? runs.flatMap((r) => r.who) : here;
    this.to.hidden = !near;
    if (near) this.to.replaceChildren(...[false, true].map((x) => { const b = h("button", x === all ? "on" : "", t(x ? "flow.tellAll" : "flow.tellHere", { no: runs.length })); b.setAttribute("aria-pressed", String(x === all)); b.addEventListener("click", () => { d.toAll = x; d.note.hidden = true; this.fill(d); d.field.input.focus(); }); return b; }));
    const { shut, deaf } = this.look!, none = h("div", "flow-hears flow-deaf");
    none.innerHTML = sign("lock");
    none.append(h("span", "", t(shut.length > 1 ? "flow.hearNotMany" : "flow.hearNot", { steps: shut.map((x) => t("flow.quoted", { text: x })).join(", ") })));
    this.who.replaceChildren(hearLine(writes ? hears : [], t(!writes ? "flow.hearDone" : deaf ? "flow.hearShut" : "flow.hearNone")), ...(writes && shut.length ? [none] : []));
    if (this.card.children[2] !== d.field.parts[0]) this.card.replaceChildren(this.to, this.who, ...d.field.parts, d.note);
  }
  /** What stands in the strip: for a while what became of the words, else what is written and not sent yet, else the hint. */
  private told(text: string) {
    const d = this.kept;
    clearTimeout(this.timer);
    this.hint.textContent = text || (d ? t("flow.tellKept", { text: d.text?.trim().replace(/\s+/g, " ").slice(0, 120) || (d.files ?? []).map((f) => f.path.replace(/^.*[\\/]/, "")).join(", ") }) : t("flow.tell"));
    this.hint.title = this.hint.textContent;
    this.tellBtn.classList.toggle("told", !!text);
    if (text) this.timer = setTimeout(() => this.told(""), TOLD_MS);
  }
  /** Those who were at work as it was said have it now, one after another. */
  private hearing() {
    const d = this.here, was = d?.heard.size;
    if (!d) return;
    for (const [no, w] of d.waits) {
      const heard = this.look!.runs.find((r) => r.no === no)?.heard ?? {};
      for (const m of [...w.who]) if ((heard[m.id] ?? 0) >= w.word) { d.heard.add(m.name); w.who.splice(w.who.indexOf(m), 1); }
      if (!w.who.length) d.waits.delete(no);
    }
    if (d.heard.size !== was) this.told(t("flow.toldTo", { who: [...d.heard].join(", ") }));
  }
  private readonly outside = (e: PointerEvent) => { if (!(e.target as Element).closest?.(".flow-tellcard, .flow-tellbtn, .voice-pop, .chat-view, .mark-window") && !this.kept) this.open(false); };
  open(on: boolean) {
    if (this.card.hidden === !on || (on && !this.look)) return;
    this.card.hidden = !on;
    this.tellBtn.setAttribute("aria-expanded", String(on));
    if (on) { const d = this.desk(this.look!.no); this.fill(d); document.addEventListener("pointerdown", this.outside, true); d.field.fit(); d.field.input.focus({ preventScroll: true }); }
    else { document.removeEventListener("pointerdown", this.outside, true); this.here?.field.leave(); this.told(""); }
  }
  private async send(d: Desk) {
    const l = this.look;
    if (d.busy || !l) return;
    d.busy = true;
    // to whom it goes is settled now, whatever is looked at when its files are ready
    const runs = d.toAll && !this.to.hidden ? l.runs.map((r) => r.no) : [d.no], titles = new Map(l.runs.map((r) => [r.no, r.title])), say = (text: string) => { d.note.textContent = text; d.note.hidden = !text; };
    try {
      const has = await d.field.take();
      if (!has || (!has.text && !has.files.length)) return;
      d.field.input.readOnly = true; // (what is on its way stays as it is)
      const what = whatOf(has.text, has.files), to = stillTo(runs, what, d.had), at = new Map((this.look ?? l).runs.map((r) => [r.no, r.who])), got = to.length ? await this.api.flowTell(this.id, to, has.text, has.files).catch((e): FlowTold[] => to.map((no) => ({ no, why: words(e) }))) : [], bad = got.filter((x) => x.why);
      if (got.length) { d.heard.clear(); d.waits.clear(); } // (else all that go on have got it already)
      for (const x of got) if (x.word !== undefined) d.waits.set(x.no, { word: x.word, who: [...(at.get(x.no) ?? [])] });
      const later = got.length > 0 && ![...d.waits.values()].some((w) => w.who.length);
      if (bad.length) {
        d.had = { what, runs: [...(d.had?.what === what ? d.had.runs : []), ...got.filter((x) => !x.why).map((x) => x.no)] };
        say(to.length > 1 ? t("flow.toldNot", { runs: bad.map((x) => `${titles.get(x.no) ?? x.no}: ${x.why}`).join(" "), n: got.length - bad.length }) : bad[0].why!);
        if (this.here === d) this.fill(d);
        return;
      }
      d.had = undefined;
      d.field.clear(has.files.map((x) => x.path));
      if (this.here !== d) return;
      if (!this.kept) this.open(false);
      this.told(t(later ? "flow.toldLater" : "flow.toldKept"));
      this.hearing();
    } finally { d.busy = d.field.input.readOnly = false; }
  }
}
