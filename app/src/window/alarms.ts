// The alarms of a tab: the clock at the end of the AIs' bar with the nearest one's time, the window with all of them (a line for
// each: alarmRow.ts), and the cards in the chat of those that were missed. The main process keeps them and rings (main/chat/alarms.ts).
import type { FocusApi } from "../bridge.js";
import type { AiPick, AlarmInfo } from "../tabTypes.js";
import { AlarmRow, alarmWords, CLOCK, hhmm, type AlarmHost } from "./alarmRow.js";
import { h, named } from "./helpers.js";
import { t } from "./i18n.js";
import { KINDS, whoEl } from "./llmIcons.js";
import { clock, familyClass, type Members } from "./members.js";
import { startChoices } from "./pickAi.js";
import { picksOf } from "./subs.js";

const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
/** The badge's own clock, heavier than the one of the lines. */
const BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13.4" r="8.6"/><path d="M12 9v4.7h3.2" stroke-width="2"/>'
  + '<path fill="currentColor" stroke="none" d="M2.4 7.3C.5 6.5.7 3.3 2.9 1.9 5 .6 7.5 1 8 2.3 8.2 3 6 3.6 4.6 4.8 3.3 5.9 3 7.5 2.4 7.3ZM21.6 7.3C23.5 6.5 23.3 3.3 21.1 1.9 19 .6 16.5 1 16 2.3 15.8 3 18 3.6 19.4 4.8 20.7 5.9 21 7.5 21.6 7.3Z"/></svg>';
const WHY = { closed: "alarm.whyClosed", tab: "alarm.whyTab", asleep: "alarm.whyAsleep" } as const;
/** From the window to the edges of Focus (points); how long a line opens (ms, styles/alarms.css). */
const EDGE = 8, UNFOLD_MS = 210;
/** When the window is drawn once unseen: so long after the first tab, and after each opening of it; its line folds again in the middle (ms). */
const WARM_AFTER = 4000, WARM_NOW = 60, WARM_MS = 600;
let warmed = false;

export class Alarms implements AlarmHost {
  /** The clock above the chat (at the right end of the AIs' bar). */
  readonly bell = named(h("button", "alarm-bell none"), t("alarm.title"));
  private list: AlarmInfo[] = [];
  /** The window, while it is open. */
  private box?: HTMLElement;
  private readonly add = h("button", "alarm-new");
  private readonly rows = new Map<string, AlarmRow>();
  private readonly missed = new Map<string, { key: string; el: HTMLElement }>();
  private installed?: AiPick[];
  private tick = 0;
  /** A new one, to be opened when its line is there. */
  private opening = "";
  /** They are others now: the chat's lines and cards may be too. */
  onChange?: () => void;
  /** The window went, the keyboard is free. */
  onClosed?: () => void;

  constructor(readonly id: string, readonly api: FocusApi, readonly members: Members) {
    this.bell.innerHTML = BELL;
    this.bell.append(h("span"));
    this.bell.addEventListener("click", () => { if (this.box) this.close(); else this.open(); });
    this.add.innerHTML = PLUS;
    this.add.append(t("alarm.new"));
    this.add.addEventListener("click", () => void api.alarmNew(id).then((aid) => { this.opening = aid ?? ""; this.openNew(); }));
    void api.alarmsGet(id).then((l) => this.set(l)).catch(() => undefined);
    if (!warmed) { warmed = true; window.setTimeout(() => this.warm(), WARM_AFTER); }
  }
  /** Draws the window with a line that unfolds and folds, too faint to be seen: what the graphics card needs for it is made ready now, not at the person's
   *  click, which would stop for half a second. Among other programs that draw much it forgets that again: so at each opening. */
  private warm() {
    const box = h("div", "alarm-pop"), rows = (["say", "pause"] as const).map((act, i) => new AlarmRow(this, { id: "", secs: 3600, act, text: "", wake: true, warn: true, who: [], ...(i ? {} : { at: Date.now() + 3600_000 }) }));
    box.inert = true;
    box.style.cssText = "left: 0; top: 0; opacity: .004; pointer-events: none";
    box.append(...rows.map((r) => r.el), this.add.cloneNode(true));
    document.body.append(box);
    rows[0].open();
    window.setTimeout(() => rows[0].close(), WARM_MS / 2);
    window.setTimeout(() => box.remove(), WARM_MS);
  }

  get(aid: string): AlarmInfo | undefined { return this.list.find((a) => a.id === aid); }

  /** The tab's alarms as the main process has them now. */
  set(list: AlarmInfo[]) {
    this.list = list;
    const next = list.flatMap((a) => a.at ?? []).sort((a, b) => a - b)[0];
    this.bell.classList.toggle("none", !next);
    this.bell.lastElementChild!.textContent = next ? hhmm(new Date(next)) : "";
    named(this.bell, next ? t("alarm.titleNext", { when: clock(next) }) : t("alarm.title"));
    if (this.box) { this.drawRows(); this.openNew(); }
    this.onChange?.();
  }
  /** The AIs of the tab are others now. */
  membersChanged() { for (const r of this.rows.values()) r.redraw(); this.place(); }

  // ---- the window ----

