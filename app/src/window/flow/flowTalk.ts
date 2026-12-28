// The chat of a square. Small it is its last messages, a line for each, under what the square does. Grown at a click it is a chat as that of the
// tab: whole messages with what came along, and a field where the user writes to those who work there. Its height moves smoothly; the frame
// places the whole scheme anew at every step.
import type { FlowPut, FlowSay } from "../../flowTypes.js";
import type { MemberInfo } from "../../tabTypes.js";
import { copyButton } from "../copyButton.js";
import { h, words } from "../helpers.js";
import { t } from "../i18n.js";
import { clock } from "../members.js";
import { aiMark } from "../subs.js";
import type { FlowApi } from "./flowApi.js";
import type { Draft } from "./flowDrafts.js";
import { FlowField } from "./flowField.js";
import { along, ease, MOVE_MS, type Moving } from "./flowMoves.js";
import { fileTiles, sign } from "./flowParts.js";

/** A line's height, and so many of them while it is small; the messages grown: so high at most, and so much of the frame is left for the rest of
 *  the square. */
const LINE = 23, FEW = 3, CHAT_MOST = 440, CHAT_LEAST = 160, REST = 130;
/** The field: so many rows, and so high at most. */
const ROWS = 3, FIELD_MOST = 170;

export interface TalkLook {
  says: FlowSay[];
  who(name: string): { info: Pick<MemberInfo, "kind" | "tint" | "sub">; cls: string; name: string };
  /** The square is at work: its last lines are seen while it is small. */
  works: boolean;
  /** The user may write; hint: what stands in the empty field. */
  writes: boolean; hint: string;
  /** Who hears at once what is written now; empty when the field itself names the only one. */
  hears: HTMLElement;
}
export interface TalkDeeds {
  /** "" when it was said, else why not. */
  send(text: string, files: FlowPut[]): Promise<string>;
  /** What lies in its field and is not sent yet, for another time; as it was left the last time. */
  keep(d: Draft): void;
  draft?: Draft;
  /** Its height begins to change. */
  moves(): void;
  /** It is to be small again. */
  less(): void;
  /** The height of what the frame shows. */
  room(): number;
}

type Sizes = [number, number, number];

