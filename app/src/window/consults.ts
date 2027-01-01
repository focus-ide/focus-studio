// What the AIs of a tab, or those outside of Focus (stateSummary.ts), asked the experts: who waits for an answer now, and the window of one consultation over the tab's page - the
// question, what each of the team said round by round, the answer; at its side the other questions of the same AI.
import type { Consult, ConsultAsk, ConsultSay } from "../expertTypes.js";
import { mmss } from "./clips.js";
import { api } from "./boot.js";
import { markdown } from "./explain/markdown.js";
import { brief, h } from "./helpers.js";
import { t } from "./i18n.js";
import { llmIcon, whoEl, whoLine } from "./llmIcons.js";
import { fullName, type Members } from "./members.js";

export const goes = (a: ConsultAsk) => a.state === "queued" || a.state === "thinking";

/** Nobody could write the one answer: there is only what each thought. */
export const loose = (a: ConsultAsk) => a.state === "done" && !a.says.some((s) => s.k === "answer");

export class Consults {
  private list: Consult[] = [];
  private view?: ConsultView;
  /** Someone began to wait for advice, or no longer does. */
  onChange?: () => void;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly members?: Members) {
    void api.consultsGet(id).then((l) => { if (!this.list.length) this.set(l); }).catch(() => undefined);
  }

  set(list: Consult[]) { this.list = list; this.view?.draw(); this.onChange?.(); }
  /** The consultation an AI waits for now. */
  waits(mid: string): Consult | undefined { return this.of(mid).find((c) => c.asks.some(goes)); }
  /** Some are being held now, whoever asked. */
  get going(): boolean { return this.list.some((c) => c.asks.some(goes)); }
  has(mid: string): boolean { return this.of(mid).some((c) => c.asks.length); }
  all(): { c: Consult; a: ConsultAsk }[] { return this.list.flatMap((c) => c.asks.map((a) => ({ c, a }))); }
  of(mid: string): Consult[] { return this.list.filter((c) => c.by.id === mid); }
  find(no: number): { c: Consult; a: ConsultAsk } | undefined {
    for (const c of this.list) { const a = c.asks.find((x) => x.no === no); if (a) return { c, a }; }
    return undefined;
  }

  /** Of an AI: the one it waits for, else its latest. */
  openOf(mid: string) {
    const all = this.of(mid).flatMap((c) => c.asks), a = all.find((x) => x.state === "thinking") ?? all.find(goes) ?? all.sort((x, y) => x.no - y.no).at(-1);
    if (a) this.open(a.no);
  }
  open(no: number) {
    if (!this.find(no)) return;
    this.view?.close();
    const view: ConsultView = this.view = new ConsultView(this.id, this.page, this, this.members, no, () => { if (this.view === view) this.view = undefined; });
  }
}

class ConsultView {
  private readonly back = h("div", "dlg-back focus-confirm");
  private readonly title = h("h2");
  private readonly seats = h("div", "cons-seats");
  private readonly nav = h("nav", "cons-nav");
  private readonly text = h("div", "cons-body");
  private readonly state = h("span", "cons-state");
  private readonly stop = h("button", "dlg-secondary", t("cons.stop")) as HTMLButtonElement;
  private readonly before = document.activeElement as HTMLElement | null;
  /** What is folded and what is not: as it was when the question was opened, then as the person has it. */
  private readonly folds = new Map<string, boolean>();
  private folded = false;
  private drawn = "";
  private readonly clock = window.setInterval(() => this.tick(), 1000);

  constructor(private readonly id: string, page: HTMLElement, private readonly all: Consults, private readonly members: Members | undefined, private no: number, private readonly gone: () => void) {
    const box = h("div", "dlg cons-dlg"), head = h("header", "cons-head"), main = h("div", "cons-main"), foot = h("footer", "cons-foot"), x = h("button", "settings-close", "×");
    x.setAttribute("aria-label", t("common.close"));
    x.addEventListener("click", () => this.close());
    head.append(this.title, this.seats);
    main.append(this.nav, this.text);
    this.stop.addEventListener("click", () => { this.stop.disabled = true; void api.consultStop(this.id, this.no).catch(() => { this.stop.disabled = false; }); });
    foot.append(this.state, this.stop);
    box.append(head, main, foot, x);
    box.tabIndex = -1;
    box.setAttribute("role", "dialog");
    this.back.append(box);
    this.back.classList.toggle("in-page", page !== document.body);
    this.back.addEventListener("mousedown", (e) => { if (e.target === this.back) this.close(); });
    document.addEventListener("keydown", this.key, true);
    page.append(this.back);
    requestAnimationFrame(() => this.back.classList.add("in"));
    this.show(no);
    box.focus({ preventScroll: true });
  }

  close() {
    document.removeEventListener("keydown", this.key, true);
    clearInterval(this.clock);
    this.gone();
    this.back.classList.remove("in");
    setTimeout(() => this.back.remove(), 160);
    if (this.before?.isConnected) this.before.focus({ preventScroll: true });
  }
  private readonly key = (e: KeyboardEvent) => {
    if (!this.back.isConnected) { this.close(); return; } // its tab is closed
    const top = Array.from(document.querySelectorAll("body > .dlg-back, body > .mem-menu")).at(-1); // (one of an AI outside lies there itself, over the settings)
    if (e.key !== "Escape" || getComputedStyle(this.back).visibility === "hidden" || (top && top !== this.back)) return;
    e.preventDefault();
    e.stopPropagation();
    this.close();
  };

