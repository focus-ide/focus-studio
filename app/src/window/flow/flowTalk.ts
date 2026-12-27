// The chat of a square: its last messages, a line for each, under what the square does. Grown at a click it shows more of them and a field
// where the user writes to those who work there. Its height moves smoothly; the frame places the whole scheme anew at every step.
import type { FlowSay } from "../../flowTypes.js";
import type { MemberInfo } from "../../tabTypes.js";
import { h, named, words } from "../helpers.js";
import { t } from "../i18n.js";
import { aiMark } from "../subs.js";
import { sign } from "./flowParts.js";

/** A line's height; so many lines while it is small, and grown. */
const LINE = 23, FEW = 3, LEAST = 4, MOST = 12;
const MOVE_MS = 340;
const still = matchMedia("(prefers-reduced-motion: reduce)");
/** Slow at both ends, without going past them. */
const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);

export interface TalkLook {
  says: FlowSay[];
  who(name: string): { info: Pick<MemberInfo, "kind" | "tint" | "sub">; cls: string };
  /** The square is at work: its last lines are seen while it is small. */
  works: boolean;
  /** The user may write; hint: what stands in the empty field. */
  writes: boolean; hint: string;
}

export class TalkBox {
  readonly root = h("div", "flow-talk");
  private readonly list = h("div", "flow-says");
  private readonly tell = h("div", "flow-tell");
  private readonly field = document.createElement("textarea");
  private readonly note = h("div", "flow-why");
  private look?: TalkLook;
  private seen = "";
  private end = true; // the last message is in view
  /** Heights of the messages and of the field: as they are, where they go, where from and since when. */
  private now: [number, number] = [0, 0];
  private way?: { from: [number, number]; to: [number, number]; at: number };
  grown = false;

  /** send: "" when it was said, else why not; moves: its height begins to change; less: it is to be small again. */
  constructor(send: (text: string) => Promise<string>, private readonly moves: () => void, less: () => void) {
    const f = this.field, go = named(h("button", "flow-send"), t("flow.send")), row = h("div", "flow-tellrow"), inner = h("div", "flow-tellin");
    go.innerHTML = sign("up");
    f.rows = 1;
    f.addEventListener("input", () => { this.say(""); this.fieldHeight(); });
    const say = async () => {
      const text = f.value.trim();
      if (!text || f.readOnly) return;
      f.readOnly = true;
      const why = await send(text).catch(words);
      f.readOnly = false;
      if (why) { this.say(why); return; }
      f.value = "";
      this.end = true;
      this.fieldHeight();
    };
    f.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void say(); }
      if (e.key === "Escape") { e.stopPropagation(); less(); }
    });
    go.addEventListener("click", () => void say());
    this.list.addEventListener("scroll", () => { if (this.grown && !this.way) this.end = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 6; });
    this.note.hidden = true;
    row.append(f, go);
    inner.append(this.note, row);
    this.tell.append(inner);
    this.root.append(this.list, this.tell);
  }

  /** What there is to be seen now. */
  set(look: TalkLook) {
    const first = !this.look, key = look.says.map((s) => `${s.n}${s.from && look.who(s.from).cls}`).join();
    this.look = look;
    if (key !== this.seen) {
      this.seen = key;
      this.list.replaceChildren(...look.says.map((s) => this.line(s)));
    }
    this.field.placeholder = look.hint;
    if (first) { this.now = this.aim(); this.apply(); } else this.go();
  }
  private line(s: FlowSay): HTMLElement {
    const el = h("div", `flow-say ${s.from ? this.look!.who(s.from).cls : "from-user"}`), text = h("span", "", s.text);
    if (s.from) el.append(aiMark(this.look!.who(s.from).info), h("b", "", s.from)); else el.append(h("i", "flow-me", t("flow.you")));
    if (s.agrees) { const ok = h("i", "flow-agrees"); ok.innerHTML = sign("pick"); ok.title = t("flow.agrees"); el.append(ok); }
    if (!s.text && s.agrees) text.textContent = t("flow.agrees");
    el.append(text);
    text.title = s.text.length > 60 ? s.text : "";
    // grown: a click shows a long one whole, and puts it back into its line
    el.addEventListener("click", () => { if (this.grown && !getSelection()?.toString()) { el.classList.toggle("whole"); this.end = false; } });
    return el;
  }

  /** The user looks into it and writes, or is done with it. */
  grow(on: boolean) {
    if (this.grown === on) return;
    this.grown = on;
    this.root.classList.toggle("grown", on);
    if (on) { this.end = true; if (this.look?.writes) this.field.focus({ preventScroll: true }); }
    else { this.end = true; this.field.blur(); this.list.querySelectorAll(".whole").forEach((x) => x.classList.remove("whole")); }
    this.go();
  }
  /** The heights it is to have. */
  private aim(): [number, number] {
    const n = this.look?.says.length ?? 0;
    if (!this.grown) return [this.look?.works ? Math.min(FEW, n) * LINE : 0, 0];
    return [Math.min(MOST, Math.max(LEAST, n)) * LINE, this.look?.writes ? this.tell.firstElementChild!.scrollHeight : 0];
  }
  private go() {
    const to = this.aim();
    if (this.way ? to.every((x, i) => x === this.way!.to[i]) : to.every((x, i) => x === this.now[i])) return;
    this.way = { from: [...this.now], to, at: performance.now() };
    this.moves();
  }
  /** A step of the way; true while there is more of it. */
  step(at: number): boolean {
    const w = this.way;
    if (!w) return false;
    const x = still.matches ? 1 : Math.min(1, Math.max(0, (at - w.at) / MOVE_MS)), k = ease(x);
    this.now = [w.from[0] + (w.to[0] - w.from[0]) * k, w.from[1] + (w.to[1] - w.from[1]) * k];
    if (x === 1) { this.now = [...w.to]; this.way = undefined; }
    this.apply();
    return !!this.way;
  }
  private apply() {
    this.list.style.height = `${this.now[0]}px`;
    this.tell.style.height = `${this.now[1]}px`;
    this.keepEnd();
  }
  /** The last message stays in view (its place is lost when the scheme is drawn anew). */
  keepEnd() { if (this.end || !this.grown) this.list.scrollTop = this.list.scrollHeight; }

  private fieldHeight() {
    const f = this.field;
    f.style.height = "auto";
    f.style.height = `${Math.min(150, f.scrollHeight + 2)}px`;
    this.go();
  }
  private say(text: string) {
    if (this.note.textContent === text) return;
    this.note.textContent = text;
    this.note.hidden = !text;
    this.go();
  }
}
