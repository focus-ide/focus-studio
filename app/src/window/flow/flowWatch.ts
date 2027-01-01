// Those who look on beside the way of the work (the scheme's watchers): a small card at the right of the step whose work they look at - who they are, what they found in a few words, a raised hand when there is something.
// And the way back: the parts of the work that are behind, with all that was said of them, and the buttons that make everything from one of them on once more.
import type { FlowCall, FlowPassed, FlowReturn, FlowRun, FlowScheme, FlowShot, FlowSquare } from "../../flowTypes.js";
import { h, named, words } from "../helpers.js";
import { t } from "../i18n.js";
import type { FlowField } from "./flowField.js";
import { sign } from "./flowParts.js";
import type { Scene } from "./flowScene.js";
import { overtaken } from "./flowStages.js";

const NS = "http://www.w3.org/2000/svg";
/** So many remarks stand on a card, the others by their number; so many things they look at, before there is a run. */
const FEW = 3, TASKS = 2;
/** A card at the side of the drawing (flowExperts.ts, Sides). chain: a line from the one above it. */
export interface SideCard { el: HTMLElement; ways: { at: string; p: SVGPathElement }[]; chain?: SVGPathElement }

/** The square that makes a parcel. */
const makerOf = (s: FlowScheme, parcel: string) => s.squares.find((q) => q.each?.all === parcel || s.arrows.some((a) => a.from === q.id && a.parcel === parcel));
/** Who looks on, by the part of the drawing whose work they look at. */
function beside(s: FlowScheme, sc: Scene): Map<string, { makers: FlowSquare[]; all: FlowSquare[] }> {
  const out = new Map<string, { makers: FlowSquare[]; all: FlowSquare[] }>();
  for (const w of s.watchers ?? []) {
    const maker = makerOf(s, s.parcels.find((p) => p.name === w.gives)?.content.review ?? w.watches!), at = maker && [...sc.items.values()].find((x) => x.q?.id === maker.id || x.stage?.squares.some((q) => q.id === maker.id))?.id;
    if (maker && at) { const has = out.get(at); if (has) { has.all.push(w); if (!has.makers.includes(maker)) has.makers.push(maker); } else out.set(at, { makers: [maker], all: [w] }); }
  }
  return out;
}
const path = (cls: string) => { const p = document.createElementNS(NS, "path"); p.setAttribute("class", cls); p.setAttribute("stroke", "#a9c4e4"); return p; };