  /** Another question of the same AI. An answered one opens with the answer, what led to it is folded. */
  private show(no: number) {
    this.no = no;
    this.drawn = "";
    this.folded = !!this.all.find(no)?.a.says.some((s) => s.k === "answer");
    this.text.scrollTop = 0;
    this.draw();
  }

  draw() {
    const now = this.all.find(this.no);
    if (!now) { this.close(); return; }
    const { c, a } = now, sets = this.all.of(c.by.id).filter((x) => x.asks.length), key = JSON.stringify([a, sets.map((x) => [x.expert, x.asks.map((y) => [y.no, y.state])])]);
    if (key === this.drawn) return;
    this.drawn = key;
    const by = this.members?.get(c.by.id);
    this.title.replaceChildren(whoLine(t(c.by.step ? "cons.titleStep" : "cons.title", { who: by ? fullName(by) : c.by.name, expert: c.expert.name }), by ? [by] : []));
    this.seats.replaceChildren(...a.seats.map((s) => {
      const el = whoEl(s, `cons-seat ${s.state}`), word = s.state === "thinks" ? t("cons.thinks") : s.state === "out" ? (s.why ? t("cons.out", { why: s.why }) : t("cons.outNo")) : s.state === "waits" && goes(a) ? t("cons.waits") : "";
      if (word) el.append(h("small", "", word));
      if (s.state === "thinks") el.append(dots());
      return el;
    }));
    this.drawNav(sets);
    const at = this.text.scrollTop;
    this.text.replaceChildren(...this.parts(a));
    this.text.scrollTop = at;
    this.stop.hidden = !goes(a);
    if (!goes(a)) this.stop.disabled = false;
    this.tick();
  }

  private drawNav(sets: Consult[]) {
    const count = sets.reduce((n, x) => n + x.asks.length, 0);
    this.nav.hidden = count < 2;
    this.nav.replaceChildren(...sets.flatMap((x) => [...(sets.length > 1 ? [h("h4", "", x.expert.name)] : []), ...[...x.asks].sort((p, q) => q.no - p.no).map((y) => {
      const b = h("button", y.no === this.no ? "on" : "");
      b.append(h("small", "", `#${y.no}`), h("span", "", brief(y.question)));
      if (goes(y)) b.append(dots());
      b.addEventListener("click", () => { if (y.no !== this.no) { this.stop.disabled = false; this.show(y.no); } });
      return b;
    })]));
  }

  private parts(a: ConsultAsk): HTMLElement[] {
    const out: HTMLElement[] = [h("h3", "", t("cons.question")), words(a.question, "cons-question")];
    if (a.files.length) { const l = h("div", "cons-files"); l.append(...a.files.map((f) => h("code", "", f))); out.push(l); }
    const part = (title: string, says: ConsultSay[]) => { if (says.length) out.push(h("h3", "", title), ...says.map((s) => this.say(a, s))); };
    part(t("cons.first"), a.says.filter((s) => s.k === "first"));
    const replies = a.says.filter((s) => s.k === "reply"), rounds = [...new Set(replies.map((s) => s.round))].sort((x, y) => x - y);
    rounds.forEach((r, i) => part(rounds.length > 1 ? t("cons.replyNo", { no: i + 1 }) : t("cons.reply"), replies.filter((s) => s.round === r)));
    part(t("cons.answer"), a.says.filter((s) => s.k === "answer"));
    return out;
  }

  private say(a: ConsultAsk, s: ConsultSay): HTMLElement {
    const seat = a.seats[s.seat], text = s.agrees ? s.text.replace(/^\s*AGREE\b[.:]?\s*/, "") : s.text, head = seat ? whoEl(seat) : h("span");
    const agrees = s.agrees ? [h("span", "cons-agrees", t("cons.agrees"))] : [];
    if (!text.trim()) { const el = h("div", "cons-say none"); el.append(head, ...agrees); return el; }
    const el = h("details", `cons-say${s.k === "answer" ? " answer" : ""}`) as HTMLDetailsElement, sum = h("summary"), key = `${a.no} ${s.seat} ${s.k} ${s.round}`;
    sum.append(head, ...agrees, h("span", "cons-brief", brief(text)));
    el.open = this.folds.get(key) ?? (s.k === "answer" || !this.folded);
    sum.addEventListener("click", () => this.folds.set(key, !el.open));
    el.append(sum, words(text));
    return el;
  }

  /** How it stands, by the clock. */
  private tick() {
    if (!this.back.isConnected) { this.close(); return; } // its tab is closed
    const a = this.all.find(this.no)?.a;
    if (!a) return;
    const time = mmss(Math.max(0, Math.floor(((a.endAt ?? Date.now()) - (a.startedAt ?? a.at)) / 1000)));
    const text = a.state === "queued" ? t("cons.queued") : a.state === "thinking" ? t("cons.going", { time }) : a.state === "done" ? (loose(a) ? `${t("cons.loose")}${a.why ? `: ${a.why}` : ""}` : t("cons.done", { time })) : a.state === "stopped" && a.why ? a.why[0].toUpperCase() + a.why.slice(1) : t(`cons.${a.state}`) + (a.why ? `: ${a.why}` : "");
    if (this.state.textContent !== text) this.state.textContent = text;
    this.state.classList.toggle("bad", a.state === "failed" || loose(a));
  }
}

function words(text: string, cls = ""): HTMLElement { const el = h("div", `cons-text ${cls}`.trim()); el.append(...markdown(text)); return el; }
function dots(): HTMLElement { const d = h("span", "chat-dots"); d.append(h("i"), h("i"), h("i")); return d; }