export class TalkBox implements Moving {
  readonly root = h("div", "flow-talk");
  private readonly list = h("div", "flow-says");
  private readonly few = h("div", "flow-few");
  private readonly full = h("div", "flow-full");
  private readonly all = h("div", "flow-all");
  private readonly tell = h("div", "flow-tell");
  private readonly field: FlowField;
  private readonly note = h("div", "flow-why");
  private readonly hears = h("div", "");
  private look?: TalkLook;
  /** The messages that are drawn, each by its number and its author's look. */
  private drawn: string[] = [];
  private end = true; // the last message is in view
  private top = 0; // else so far it is scrolled
  private sending = false;
  /** Heights of the messages and of the field, and how far it is grown, 0 to 1: as they are, where they go, where from and since when. */
  private now: Sizes = [0, 0, 0];
  private way?: { from: Sizes; to: Sizes; at: number };
  grown = false;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: FlowApi, private readonly deeds: TalkDeeds) {
    const inner = h("div", "flow-tellin"), f = this.field = new FlowField(api, page, ROWS, FIELD_MOST, (text) => this.say(text), () => void this.send());
    f.onSize = () => this.go(!this.way); // its buttons are not to be cut off while somebody writes or speaks
    f.input.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); deeds.less(); } });
    if (deeds.draft) f.restore(deeds.draft);
    f.onChange = () => deeds.keep(f.draft);
    const l = this.full;
    l.addEventListener("scroll", () => { if (this.grown && !this.way) { this.top = l.scrollTop; this.end = l.scrollHeight - l.scrollTop - l.clientHeight < 6; } });
    l.append(this.all);
    this.list.append(l, this.few);
    this.note.hidden = true;
    inner.append(this.note, this.hears, ...f.parts);
    this.tell.append(inner);
    this.root.append(this.list, this.tell);
  }
  dispose() { this.field.dispose(); }
  /** Something lies in its field that is not sent yet. */
  get written() { return this.field.written; }

  private async send() {
    if (this.sending) return;
    this.sending = true;
    const f = this.field;
    try {
      const has = await f.take();
      if (!has || (!has.text && !has.files.length)) return;
      f.input.readOnly = true;
      const why = await this.deeds.send(has.text, has.files).catch(words);
      if (why) { this.say(why); return; }
      f.clear(has.files.map((x) => x.path));
      this.end = true;
    } finally { f.input.readOnly = false; this.sending = false; }
  }
  /** Files dropped on the square. */
  drop(files: File[]) { if (this.look?.writes) void this.field.attached.add(files); }

  /** What there is to be seen now. */
  set(look: TalkLook) {
    const first = !this.look, keys = look.says.map((s) => `${s.n}${s.from && look.who(s.from).cls}`);
    this.look = look;
    if (keys.join() !== this.drawn.join()) {
      const more = this.drawn.every((x, i) => keys[i] === x) ? this.drawn.length : 0; // those that are there already stay
      if (!more) this.all.replaceChildren();
      this.all.append(...look.says.slice(more).map((s) => this.message(s)));
      this.few.replaceChildren(...look.says.slice(-FEW).map((s) => this.line(s)));
      this.drawn = keys;
    }
    this.hears.replaceChildren(look.hears);
    this.field.input.placeholder = look.hint;
    if (!look.writes) this.field.leave();
    if (first) { this.now = this.aim(); this.apply(); } else this.go();
  }
  /** In a line. */
  private line(s: FlowSay): HTMLElement {
    const el = h("div", `flow-say ${s.from ? this.look!.who(s.from).cls : "from-user"}`), text = h("span", "flow-words", s.text || s.files?.map((f) => f.name).join(", ") || "");
    if (s.from) el.append(aiMark(this.look!.who(s.from).info), h("b", "", this.look!.who(s.from).name)); else el.append(h("i", "flow-me", t("flow.you")));
    if (s.agrees) { const ok = h("i", "flow-agrees"); ok.innerHTML = sign("pick"); ok.title = t("flow.agrees"); el.append(ok); }
    if (!s.text && s.agrees) text.textContent = t("flow.agrees");
    if (s.files) { const n = h("i", "flow-with"); n.innerHTML = sign("clip"); n.append(String(s.files.length)); n.title = s.files.map((f) => f.name).join("\n"); el.append(n); }
    el.append(text);
    return el;
  }
  /** Whole, as in the chat of the tab. */
  private message(s: FlowSay): HTMLElement {
    const who = s.from && this.look!.who(s.from), el = h("div", `chat-msg ${who ? `from-ai ${who.cls}` : "from-user"}`), meta = h("div", "chat-meta"), oval = h("span", "who oval", who ? who.name : t("chat.you"));
    if (who) oval.prepend(aiMark(who.info));
    meta.append(oval, h("span", "chat-time", clock(s.at)));
    if (s.agrees) { const ok = h("span", "flow-agrees", t("flow.agreed")); ok.insertAdjacentHTML("afterbegin", sign("pick")); ok.title = t("flow.agrees"); meta.append(ok); }
    el.append(meta);
    if (s.text) el.append(h("div", "chat-text", s.text));
    if (s.files) el.append(fileTiles(this.id, this.page, this.api, s.files));
    if (s.text) {
      const acts = h("div", "chat-acts");
      acts.append(copyButton("chat-like chat-copy", t("chat.copyText"), async () => { await navigator.clipboard.writeText(s.text); return true; }));
      el.append(acts);
    }
    return el;
  }

  /** The user looks into it and writes, or is done with it. */
  grow(on: boolean) {
    if (this.grown === on) return;
    this.grown = on;
    this.root.classList.toggle("grown", on);
    this.go(); // it is on its way before the field finds its height: that is not to end the way at once
    if (on) { this.end = true; this.field.fit(); if (this.look?.writes) this.field.input.focus({ preventScroll: true }); }
    else { this.end = true; this.field.leave(); this.field.input.blur(); }
    this.go();
  }
  get share() { return this.now[2]; }
  /** What it is to have. */
  private aim(): Sizes {
    const n = this.look?.says.length ?? 0;
    if (!this.grown) return [this.look?.works ? Math.min(FEW, n) * LINE : 0, 0, 0];
    const tell = this.look?.writes ? this.tell.firstElementChild!.scrollHeight : 0;
    return [Math.min(this.all.offsetHeight, CHAT_MOST, Math.max(CHAT_LEAST, this.deeds.room() - tell - REST)), tell, 1];
  }
  /** at once: without the way there. */
  private go(atOnce = false) {
    const to = this.aim();
    if (this.way ? to.every((x, i) => x === this.way!.to[i]) : to.every((x, i) => x === this.now[i])) return;
    this.way = { from: [...this.now], to, at: performance.now() - (atOnce ? MOVE_MS : 0) };
    this.deeds.moves();
  }
  /** A step of the way; true while there is more of it. */
  step(at: number): boolean {
    const w = this.way;
    if (!w) return false;
    const x = along(w.at, at), k = ease(x);
    this.now = w.from.map((v, i) => v + (w.to[i] - v) * k) as Sizes;
    if (x === 1) { this.now = [...w.to]; this.way = undefined; }
    this.apply();
    if (x === 1 && w.from[2] !== w.to[2]) this.go(); // side by side it became wider or narrower on the way: its lines are others now
    return !!this.way;
  }
  private apply() {
    this.list.style.height = `${this.now[0]}px`;
    this.tell.style.height = `${this.now[1]}px`;
    this.keepEnd();
  }
  /** The last message stays in view, or what the user has scrolled to (that is lost when the scheme is drawn anew). */
  keepEnd() { this.full.scrollTop = this.end || !this.grown ? this.full.scrollHeight : this.top; }

  private say(text: string) {
    if (this.note.textContent === text) return;
    this.note.textContent = text;
    this.note.hidden = !text;
    this.go();
  }
}
