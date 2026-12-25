// The questions of a tab's AIs that wait for the person, and the bar above the input that shows them one at a time.
import type { ChatMsg } from "../bridge.js";
import type { MemberInfo } from "../tabTypes.js";
import { h, named } from "./helpers.js";
import { t } from "./i18n.js";
import { llmIcon } from "./llmIcons.js";
import { familyClass } from "./members.js";

/** The questions without an answer, the oldest first. The person answers all of an AI's questions with a message that
 *  names it or is for everyone, and one of them alone by replying to it. A message to another AI answers nothing, nor
 *  does the text an alarm brings: it was written earlier. */
export function openQuestions(all: ChatMsg[], byN: Map<number, ChatMsg>, here: string[]): ChatMsg[] {
  const out: ChatMsg[] = [], told = new Set<string>(), replied = new Set<number>();
  for (let i = all.length - 1; i >= 0; i--) {
    const m = all[i];
    if (m.from === "user" && !m.alarm) {
      const re = m.re != null ? byN.get(m.re) : undefined, to = re && re.from !== "user" && re.from !== "focus" ? re : undefined;
      if (!m.to && !to) break; // for everyone
      for (const mid of m.to ?? []) if (mid !== to?.from) told.add(mid);
      if (to?.ask) replied.add(to.n); else if (to) told.add(to.from);
    } else if (m.ask && !m.aside && here.includes(m.from) && !told.has(m.from) && !replied.has(m.n)) out.unshift(m);
  }
  return out;
}

/** The bar slides up from the input's upper edge and back behind it; between two questions it is away for a moment. */
const UP: Move = { ms: 320, easing: "cubic-bezier(.2, .8, .2, 1)" }, DOWN: Move = { ms: 240, easing: "ease-in" }, AWAY_MS = 90;
const AWAY = { transform: "translateY(110%)" }, HERE = { transform: "none" };
export interface Move { ms: number; easing: string }

export class AskBar {
  /** Its place in the column: as high as the bar, or nothing. It changes at once, and only transforms move after that:
   *  with a long chat a new layout in every frame would be seen as jerks. */
  readonly root = h("div", "chat-waits-box");
  private readonly bar = h("div", "chat-waits");
  private m?: ChatMsg;
  private who?: MemberInfo;
  /** The way down. */
  private leaving?: Animation;
  private timer = 0;
  /** go: a click on the bar; answer: its button; aside: the cross; room: the change makes the list lower or higher, the
   *  messages it moves go along with the bar. */
  constructor(private readonly on: { go(m: ChatMsg): void; answer(m: ChatMsg): void; aside(m: ChatMsg): void; room(change: () => void, move: Move): void }) {
    this.bar.title = t("chat.toAsk");
    this.bar.addEventListener("click", () => { if (this.m) this.on.go(this.m); });
    this.root.append(this.bar);
  }

  /** The question shown, if any. */
  get shown() { return this.m; }
  show(m: ChatMsg | undefined, who: MemberInfo | undefined) {
    if (!who) m = undefined;
    const was = this.m, name = this.who?.name;
    this.m = m;
    this.who = m && who;
    if (m?.n === was?.n) { if (m && name !== who!.name && !this.leaving) this.fill(); return; }
    const place = (on: boolean) => this.root.classList.toggle("on", on);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.settle();
      if (m) this.fill();
      place(!!m);
    } else if (!m) { // its words stay on it on the way down
      this.on.room(() => place(false), DOWN);
      this.down(DOWN.ms, () => this.settle());
    } else if (!was) {
      this.settle();
      this.fill();
      this.on.room(() => place(true), UP);
      this.up();
    } else if (!this.leaving) this.down(DOWN.ms + AWAY_MS, () => { this.settle(); this.fill(); this.up(); }); // else the latest comes after the one on its way down
  }
  /** While it moves nothing on it is clicked: what stood under the pointer may be another question already. */
  private down(ms: number, then: () => void) {
    clearTimeout(this.timer);
    this.root.classList.add("moves");
    this.leaving ??= this.bar.animate([HERE, AWAY], { duration: DOWN.ms, easing: DOWN.easing, fill: "forwards" });
    this.timer = window.setTimeout(then, ms);
  }
  private up() {
    this.root.classList.add("moves");
    this.bar.animate([AWAY, HERE], { duration: UP.ms, easing: UP.easing });
    this.timer = window.setTimeout(() => this.root.classList.remove("moves"), UP.ms);
  }
  private settle() {
    clearTimeout(this.timer);
    this.leaving?.cancel();
    this.leaving = undefined;
    this.root.classList.remove("moves");
  }

  private fill() {
    const m = this.m!, who = this.who!;
    const mark = h("span", `chat-waits-ai ${familyClass(who)}`);
    mark.append(llmIcon(who.kind));
    const press = (el: HTMLElement, what: (m: ChatMsg) => void) => el.addEventListener("click", (e) => { e.stopPropagation(); if (this.m) what(this.m); });
    const reply = h("button", "chat-waits-go", t("chat.reply")), off = named(h("button", "chat-waits-x", "✕"), t("chat.askAside"));
    press(reply, this.on.answer);
    press(off, this.on.aside);
    this.bar.replaceChildren(mark, h("b", "", t("chat.waitsAnswer", { who: who.name })), h("span", "chat-waits-n", `#${m.n}`),
      h("span", "chat-waits-text", m.text.replace(/\s+/g, " ").trim().slice(0, 200)), reply, off);
  }
}