/** The cards of a scheme that is being laid out. disc: the face of one of them; open: a card was clicked. */
export function watchCards(s: FlowScheme, r: FlowRun | undefined, sc: Scene, flags: NonNullable<FlowShot["flags"]>, disc: (w: FlowSquare, c?: FlowCall) => HTMLElement, open: (at: HTMLElement, all: FlowSquare[]) => void): SideCard[] {
  const behind = overtaken(s, r);
  let chained = false;
  return [...beside(s, sc)].map(([at, { makers, all }]) => {
    const ids = new Set(all.map((w) => w.id)), points = flags.filter((x) => ids.has(x.from)), last = (id: string) => r?.calls.filter((c) => c.square === id && !c.off).at(-1), calls = all.map((w) => last(w.id)), on = r?.state === "running" ? calls.filter((c) => c && c.state !== "done") : [];
    // the work they spoke of is being made once more
    const anew = r?.state === "running" && makers.some((q) => { const made = last(q.id); return !!made && made.state !== "done"; }) && calls.some((c) => c?.state === "done"), old = makers.every((q) => behind.has(q.id));
    const stuck = on.find((c) => c!.trouble), looks = on.some((c) => c!.state === "open" && !c!.trouble), state = points.length ? "hand" : stuck ? "off" : looks ? "looks" : on.length ? "soon" : anew ? "anew" : calls.some(Boolean) ? "clean" : "later";
    const el = h("div", `flow-w ${r ? state : "plan"}${(anew && points.length) || old ? " old" : ""}`), discs = h("div", "flow-wdiscs"), text = h("div", "flow-wtext");
    // (of several of one kind one face, the one at work first)
    const faces = new Map<string, HTMLElement>();
    for (const [w, c] of all.map((w, i) => [w, calls[i]] as const).sort((a, b) => Number(b[1]?.state === "open") - Number(a[1]?.state === "open"))) { const kind = s.ais.find((a) => a.name === w.who)?.kind ?? w.who; if (all.length < 3 || !faces.has(kind)) faces.set(all.length < 3 ? w.id : kind, disc(w, c)); }
    discs.append(...faces.values());
    if (points.length) text.append(...points.slice(0, FEW).map((x) => h("b", "", x.what)), ...(points.length > FEW ? [h("small", "", t("flow.wMore", { n: points.length - FEW }))] : []), ...(looks ? [h("small", "looks", t("flow.wLooks"))] : []));
    else if (r) { const word = { off: stuck?.trouble?.k === "limit" ? "flow.wLimit" : "flow.wStands", looks: "flow.wLooks", soon: "flow.wSoon", anew: "flow.wAnew", clean: "flow.wClean", later: "flow.wLater", hand: "" }[state]; text.append(h("span", "", t(word, { time: stuck?.trouble?.text ?? "" }))); if (stuck) el.title = stuck.trouble!.text; }
    else { text.append(...all.slice(0, TASKS).map((w) => h("span", "task", w.what)), ...(all.length > TASKS ? [h("small", "", t("flow.wMore", { n: all.length - TASKS }))] : [])); el.title = all.map((w) => `${w.who}: ${w.what}`).join("\n"); }
    el.append(discs, text);
    if (points.length) { const hand = h("i", "flow-hand"); hand.innerHTML = sign("hand"); el.append(hand); }
    el.dataset.part = `watch ${at}`;
    if (r && (points.length || calls.some((c) => c?.state === "done"))) { el.classList.add("click"); el.tabIndex = 0; el.setAttribute("role", "button"); el.addEventListener("click", (e) => { e.stopPropagation(); open(el, all); }); el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.stopPropagation(); open(el, all); } }); }
    const p = path("may watch"), card: SideCard = { el, ways: [{ at, p }], ...(chained ? { chain: path("may watch") } : {}) };
    chained = true;
    return card;
  });
}

/** What the user writes: a field, or all that lies at their square. */
export type Written = Pick<FlowField, "input" | "take" | "clear">;
/** What the list needs of the frame: mark - the face of one who looks on, me - the user's own; send - goes back, "" when it is done. */
export interface BackDeeds { mark(from: string): HTMLElement; me(): HTMLElement; send(a: Omit<FlowReturn, "run">): Promise<string>; onSize(): void }

/** The parts that are behind, each with its remarks to tick; one of them is chosen, and from there on all is made once more. */
export class BackList {
  readonly root = h("div", "flow-back");
  private readonly rows = h("div", "flow-bparts");
  private readonly acts = h("div", "flow-bacts");
  private readonly note = h("div", "flow-why");
  private readonly ticks = new Map<string, boolean>();
  private readonly open = new Set<number>();
  private passed: FlowPassed[] = [];
  private busy = false;

