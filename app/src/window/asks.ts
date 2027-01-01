// An AI of the tab waiting for the person in its console: the menu its program shows is read off the screen and stands
// in the chat as a card with buttons; a click presses the program's own keys. A wait the screen does not show as a menu
// is a plain card that opens the console.
import type { FocusApi } from "../bridge.js";
import type { MemberInfo, MemberState } from "../tabTypes.js";
import { familyClass } from "./members.js";
import { whoLine } from "./llmIcons.js";
import { t } from "./i18n.js";
import { helperView, parseHelperAsk, parsePrompt, sameAsk, type CliPrompt, type PromptOption } from "./cliPrompt.js";
import { h } from "./helpers.js";
import { grokScreen, parseGrokAsk } from "../grokScreen.js";

/** The AIs whose screens are read: those of the chat and the ones a workflow's run has started. */
export interface AskPeople {
  readonly list: MemberInfo[];
  here(): MemberInfo[];
  get(mid: string): MemberInfo | undefined;
  state(mid: string): MemberState | undefined;
  name(mid: string): string;
}

/** What an AI's program waits for: the menu read off its screen (null: a wait the screen does not show as a menu);
 *  answered: the person's click, shown until the screen moves on. */
interface AskState {
  prompt: CliPrompt | null;
  timer?: number;
  answered?: { text: string; sig: string; at: number };
  busy?: boolean;
  /** A no is being given in another view of its program: what shows on the way there and back is no question of its own. */
  steps?: boolean;
  /** Waiting as last drawn. */
  on?: boolean;
  hold?: number;
  /** The ticks the person set on a checkbox menu (by option index), kept while the same menu shows. */
  picks?: { sig: string; on: Set<number> };
  el?: HTMLElement;
  key?: string;
  notified?: string;
  /** What its screen told last (Grok). */
  told?: string;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A program that has not drawn a key by then (ms) has not taken it. */
const SLOWEST = 4000;
const UP = "\x1b[A", DOWN = "\x1b[B", ESC = "\x1b", CTRL_K = "\x0b", ALT_J = "\x1bj";
const SCAN_MS = 150;

export class Asks {
  private readonly asks = new Map<string, AskState>();
  private waitingWas = "";
  /** The cards changed: the chat puts them in place. */
  onDraw?: () => void;
  /** Who waits for the person changed (the tab's look), or a new question came (fresh: a system notification). */
  onWait?: (who: string[], fresh?: { mid: string; text: string }) => void;
  /** Words said with an answer that could not be typed in: its program shows another menu by now. */
  onWords?: (mid: string, text: string) => void;

  /** screen: the bottom screen of an AI's console; open: its console slides out. */
  constructor(private readonly id: string, private readonly api: FocusApi, private readonly members: AskPeople,
    private readonly screen: (mid: string) => string[], private readonly open: (mid: string) => void) {}

  dispose() { for (const s of this.asks.values()) { clearTimeout(s.timer); clearTimeout(s.hold); } this.asks.clear(); }

  private of(mid: string): AskState {
    let s = this.asks.get(mid);
    if (!s) { s = { prompt: null }; this.asks.set(mid, s); }
    return s;
  }
  private flag(mid: string) { return this.members.state(mid)?.state === "wait"; }

  /** Waits for the person: a menu on its screen, or its own signal. */
  waiting(mid: string) { const s = this.asks.get(mid); return !!s?.prompt || !!s?.steps || this.flag(mid); }

  /** The words it waits with. */
  question(mid: string): string | undefined { return this.waiting(mid) ? this.asks.get(mid)?.prompt?.title || this.members.state(mid)?.ask : undefined; }

  /** The AIs of the tab changed: whoever left asks nothing. */
  left() {
    const here = new Set(this.members.here().map((m) => m.id));
    for (const [mid, s] of this.asks) if (!here.has(mid)) { clearTimeout(s.timer); clearTimeout(s.hold); s.el?.remove(); this.asks.delete(mid); }
    this.tellWait();
  }