  private open() {
    const box = (this.box = h("div", "alarm-pop"));
    box.append(this.add);
    this.drawRows();
    document.body.append(box); // over everything, the video too; the window wears the shown tab's skin
    this.members.root.classList.add("quiet"); // the names above it do not answer to the mouse: their hint would cover it
    this.place();
    this.tick = window.setInterval(() => { for (const r of this.rows.values()) r.paint(); }, 1000);
    document.addEventListener("pointerdown", this.outside, true);
    document.addEventListener("keydown", this.key);
    window.addEventListener("resize", this.place);
    window.addEventListener("blur", this.left);
    window.setTimeout(() => { if (this.box) this.warm(); }, WARM_NOW);
    void startChoices(this.api).then((c) => { // what is on the computer may have changed since
      this.installed = KINDS.filter((k) => c.installed[k]).flatMap(picksOf);
      for (const r of this.rows.values()) if (r.opened) r.more();
    });
  }
  /** toChat: the keyboard goes back to the chat. */
  close(toChat = true) {
    const box = this.box;
    if (!box) return;
    this.box = undefined;
    clearInterval(this.tick);
    document.removeEventListener("pointerdown", this.outside, true);
    document.removeEventListener("keydown", this.key);
    window.removeEventListener("resize", this.place);
    window.removeEventListener("blur", this.left);
    for (const r of this.rows.values()) {
      r.settle();
      if (r.blank) void this.api.alarmDel(this.id, r.id); // made and left without a word
    }
    this.rows.clear();
    box.remove();
    this.members.root.classList.remove("quiet");
    if (toChat) this.onClosed?.();
  }
  private readonly outside = (e: Event) => {
    const at = e.target as Node;
    if (!this.box?.contains(at) && !this.bell.contains(at)) this.close();
  };
  private readonly key = (e: KeyboardEvent) => { if (e.key === "Escape") this.close(); };
  /** The person went to another program: the card they were at counts from now, and stays open. A press inside a frame (the map,
   *  a page) is not seen here: it comes as this too, and is a press outside. */
  private readonly left = () => {
    for (const r of this.rows.values()) r.settle();
    if (/^(IFRAME|WEBVIEW)$/.test(document.activeElement?.tagName ?? "")) this.close(false);
  };
  /** Under the whole bar of the AIs (their names stay in sight, in however many lines), its right edge at the clock's. */
  private readonly place = () => {
    const box = this.box, top = this.members.root.getBoundingClientRect().bottom + 5;
    if (!box) return;
    box.style.top = `${top}px`;
    box.style.left = `${Math.max(EDGE, Math.min(this.bell.getBoundingClientRect().right, innerWidth - EDGE) - box.offsetWidth)}px`;
    box.style.maxHeight = `${Math.max(200, innerHeight - top - EDGE)}px`;
  };

  /** A line for each alarm, in the person's order (a line in their hand is left where it is). */
  private drawRows() {
    for (const [aid, r] of this.rows) if (!this.get(aid)) { r.el.remove(); this.rows.delete(aid); }
    for (const a of this.list) {
      const r = this.rows.get(a.id);
      if (r) r.set(a); else this.rows.set(a.id, new AlarmRow(this, { ...a }));
    }
    if ([...this.rows.values()].some((r) => r.dragging)) return;
    this.list.forEach((a, i) => { const el = this.rows.get(a.id)!.el; if (this.box!.children[i] !== el) this.box!.insertBefore(el, this.box!.children[i]); });
  }
  private openNew() {
    const r = this.rows.get(this.opening);
    if (!r) return;
    this.opening = "";
    r.made = true;
    this.toggle(r);
    window.setTimeout(() => this.add.scrollIntoView({ block: "nearest", behavior: "smooth" }), UNFOLD_MS);
  }

  picks(): AiPick[] { return [...(this.installed ?? KINDS.flatMap(picksOf))]; }
  toggle(row: AlarmRow) {
    for (const r of this.rows.values()) if (r !== row && r.opened) r.close();
    if (row.opened) row.close(); else row.open();
  }
  moved() {
    const all = [...this.rows.values()].sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    this.api.alarmOrder(this.id, all.map((r) => r.id));
  }

  // ---- in the chat ----

  /** What rang while nobody could hear it: a card for each, with its own two answers. The same element while it says the same. */
  cards(): HTMLElement[] {
    const late = this.list.filter((a) => a.missed);
    for (const aid of this.missed.keys()) if (!late.some((a) => a.id === aid)) this.missed.delete(aid);
    return late.map((a) => {
      const key = JSON.stringify([a.missed, a.text, a.name]), was = this.missed.get(a.id);
      if (was?.key === key) return was.el;
      const el = this.card(a);
      this.missed.set(a.id, { key, el });
      return el;
    });
  }
  private card(a: AlarmInfo): HTMLElement {
    const el = h("div", "ask-card alarm-missed"), head = h("div", "ask-head"), opts = h("div", "ask-opts"), by = a.by ? this.members.get(a.by) : undefined;
    const icon = h("span", "alarm-ic"), what = h("div", "ask-q", alarmWords(a, this.members));
    icon.innerHTML = CLOCK;
    head.append(icon, h("span", "", `${t("alarm.missed", { when: clock(a.missed!.at) })} ${t(WHY[a.missed!.why])}`));
    if (by) head.append(whoEl(by, familyClass(by)));
    const button = (words: string, now: boolean) => {
      const b = h("button", `ask-opt${now ? " def" : ""}`, words);
      b.addEventListener("click", () => void this.api.alarmMissed(this.id, a.id, now));
      return b;
    };
    opts.append(button(t("alarm.runNow"), true), button(t("alarm.dismiss"), false));
    el.append(head, what, opts);
    return el;
  }
}