  /** field: what the user writes, it stands over the list; at: the part that is chosen to begin with. */
  constructor(private readonly field: Written, private readonly deeds: BackDeeds, private at?: string) {
    this.note.hidden = true;
    this.root.append(h("div", "flow-bq", t("flow.backWhere")), this.rows, this.note, this.acts);
  }
  /** The parts as they are now: what is ticked and chosen stays. */
  set(passed: FlowPassed[]) {
    const first = !this.passed.length;
    if (!first && JSON.stringify(passed) === JSON.stringify(this.passed)) return;
    this.passed = passed;
    if (!passed.some((p) => p.to === this.at)) this.at = undefined;
    this.draw();
    // (the near ones are looked at first)
    if (first) requestAnimationFrame(() => { const el = this.rows.querySelector(".at"); if (el) el.scrollIntoView({ block: "nearest" }); else this.rows.scrollTop = this.rows.scrollHeight; });
  }
  /** What the user said there before is ticked from the beginning, what those who look on found is not. */
  private on(key: string) { return this.ticks.get(key) ?? key.startsWith("w"); }
  private draw() {
    const top = this.rows.scrollTop, chosen = this.passed.findIndex((p) => p.to === this.at);
    this.rows.replaceChildren(...this.passed.map((p, i) => {
      const el = h("div", `flow-bpart${p.to === this.at ? " at" : chosen >= 0 && i < chosen ? " past" : ""}`), list = h("div", "flow-blist");
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-pressed", String(p.to === this.at));
      const choose = () => { if (this.busy) return; this.at = this.at === p.to ? undefined : p.to; this.say(""); this.draw(); };
      el.addEventListener("click", choose);
      el.addEventListener("keydown", (e) => { if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); choose(); } });
      list.append(...p.words.map((w) => this.line(`w${w.no}`, this.deeds.me(), w.text, "mine")), ...p.points.map((x) => this.line(`p${x.id}`, this.deeds.mark(x.from), x.what, "", x)));
      if (!list.childElementCount) list.append(h("div", "flow-bnone", t("flow.backClean")));
      el.append(h("i", "flow-no", p.no), h("b", "", p.name), list);
      return el;
    }));
    this.rows.scrollTop = top;
    const at = this.passed[chosen], button = (cls: string, text: string, run: () => void, off = false) => { const b = h("button", cls, text) as HTMLButtonElement; b.disabled = off; b.addEventListener("click", run); return b; };
    const row = h("div", "flow-gives");
    row.append(button("flow-give go", at ? t(/\./.test(at.no) ? "flow.backFromIn" : "flow.backFrom", { no: at.no }) : t("flow.backFromNone"), () => void this.send(false), !at), button("flow-give calm", t("flow.backForget"), () => void this.send(true), !at));
    this.acts.replaceChildren(row, button("flow-blink", t("flow.backSeek"), () => void this.send(false, true)));
    this.deeds.onSize();
  }
  private line(key: string, mark: HTMLElement, text: string, cls: string, x?: FlowPassed["points"][number]): HTMLElement {
    const el = h("div", `flow-bline ${cls}`.trim()), what = h("span", "", text), tick = named(h("button", "flow-btick"), text);
    tick.setAttribute("role", "checkbox");
    const tell = () => { const on = this.on(key); tick.classList.toggle("on", on); tick.setAttribute("aria-checked", String(on)); tick.innerHTML = on ? sign("pick") : ""; };
    tick.addEventListener("click", (e) => { e.stopPropagation(); if (this.busy) return; this.ticks.set(key, !this.on(key)); tell(); });
    tell();
    el.append(mark, what);
    if (x) {
      const more = h("button", "flow-bmore", t("flow.backMore")), why = h("div", "flow-bwhy", [x.where, x.why].filter(Boolean).join("\n"));
      why.hidden = !this.open.has(x.id);
      more.addEventListener("click", (e) => { e.stopPropagation(); if (!this.open.delete(x.id)) this.open.add(x.id); why.hidden = !this.open.has(x.id); this.deeds.onSize(); });
      why.addEventListener("click", (e) => e.stopPropagation()); // (its words can be marked and copied)
      el.append(more, tick, why);
    } else { what.title = text; el.append(tick); }
    return el;
  }
  private say(text: string) { if (this.note.textContent === text) return; this.note.textContent = text; this.note.hidden = !text; this.deeds.onSize(); }
  private async send(forget: boolean, seek = false) {
    if (this.busy) return;
    this.busy = true;
    this.root.classList.add("busy");
    // it goes where the button said as it was pressed: speech and files may take a while, and the parts can change meanwhile
    const picked = (k: string) => this.passed.flatMap((p) => (k === "w" ? p.words.map((w) => w.no) : p.points.map((x) => x.id))).filter((no) => this.on(`${k}${no}`)), chosen = { to: seek ? "" : this.at!, must: picked("p"), words: picked("w") }, has = await this.field.take();
    const why = !has ? "" : seek && !has.text && !has.files.length ? t("flow.seekNothing") : await this.deeds.send({ ...chosen, text: has.text, files: has.files, ...(forget ? { forget } : {}), ...(seek ? { seek } : {}) }).catch(words);
    this.busy = false;
    this.root.classList.remove("busy");
    if (why) { if (seek) this.field.input.focus(); this.say(why); } else if (has) { this.say(seek ? t("flow.seekSent") : ""); if (seek) this.field.clear(has.files.map((f) => f.path)); }
  }
}