  /** Its screen changed: read a little later, at most every SCAN_MS. */
  scanSoon(mid: string) {
    const s = this.of(mid);
    if (s.timer !== undefined) return;
    s.timer = window.setTimeout(() => { s.timer = undefined; this.scan(mid); }, SCAN_MS);
  }

  private read(mid: string): CliPrompt | null {
    // Gemini and Grok say themselves when they wait; its sign-in and first run (the terms) are gone through in the console
    const st = this.members.state(mid);
    const kind = this.members.get(mid)?.kind, gemini = kind === "gemini";
    if ((gemini || kind === "grok") && (st?.state !== "wait" || st.byHand)) return null;
    try { const lines = this.screen(mid); if (kind === "grok") return parseGrokAsk(lines); return (gemini && parseHelperAsk(lines)) || parsePrompt(lines); } catch { return null; }
  }

  /** The menu read again; the card, the list of AIs and the tab follow it. */
  scan(mid: string) {
    if (!this.members.here().some((m) => m.id === mid)) return;
    const s = this.of(mid);
    if (this.members.get(mid)?.kind === "grok") this.tellScreen(mid, s);
    if (s.steps) return;
    const was = s.prompt?.sig ?? "";
    s.prompt = this.read(mid);
    const now = s.prompt?.sig ?? "", on = this.waiting(mid);
    if (was === now && s.on === on && !s.answered) {
      if (s.prompt && s.el && !s.busy) this.markCursor(s);
      return;
    }
    s.on = on;
    this.onDraw?.();
    this.tellWait(mid);
  }

  /** What only the screen of a Grok tells, for main. */
  private tellScreen(mid: string, s: AskState) {
    const now = grokScreen(this.screen(mid)), told = JSON.stringify(now);
    if (told === s.told) return;
    s.told = told;
    this.api.grokScreen(this.id, mid, now);
  }

  /** The tab hears who waits; a new question (not one already told) goes out once as a notification. */
  private tellWait(mid?: string) {
    const who = this.members.here().map((m) => m.id).filter((x) => this.waiting(x));
    const key = who.join(",");
    let fresh: { mid: string; text: string } | undefined;
    // once per question: the wait's first sign, then only a different menu after one already told ("*": told by its own
    // signal before its menu was read)
    if (mid !== undefined) {
      const s = this.of(mid);
      if (this.waiting(mid)) {
        const q = s.prompt?.sig;
        if (s.notified === undefined || (q && s.notified !== "*" && s.notified !== q)) {
          fresh = { mid, text: s.prompt?.title || (this.members.state(mid)?.ask ?? "") };
        }
        s.notified = q ?? (s.notified || "*");
      } else s.notified = undefined;
    }
    // Focus types the person's words into a working AI at once, but never into a menu on its screen
    if (key !== this.waitingWas) this.api.membersWaiting(this.id, who);
    if (key === this.waitingWas && !fresh) return;
    this.waitingWas = key;
    this.onWait?.(who, fresh);
  }

  /** The card of an agent that waits (or was just answered); null when it does not wait. Built anew only when the
   *  question changes, so a word being typed into its field stays. */
  card(a: string): HTMLElement | null {
    const s = this.of(a), p = s.prompt, now = Date.now();
    // after a click: "answered: …" until the screen moves on (at least a moment; back to the card if nothing moved)
    if (s.answered) {
      const same = p?.sig === s.answered.sig;
      if (s.steps || (same && now - s.answered.at < 4000) || now - s.answered.at < 1200) {
        const key = `ans:${s.answered.at}`;
        if (s.key !== key) {
          s.el?.remove();
          s.el = h("div", `ask-card ${this.cls(a)} answered`);
          s.el.append(h("div", "ask-head", t("ask.answered", { what: s.answered.text })));
          s.key = key;
        }
        clearTimeout(s.hold);
        s.hold = window.setTimeout(() => this.onDraw?.(), Math.max(200, (same ? 4050 : 1250) - (now - s.answered.at)));
        return s.el ?? null;
      }
      s.answered = undefined;
    }
    if (!this.waiting(a)) { s.el?.remove(); s.el = undefined; s.key = undefined; return null; }
    const key = p ? `p:${p.sig}` : `w:${this.members.state(a)?.ask ?? ""}`;
    if (s.key === key && s.el) return s.el;
    s.el?.remove();
    s.key = key;
    s.el = p ? this.promptCard(a, p) : this.plainCard(a);
    return s.el;
  }

  /** A wait the screen does not show as a menu: it says so and opens the console. */
  private plainCard(a: string): HTMLElement {
    const el = h("div", `ask-card ${this.cls(a)}`);
    el.append(this.askHead(a));
    const ask = this.members.state(a)?.ask;
    if (ask) el.append(h("div", "ask-q", ask));
    el.append(h("div", "ask-note", t("ask.inTerm")));
    const open = h("button", "ask-opt", t("ask.open"));
    open.addEventListener("click", () => this.open(a));
    const row = h("div", "ask-opts");
    row.append(open);
    el.append(row);
    return el;
  }

  private cls(a: string) { const m = this.members.get(a); return m ? familyClass(m) : ""; }

  private askHead(a: string): HTMLElement {
    const head = h("div", "ask-head");
    const who = h("b");
    who.append(whoLine(t("chat.waitsYou", { who: this.members.name(a) }), this.members.list));
    head.append(h("span", "ask-dot"), who);
    const term = h("button", "ask-term", t("ask.term"));
    term.title = t("ask.termTip");
    term.addEventListener("click", () => this.open(a));
    head.append(term);
    return head;
  }

  /** The menu as the CLI shows it: the question, what it is about, its options as buttons (checkboxes and "Done" for
   *  several), a field for words when an option takes them. */
  private promptCard(a: string, p: CliPrompt): HTMLElement {
    const s = this.of(a);
    const el = h("div", `ask-card ${this.cls(a)}`);
    el.append(this.askHead(a));
    if (p.title) el.append(h("div", "ask-q", p.title));
    if (p.about.trim()) {
      const pre = h("pre", "ask-about", p.about);
      el.append(pre);
      if (p.about.split("\n").length > 6 || p.about.length > 420) {
        pre.classList.add("cut");
        const more = h("button", "ask-more", t("ask.more"));
        more.addEventListener("click", () => { const cut = pre.classList.toggle("cut"); more.textContent = t(cut ? "ask.more" : "ask.less"); });
        el.append(more);
      }
    }
    const opts = h("div", "ask-opts" + (p.multi ? " multi" : ""));
    const wordsFor = p.options.find((o) => o.free && !o.no) ?? p.options.find((o) => o.free) ?? p.options.find((o) => o.no);
    if (p.multi) {
      if (s.picks?.sig !== p.sig) s.picks = { sig: p.sig, on: new Set(p.options.filter((o) => o.checked).map((o) => o.index)) };
      const picks = s.picks;
      for (const o of p.options.filter((x) => x.checked !== undefined)) {
        const lab = h("label", "ask-check");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = picks.on.has(o.index);
        box.addEventListener("change", () => { if (box.checked) picks.on.add(o.index); else picks.on.delete(o.index); });
        lab.append(box, h("span", "", o.label));
        if (o.hint) lab.title = o.hint;
        opts.append(lab);
      }
      const done = h("button", "ask-opt def", t("ask.done"));
      done.addEventListener("click", () => void this.answerMulti(a, p, words()));
      opts.append(done);
    } else {
      for (const o of p.options) {
        const b = h("button", "ask-opt" + (o.index === p.cursor ? " def" : ""), o.label);
        b.dataset.i = String(o.index);
        if (o.hint) b.title = o.hint;
        b.addEventListener("click", () => {
          if (o === wordsFor && o.free && !o.no && !words()) { field?.focus(); return; } // "Type something": the words first
          void this.answer(a, p, o, o === wordsFor ? words() : "");
        });
        opts.append(b);
      }
      // whether to trust the tab's folder: a yes for all of them, so that it is not asked in every new tab
      const yes = /trust\s+(this|the)\s+(folder|files|contents|directory)/i.test(`${p.title}\n${p.about}`) ? p.options.find((o) => /\btrust\b/i.test(o.label) && !o.no) : undefined;
      if (yes) {
        const all = h("button", "ask-opt", t("ask.trustAll"));
        all.title = t("ask.trustAllTip");
        all.addEventListener("click", () => { void this.api.trustTabsSet(true); void this.answer(a, p, yes, ""); });
        opts.append(all);
      }
    }
    el.append(opts);
    // words: for "Type something", or a "No" that goes on with what to do instead
    let field: HTMLInputElement | undefined;
    const words = () => field?.value.trim() ?? "";
    if (wordsFor) {
      const row = h("div", "ask-words");
      field = document.createElement("input");
      field.type = "text";
      field.placeholder = t(wordsFor.no ? "ask.instead" : "ask.own");
      const go = h("button", "ask-opt", t(wordsFor.no ? "ask.noSay" : "chat.send"));
      const send = () => { if (words()) void (p.multi ? this.answerMulti(a, p, words()) : this.answer(a, p, wordsFor, words())); };
      go.addEventListener("click", send);
      field.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); send(); } });
      row.append(field, go);
      el.append(row);
    }
    if (p.footer) el.append(h("div", "ask-foot", p.footer));
    return el;
  }

  /** The CLI's cursor moved (the person used the console): the card's default follows it. */
  private markCursor(s: AskState) {
    const c = s.prompt?.cursor;
    for (const b of Array.from(s.el?.querySelectorAll<HTMLElement>(".ask-opt[data-i]") ?? [])) b.classList.toggle("def", Number(b.dataset.i) === c);
  }

  private keys(a: string, d: string) { this.api.memberInput(this.id, a, d); }

  /** The same menu is still on the screen (a click on a card the CLI has already left does nothing). */
  private stillShown(a: string, p: CliPrompt): CliPrompt | null {
    const now = this.read(a);
    return now && now.sig === p.sig ? now : null;
  }

  /** The cursor onto an option with the arrow keys, each next one only once the screen shows what the last one did: a key
   *  sent again to a program that is slow to draw moves past the option, and Enter takes the one beside it. */
  private async moveTo(a: string, p: CliPrompt, i: number): Promise<boolean> {
    for (let left = 40; left; left--) {
      const at = this.stillShown(a, p)?.cursor;
      if (at === undefined) return false;
      if (at === i) return true;
      this.keys(a, i > at ? DOWN : UP);
      for (let ms = 0; this.stillShown(a, p)?.cursor === at; ms += 40) { if (ms > SLOWEST) return false; await sleep(40); }
    }
    return false;
  }

  /** Words typed into the agent's input as a paste, then Enter. */
  private async typeWords(a: string, text: string) {
    this.keys(a, `\x1b[200~${text}\x1b[201~`);
    await sleep(150);
    this.keys(a, "\r");
  }

  /** One option clicked: its own key as the CLI shows it (Codex: "(y)", "(p)", "(esc)"; else its number; an unnumbered
   *  menu: the arrows and Enter). Words go along: into "Type something" itself, or after a "No" as the next message. */
  private async answer(a: string, p: CliPrompt, o: PromptOption, text: string) {
    const s = this.of(a);
    if (s.busy) return;
    const now = this.stillShown(a, p);
    if (!now) { this.scan(a); return; }
    s.busy = true;
    // the option could not be reached: the person answers in the console, their words come back to them
    const failed = () => { s.answered = undefined; this.open(a); if (text) this.onWords?.(a, text); };
    try {
      s.answered = { text: o.label + (text ? ` — ${text}` : ""), sig: p.sig, at: Date.now() };
      this.onDraw?.();
      if (o.free && !o.no && text) { // the option is a text field of the menu: go onto it and type
        if (await this.moveTo(a, now, o.index)) { await sleep(150); await this.typeWords(a, text); } else failed();
        return;
      }
      const k = o.key && this.members.get(a)?.kind === "codex" ? (o.key === "esc" ? "\x1b" : /^[a-z]$/.test(o.key) ? o.key : "") : "";
      if (now.helper !== undefined && o.no) { if (!(await this.helperNo(a, s, now))) { failed(); return; } }
      else if (now.helper !== undefined) this.keys(a, CTRL_K);
      else if (k) this.keys(a, k);
      else if (o.num !== undefined && o.num <= 9) this.keys(a, String(o.num));
      else if (await this.moveTo(a, now, o.index)) this.keys(a, "\r");
      else { failed(); return; }
      if (!text) return;
      // after a no: what to do instead, as its next message - never into a menu (the words and Enter would pick in it)
      await sleep(900);
      for (let i = 0; i < 8 && this.read(a); i++) await sleep(250);
      if (this.read(a)) this.onWords?.(a, text); else await this.typeWords(a, text);
    } finally {
      s.busy = s.steps = false;
      window.setTimeout(() => this.scan(a), 300);
    }
  }

  /** A no to a helper of Gemini: its view is opened, the same request found there and refused, and the main screen comes
   *  back. false: the screens did not follow; the person goes on in the console. */
  private async helperNo(a: string, s: AskState, p: CliPrompt): Promise<boolean> {
    const view = () => helperView(this.screen(a));
    const until = async (ok: () => boolean) => { for (let i = 0; i < 25 && !ok(); i++) await sleep(100); return ok(); };
    s.steps = true;
    this.keys(a, ALT_J);
    let done = await until(() => sameAsk(view(), p));
    if (done) {
      this.keys(a, "2");
      done = await until(() => { const v = view(); return !!v && !v.asks; });
    }
    if (view()) this.keys(a, ESC); // only from the helper's view: on the main screen Esc stops the turn
    return (await until(() => !view())) && done;
  }

  /** Checkboxes: each one to change gets the cursor and Space (Enter when Space did not tick it), each checked on the
   *  screen; then its "Submit" option. Anything the screen does not confirm: the console opens for the rest. */
  private async answerMulti(a: string, p: CliPrompt, text: string) {
    const s = this.of(a), picks = s.picks;
    if (s.busy || !picks || !this.stillShown(a, p)) { this.scan(a); return; }
    s.busy = true;
    let ok = true;
    try {
      for (const o of p.options.filter((x) => x.checked !== undefined)) {
        const want = picks.on.has(o.index), cur = this.stillShown(a, p)?.options[o.index]?.checked;
        if (cur === undefined) { ok = false; break; }
        if (cur === want) continue;
        if (!(await this.moveTo(a, p, o.index))) { ok = false; break; }
        let flipped = false;
        for (const key of [" ", "\r"]) {
          this.keys(a, key);
          await sleep(260);
          if (this.stillShown(a, p)?.options[o.index]?.checked === want) { flipped = true; break; }
        }
        if (!flipped) { ok = false; break; }
      }
      const free = p.options.find((x) => x.free);
      if (ok && text && free) {
        ok = await this.moveTo(a, p, free.index);
        if (ok) { this.keys(a, `\x1b[200~${text}\x1b[201~`); await sleep(200); }
      }
      const submit = p.options.find((x) => x.submit);
      if (ok && submit && (await this.moveTo(a, p, submit.index))) {
        s.answered = { text: p.options.filter((o) => picks.on.has(o.index)).map((o) => o.label).join(", ") || t("ask.none"), sig: p.sig, at: Date.now() };
        this.keys(a, "\r");
      } else ok = false;
    } finally {
      s.busy = false;
      if (!ok) this.open(a); // the rest by hand, in the console
      window.setTimeout(() => this.scan(a), 300);
    }
  }

}
