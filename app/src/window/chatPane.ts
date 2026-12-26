// The chat of a tab: the person and all its AIs in one talk, with the list of the AIs above it (members.ts). Focus (main)
// keeps the chat and what each AI has read of it; the person's message wakes every AI, an AI's one only those it names.
// An AI's message has its name in its family's oval and its own shade of the background; Focus's own words are quiet
// lines. A question an AI's program asks in its console stands here as a card (asks.ts). The input takes images, files,
// audio and video, "@" for files and AIs, and "/" commands, which go to that AI's console.
import type { ChatMedia, ChatMsg, FocusApi } from "../bridge.js";
import type { MemberInfo } from "../tabTypes.js";
import { CLOCK } from "./alarmRow.js";
import type { Alarms } from "./alarms.js";
import { AskBar, type Move, openQuestions } from "./askBar.js";
import type { Asks } from "./asks.js";
import type { BoardRef, BoardFrame } from "./boardFrame.js";
import { cfg } from "./boot.js";
import { firstSteps } from "./firstSteps.js";
import { t } from "./i18n.js";
import { familyClass, fullName, HELPERS, type Members } from "./members.js";
import { whoEl, whoLine } from "./llmIcons.js";
import { Suggest, afterName } from "./suggest.js";
import { toWav, probe, grabFrames, IMAGE_FILE, MEDIA_FILE, MAX_AUDIO_SEC, MAX_BYTES, MAX_VIDEO_SEC } from "./clips.js";
import { drag, h, named } from "./helpers.js";
import { fitText, VoiceInput } from "./voiceInput.js";

const CLIP = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 7.5 8 13a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3L6.4 11.2a1.2 1.2 0 0 1-1.7-1.7L10 4.2"/></svg>';
const COPY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.6"/><path d="M10.5 3.2V3A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.3"/></svg>';
const CHECK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8.5 3 3 7-7"/></svg>';
/** New messages and the typing bubbles move this way: quick start, soft landing. */
const EASE = "cubic-bezier(.2,.8,.2,1)";
/** By then every such movement is over, or is ended. */
const MOVE_MS = 700;
const DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v13.5M6 12.8l6 6 6-6"/></svg>';
const UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5.5M6 11.2l6-6 6 6"/></svg>';
/** The arrow is there from so many points above the chat's end; its glide lasts so long at most. */
const DOWN_FROM = 160, GLIDE_MS = 700;
/** A question counts as seen with so many points of it in the view. */
const SEEN = 40;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5);
/** A local image file as an address the page may show (file: is allowed for images). */
const fileUrl = (p: string) => "file:///" + encodeURI(p.replace(/\\/g, "/").replace(/^\/+/, "")).replace(/#/g, "%23").replace(/\?/g, "%3F");
/** The largest a chat picture shows (.chat-imgs img in styles/chat.css) and a video (.chat-media video): each cell gets its
 *  final size from the picture's known size before anything loads, so nothing moves as pictures come and go. */
const IMG_W = 180, IMG_H = 130, VIDEO_H = 220;
/** The input dragged by the line above it: the least height, and the most as a share of the window (as in chat.css). */
const INPUT_MIN = 40, INPUT_SHARE = 0.6;
/** Messages drawn when the chat opens, how many more each time the view nears an end of them, and the most at once: with
 *  a long chat drawn whole every frame of the window takes many times longer. */
const FIRST_MSGS = 150, MORE_MSGS = 100, MOST_MSGS = 300;
/** Pictures within this of the view (the list's height: two and a half screens up and down) have their thumbnails;
 *  farther ones drop them, so their decoded pixels can go. */
const IMG_MARGIN = "250% 0px 250% 0px";
/** Chat image -> its thumbnail's path (asked of Focus once per run). */
const thumbFor = new Map<string, Promise<string>>();
/** A reference to board items in a message: [board: <what> #id #id] - "board" as the language of the chat had it then
 *  (board.refWord: both words are here), <what> for the person (kind and text), the ids for the agents and for the chip. */
const REF = /\[(?:board|доска): ([^[\]#\n]*?)((?:[\s,]*#[\w-]+)+)\s*\]/gi; // i18n-ignore: the word in both languages
/** A board item's kind as a reference names it. */
const REF_KIND: Record<string, string> = { image: "board.refImage", card: "board.refCard", note: "board.refNote", text: "board.refText",
  frame: "board.refFrame", magicframe: "board.refFrame", arrow: "board.refArrow", line: "board.refLine", rectangle: "board.refShape",
  diamond: "board.refShape", ellipse: "board.refShape", freedraw: "board.refDrawing" };
/** A text for a reference: one line, without the reference's own marks ([ ] # « »), at most 40 characters. */
const refText = (s: string) => {
  const x = s.replace(/[[\]#«»\s]+/g, " ").trim();
  return x.length > 40 ? `${x.slice(0, 39).trimEnd()}…` : x;
};
/** The chip's mark: a small board. */
const BOARD = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="2" width="13" height="9.5" rx="1.5"/><path d="M4.5 8.5 7 6l2 2 2.5-2.5M6 14.5l2-3 2 3"/></svg>';

export class ChatPane {
  readonly root = h("section", "chat-pane");
  private readonly list = h("div", "chat-list");
  /** The AIs' "typing…" bubbles and question cards: always the list's last child. */
  private readonly typing = h("div", "chat-working");
  private readonly bubbles = new Map<string, HTMLElement>();
  /** The same for its helpers. */
  private readonly helperBubbles = new Map<string, HTMLElement>();
  /** Until when an AI's bubble stays hidden: its message just came. */
  private readonly typingHold = new Map<string, number>();
  private readonly replyBar = h("div", "chat-reply");
  /** The oldest question without an answer that went out of the view: it stays there until it is answered or put aside. */
  private readonly askBar = new AskBar({
    go: (m) => this.flash(m.n),
    answer: (m) => { const who = this.members.get(m.from); if (who) { this.address(who); this.answering = m; } },
    room: (change, by) => this.makeRoom(change, by),
    aside: (m) => { m.aside = true; this.api.chatAside(this.id, m.n); this.drawAsks(); this.onAsked?.(); },
  });
  private open: ChatMsg[] = [];
  /** The question the bar's "Reply" was pressed for: the message goes as a reply to it. */
  private answering?: ChatMsg;
  private askFrame = 0;
  private readonly input = h("textarea", "chat-input") as HTMLTextAreaElement;
  private readonly suggest: Suggest;
  private readonly voice: VoiceInput;
  private readonly thumbs = h("div", "chat-thumbs");
  /** A word about an attachment that was not taken (too long, too big, unreadable), above the input for a while. */
  private readonly note = h("div", "chat-note");
  private noteTimer?: number;
  /** Images and clips waiting in the input: saved files, sent with the next message. */
  private pending: { path: string; el: HTMLElement; media?: ChatMedia }[] = [];
  /** Clips still being prepared (frames, sound): the message waits for them. */
  private preparing = new Set<Promise<unknown>>();
  /** The messages drawn: a part of the chat around the view, all[shown] to all[till - 1] (its end, when the chat opens). */
  private readonly msgs = new Map<number, { m: ChatMsg; el: HTMLElement }>();
  /** The whole chat in order, and by number. */
  private all: ChatMsg[] = [];
  private readonly byN = new Map<number, ChatMsg>();
  private shown = 0;
  private till = 0;
  /** Where the view was scrolled to last; Infinity once the list itself was drawn or scrolled by the program, so that this
   *  is never taken for the person's own leap to the bottom. */
  private lastTop = Infinity;
  /** Loads and drops the pictures' thumbnails as they come near the view and go far from it. */
  private readonly pics: IntersectionObserver;
  /** The view stood at the chat's end when it was last scrolled. */
  private ended = true;
  private readonly sized: ResizeObserver;
  /** Down to the chat's end: a drop over the list's lower edge while the view is away from it. */
  private readonly down = named(h("button", "chat-down"), t("chat.toEnd"));
  private replyTo?: number;
  /** The person's place in their own earlier messages (Up and Down in the input), and what was typed before that. */
  private back = 0;
  private typed = "";
  /** The input's text changed (drafts are kept). */
  onChange?: () => void;
  /** An AI asks the person in the chat, or was answered; fresh: such a message just came. */
  onAsked?: (fresh?: ChatMsg) => void;
  /** A click on a reference to board items: the board has to be on the page. */
  onBoard?: () => void;
  /** The input was dragged to another height; none: the usual one again. */
  onHeight?: (px?: number) => void;
  /** A command for an AI's console. */
  onCommand?: (mid: string, text: string) => void;

  /** top: what stands above the messages (the list of AIs, notices). */
  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: FocusApi,
    private readonly members: Members, private readonly asks: Asks, private readonly alarms: Alarms, private readonly board: BoardFrame, top: HTMLElement[]) {
    this.suggest = new Suggest(this.input, {
      files: () => api.listFiles(id), commands: () => api.listSlash(id), names: () => members.here().map((m) => ({ name: fullName(m), show: whoEl(m) })),
    }, () => this.onChange?.());
    const box = h("div", "chat-compose");
    const send = named(h("button", "dlg-primary chat-send"), t("chat.send"));
    send.innerHTML = UP;
    this.input.placeholder = t("chat.placeholder");
    this.input.rows = 4;
    // the paperclip: files from a file dialog
    const clip = h("button", "chat-clip");
    clip.innerHTML = CLIP;
    clip.title = t("chat.attach");
    const pick = document.createElement("input");
    pick.type = "file"; pick.multiple = true; pick.hidden = true;
    clip.addEventListener("click", () => pick.click());
    pick.addEventListener("change", () => { void this.addFiles(Array.from(pick.files ?? [])); pick.value = ""; this.input.focus(); });
    // the input takes the whole width; the paperclip, the accounts' limits, the microphone and Send go under it
    const bar = h("div", "chat-compose-bar"), go = h("div", "chat-go");
    this.voice = new VoiceInput(api, box, this.input, (text) => this.typeIn(text), (text) => this.say(text));
    go.append(this.voice.button, send);
    bar.append(clip, pick, members.limitsBox, go);
    // the line above the input is dragged: a higher input; a double click gives it its usual height back
    const grip = h("div", "chat-grip");
    grip.addEventListener("mousedown", (e) => {
      const y0 = e.clientY, h0 = this.input.offsetHeight;
      let moved = false;
      drag(e, (ev) => { moved = true; this.inputHeight = Math.max(INPUT_MIN, Math.min(innerHeight * INPUT_SHARE, h0 + y0 - ev.clientY)); },
        () => { if (moved) this.onHeight?.(this.input.offsetHeight); });
    });
    grip.addEventListener("dblclick", () => { this.inputHeight = undefined; this.onHeight?.(); });
    box.append(grip, this.suggest.popup, this.input, this.voice.ghost.root, this.voice.strip, bar);
    this.typing.hidden = true;
    this.list.append(this.typing);
    this.replyBar.hidden = true;
    this.thumbs.hidden = true;
    this.note.hidden = true;
    this.down.innerHTML = `<span class="chat-drop">${DOWN}</span>`;
    this.down.addEventListener("click", () => this.glideEnd());
    const over = h("div", "chat-over");
    over.append(this.down);
    this.root.append(...top, this.list, over, this.askBar.root, this.replyBar, this.thumbs, this.note, box);
    // files: pasted into the input or dropped anywhere on the tab
    this.input.addEventListener("paste", (e) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      void this.addFiles(files);
    });
    send.addEventListener("click", () => void this.send());
    this.input.addEventListener("input", () => { this.back = 0; this.onChange?.(); });
    this.input.addEventListener("keydown", (e) => this.key(e));
    this.pics = new IntersectionObserver((es) => { for (const e of es) this.picture(e.target as HTMLImageElement, e.isIntersecting); },
      { root: this.list, rootMargin: IMG_MARGIN });
    this.list.addEventListener("scroll", () => {
      const l = this.list, by = l.scrollTop - this.lastTop;
      this.lastTop = l.scrollTop;
      this.ended = this.atEnd();
      // thrown to the bottom of what is drawn (the scrollbar's thumb): the chat's end is meant
      if (by > l.clientHeight * 2 && this.till < this.all.length && this.below() < 40) { this.drawEnd(); this.scrollEnd(); } else this.fill();
      this.showDown();
      if (this.open.length && !this.askBar.shown) this.asksSoon();
    }, { passive: true });
    this.list.addEventListener("wheel", () => { this.gliding = false; }, { passive: true });
    // the chat's half made narrower or wider (a frame opens, the border is dragged): a view at the end stays at the end
    this.sized = new ResizeObserver(() => { if (this.ended) this.scrollEnd(); this.showDown(); });
    this.sized.observe(this.list);
    void api.chatGet(id).then((all) => {
      // a message that came meanwhile is newer than the loaded copy
      for (const m of this.all) all = [...all.filter((x) => x.n !== m.n), m];
      this.drop(this.shown, this.till);
      this.shown = this.till = 0;
      this.all = all.sort((a, b) => a.n - b.n);
      this.byN.clear();
      for (const m of this.all) this.byN.set(m.n, m);
      this.drawEnd();
      this.empty();
      this.scrollEnd();
      this.fill();
      this.onAsked?.();
      this.asksSoon();
    });
  }

  get value() { return this.input.value; }
  set value(v: string) { this.input.value = v; }
  focus() { this.input.focus(); }
  /** In pixels; none: the usual one, of four lines. */
  set inputHeight(px: number | undefined) { this.input.style.height = px ? `${Math.round(px)}px` : ""; }
  dispose() { this.voice.dispose(); clearTimeout(this.noteTimer); cancelAnimationFrame(this.askFrame); this.pics.disconnect(); this.sized.disconnect(); }
  /** The tab looks at another folder: "@" and "/" offer what is there. */
  folderChanged() { this.suggest.forget(); }

  /** Text at the caret (a view's question). */
  insert(text: string) {
    const el = this.input, a = el.selectionStart ?? el.value.length;
    el.focus();
    el.setRangeText(text, a, el.selectionEnd ?? a, "end");
    this.onChange?.();
  }

  /** What was said, at the cursor as if it were typed: Ctrl+Z takes it back. */
  private typeIn(text: string) {
    const el = this.input, a = el.selectionStart, b = el.selectionEnd;
    const s = fitText(el.value.slice(0, a), text, el.value.slice(b));
    el.focus();
    el.setSelectionRange(a, b);
    if (!document.execCommand("insertText", false, s)) this.insert(s);
  }

  /** An AI addressed: its name goes to the start of the text, after the names already there. */
  address(m: MemberInfo) {
    const el = this.input, name = fullName(m), { names, at } = this.calls(el.value);
    if (names.includes(name)) { el.focus(); return; }
    el.setRangeText(`${name}, `, at, at, el.value.length > at ? "preserve" : "end");
    el.focus();
    this.onChange?.();
  }

  /** The names a text begins with, and where they end. */
  private calls(text: string): { names: string[]; at: number } {
    const all = this.members.here().map(fullName), names: string[] = [];
    let at = 0;
    for (let n = afterName(text, all); n.name; n = afterName(text.slice(at), all)) { names.push(n.name); at += n.at; }
    return { names, at };
  }

  private who(from: string): string { return from === "user" ? t("chat.you") : from === "focus" ? "Focus" : this.members.name(from); }

  private questions(): ChatMsg[] { return openQuestions(this.all, this.byN, this.members.here().map((m) => m.id)); }
  /** The AIs whose question in the chat is not answered yet. */
  asking(): string[] { return [...new Set(this.questions().map((m) => m.from))]; }
  /** The words of an AI's latest question that has no answer yet. */
  question(mid: string): string | undefined { return this.questions().filter((m) => m.from === mid).at(-1)?.text; }
  /** What waits for an answer is marked in the list; the bar shows one of them, once it is out of the view. */
  private drawAsks() {
    this.open = this.questions();
    const open = new Set(this.open.map((m) => m.n)), view = this.list.getBoundingClientRect();
    for (const { m, el } of this.msgs.values()) if (m.ask) el.classList.toggle("asking", open.has(m.n));
    if (!view.height) return; // the tab is not shown
    const seen = (m: ChatMsg) => {
      const r = this.msgs.get(m.n)?.el.getBoundingClientRect();
      return !!r && Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top) >= Math.min(SEEN, r.height);
    };
    const now = this.askBar.shown, m = this.open.find((x) => x.n === now?.n) ?? this.open.find((x) => !seen(x));
    this.askBar.show(m, m && this.members.get(m.from));
  }
  /** The same once the list has its new place. */
  private asksSoon() { cancelAnimationFrame(this.askFrame); this.askFrame = requestAnimationFrame(() => this.drawAsks()); }
  /** The latest images the person sent here, the newest last. */
  sentImages(n: number): string[] {
    const out: string[] = [];
    for (let i = this.all.length - 1; i >= 0 && out.length < n; i--) if (this.all[i].from === "user") out.unshift(...(this.all[i].images ?? []));
    return n > 0 ? out.slice(-n) : [];
  }

  /** A message came (new, or its like changed). A new one glides in: the list slides up and the bubble fades in,
   *  rising a little (the history shown at the start comes without it). */
  message(m: ChatMsg) {
    const atEnd = this.atEnd(), fresh = !this.byN.has(m.n);
    this.byN.set(m.n, m);
    if (fresh) this.all.push(m); else this.all[this.all.findIndex((x) => x.n === m.n)] = m;
    if (!fresh && !this.msgs.has(m.n)) return; // a like on a message not drawn now: it is drawn with it
    let before: Map<Element, number> | undefined, el: HTMLElement | undefined;
    if (!fresh) this.put(m);
    else if (this.till === this.all.length - 1) {
      if (atEnd && !still() && this.list.offsetParent) before = this.snap(); // from far above the end nothing slides: it is a leap
      el = this.put(m);
      this.till++;
    } else if (m.from === "user") this.drawEnd(); // sent while reading far above; another's waits below, drawn when the view comes to it
    this.empty();
    if (fresh && m.from !== "user" && m.from !== "focus") { // its message takes the place of its "typing…" bubble for a moment
      this.typingHold.set(m.from, Date.now() + 3500);
      setTimeout(() => this.drawTyping(), 3600);
    }
    this.drawTyping();
    if (atEnd || m.from === "user") this.scrollEnd();
    this.thin(true); // (a view above the end keeps its place)
    if (before && el) this.glide(before, el);
    if (fresh && (m.ask || m.from === "user")) this.onAsked?.(m.ask && m.from !== "user" ? m : undefined);
  }

  /** Where the list's last items are on screen (before a change); one that is hidden is nowhere. */
  private snap(): Map<Element, number> {
    const out = new Map<Element, number>();
    for (const k of Array.from(this.list.children).slice(-30)) if (k.getClientRects().length) out.set(k, k.getBoundingClientRect().top);
    return out;
  }

  /** After a change: what moved slides from its old place to the new one; the new bubble fades in rising. What is hidden
   *  before or after it (the typing bubbles, for a moment) does not slide: its way would be the whole height of the list. */
  private glide(before: Map<Element, number>, el: HTMLElement) {
    const o = { duration: 280, easing: EASE };
    const view = this.list.getBoundingClientRect();
    for (const [k, top] of before) {
      if (k === el || !k.getClientRects().length) continue;
      const now = k.getBoundingClientRect();
      const d = top - now.top;
      if (Math.abs(d) < 0.5 || now.bottom + Math.abs(d) < view.top || now.top - Math.abs(d) > view.bottom) continue;
      this.move(k, [{ transform: `translateY(${d}px)` }, { transform: "none" }], o);
    }
    this.move(el, [{ opacity: 0, transform: "translateY(14px) scale(.98)" }, { opacity: 1, transform: "none" }],
      { ...o, duration: 300, delay: 30, fill: "backwards" });
  }
  /** The list made lower or higher: what that moves on the screen slides to its new place, on top of a movement it is in. */
  private makeRoom(change: () => void, by: Move) {
    const before = this.list.offsetParent ? this.snap() : new Map<Element, number>(), arrow = this.down.getBoundingClientRect().top;
    change();
    if (this.ended) this.scrollEnd();
    if (this.down.classList.contains("on")) before.set(this.down, arrow);
    const view = this.list.getBoundingClientRect();
    for (const [k, top] of before) {
      const now = k.getBoundingClientRect(), d = top - now.top;
      if (Math.abs(d) >= 0.5 && Math.max(now.bottom, now.bottom + d) > view.top) this.move(k, [{ transform: `translateY(${d}px)` }, { transform: "translateY(0)" }], { duration: by.ms, easing: by.easing, composite: "add" });
    }
  }
  /** Moves for a moment and no longer: a movement held back in a busy window would leave a thing unseen or out of its place. */
  private move(el: Element, frames: Keyframe[], o: KeyframeAnimationOptions) {
    const a = el.animate(frames, o);
    setTimeout(() => a.cancel(), MOVE_MS);
  }

  /** The tab's alarms are others now: the cards of the missed ones, and "Take off" at an AI's that is there. */
  alarmsChanged() {
    for (const { m, el } of [...this.msgs.values()]) if (m.alarm && m.from === "focus" && !!el.querySelector(".chat-takeoff") !== !!this.alarms.get(m.alarm)?.by) this.put(m);
    this.drawTyping();
  }

  /** At the end of the list the cards of the missed alarms, then one per AI: its question's card, or "… is typing" in its colours while it works, or that its
   *  helpers work while it is free itself. A message of it that just came hides its bubble for a moment (the message took its place). */
  drawTyping() {
    const atEnd = this.atEnd(), now = Date.now(), want = this.alarms.cards();
    for (const m of this.members.here()) {
      const card = this.asks.card(m.id);
      if (card) { want.push(card); continue; }
      if (!this.members.busy(m.id)) { const n = this.members.helpers(m.id); if (n) want.push(this.helpersBubble(m, n)); continue; }
      if (now < (this.typingHold.get(m.id) ?? 0)) continue;
      let b = this.bubbles.get(m.id);
      if (!b) {
        b = h("div", `chat-worker ${familyClass(m)}`);
        const says = h("span");
        says.append(whoLine(t("chat.typing", { who: fullName(m) }), [m]));
        b.append(says, this.dots(), this.stopOf(m, t("chat.stopTip", { who: fullName(m) })));
        this.bubbles.set(m.id, b);
      }
      want.push(b);
    }
    // only what differs is touched: a word being typed into a card's field stays
    let changed = false;
    want.forEach((e, i) => { if (this.typing.children[i] !== e) { this.typing.insertBefore(e, this.typing.children[i] ?? null); changed = true; } });
    while (this.typing.childElementCount > want.length) { this.typing.lastElementChild!.remove(); changed = true; }
    this.typing.hidden = !want.length;
    if (changed && atEnd) this.scrollEnd();
    this.showDown();
    this.asksSoon();
  }

  private dots(): HTMLElement { const d = h("span", "chat-dots"); d.append(h("i"), h("i"), h("i")); return d; }
  private stopOf(m: MemberInfo, tip: string): HTMLElement {
    const stop = h("button", "chat-stop", t("chat.stop"));
    stop.title = tip;
    stop.addEventListener("click", (e) => { e.stopPropagation(); this.api.memberStop(this.id, m.id); });
    return stop;
  }
  /** "Agents of John are at work: 3", for an AI that is free itself. */
  private helpersBubble(m: MemberInfo, n: number): HTMLElement {
    let b = this.helperBubbles.get(m.id);
    if (!b) {
      b = h("div", `chat-worker helpers ${familyClass(m)}`);
      const team = h("i", "chat-team"), says = h("span");
      team.innerHTML = HELPERS;
      b.append(team, says, this.dots(), this.stopOf(m, t("chat.stopHelpers", { who: fullName(m) })));
      this.helperBubbles.set(m.id, b);
    }
    if (b.dataset.n !== String(n)) {
      b.dataset.n = String(n);
      b.children[1].replaceChildren(whoLine(t(n > 1 ? "chat.helpersWork" : "chat.helperWorks", { who: fullName(m), n }), [m]));
    }
    return b;
  }

  /** How much of what is drawn lies below the view. */
  private below() { return this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight; }
  private atEnd() { return this.till >= this.all.length && this.below() < 40; }

  private empty() {
    const none = !this.all.length;
    let hint = this.list.querySelector(".chat-empty");
    if (none && !hint) { hint = h("div", "chat-empty", t("chat.empty")); if (cfg.firstTime) hint.append(firstSteps(this.api)); this.list.insertBefore(hint, this.typing); }
    if (!none) hint?.remove();
  }

  /** More messages while the view is within two screens of either end of the drawn ones (or they do not fill it yet). */
  private fill() {
    const l = this.list, near = l.clientHeight * 2;
    if (!l.offsetParent) return;
    if (this.shown > 0 && l.scrollTop < near) this.older();
    else if (this.till < this.all.length && this.below() < near) this.newer();
    else return;
    requestAnimationFrame(() => this.fill());
  }

  private elAt(i: number) { return this.msgs.get(this.all[i]?.n)?.el; }
  private drop(from: number, to: number) {
    for (const m of this.all.slice(from, to)) {
      const el = this.msgs.get(m.n)?.el;
      if (el) { this.unwatch(el); el.remove(); }
      this.msgs.delete(m.n);
    }
  }
  /** all[from] to all[to - 1] drawn instead of what is. */
  private draw(from: number, to: number) {
    this.drop(this.shown, this.till);
    this.lastTop = Infinity;
    this.shown = Math.max(0, from);
    this.till = Math.min(this.all.length, to);
    for (const m of this.all.slice(this.shown, this.till)) this.put(m);
  }
  private drawEnd() { this.draw(this.all.length - FIRST_MSGS, this.all.length); }

  /** A change above the view without the view moving: `el` stays where it was on screen. Every cell has its final size
   *  already, so one correction holds (zero when the browser's scroll anchoring did it). */
  private hold(el: HTMLElement | undefined, change: () => void) {
    const top = el?.getBoundingClientRect().top ?? 0;
    change();
    if (!el) return;
    this.list.scrollTop += el.getBoundingClientRect().top - top;
    this.lastTop = Infinity;
  }

  /** The chunk before the drawn messages (back to all[upTo] when given). */
  private older(upTo = Infinity) {
    if (this.shown <= 0) return;
    const from = Math.max(0, Math.min(upTo, this.shown - MORE_MSGS)), first = this.elAt(this.shown);
    this.hold(first, () => { for (const m of this.all.slice(from, this.shown)) this.put(m, first); });
    this.shown = from;
    this.thin(false);
  }
  /** The chunk after them. */
  private newer() {
    const to = Math.min(this.all.length, this.till + MORE_MSGS);
    for (const m of this.all.slice(this.till, to)) this.put(m);
    this.till = to;
    this.thin(true);
  }

  /** Too many drawn: some at the top (or the bottom) go, but none within three screens of the view, and no clip that plays. */
  private thin(top: boolean) {
    if (this.till - this.shown <= MOST_MSGS) return;
    const view = this.list.getBoundingClientRect(), far = view.height * 3;
    const goes = (i: number) => {
      const el = this.elAt(i), r = el?.getBoundingClientRect();
      return !!el && !!r && (top ? r.bottom < view.top - far : r.top > view.bottom + far) &&
        !Array.from(el.querySelectorAll<HTMLMediaElement>("audio, video")).some((x) => !x.paused);
    };
    let i = top ? this.shown : this.till;
    for (let over = this.till - this.shown - (MOST_MSGS - MORE_MSGS); over > 0 && goes(top ? i : i - 1); over--) i += top ? 1 : -1;
    if (top) { this.hold(this.elAt(i), () => this.drop(this.shown, i)); this.shown = i; } else { this.drop(i, this.till); this.till = i; }
  }

  /** Message #n drawn, for a jump to it: with everything between when it is near, else with its own surroundings alone. */
  private reveal(n: number): HTMLElement | undefined {
    if (!this.msgs.has(n)) {
      const i = this.all.findIndex((m) => m.n === n);
      if (i >= 0 && i < this.shown && this.shown - i <= MORE_MSGS) this.older(i - 5); // a few before it for context
      else if (i >= 0) this.draw(i - MORE_MSGS / 2, i + MORE_MSGS);
    }
    return this.msgs.get(n)?.el;
  }

  /** A picture near the view gets its thumbnail; one far from it drops it (its box stays as it is). */
  private picture(img: HTMLImageElement, near: boolean) {
    const file = img.dataset.file ?? "";
    img.dataset.near = near ? "1" : "";
    if (!near) { img.removeAttribute("src"); return; }
    if (img.hasAttribute("src")) return;
    // a GIF moves: itself, its box known; so does an image whose thumbnail would not load
    let url = /\.gif$/i.test(file) || img.dataset.whole ? Promise.resolve(file) : thumbFor.get(file);
    if (!url) { url = this.api.chatThumb(file).catch(() => file); thumbFor.set(file, url); }
    void url.then((p) => { if (img.dataset.near && !img.hasAttribute("src")) img.src = fileUrl(p); });
  }

  private unwatch(el: HTMLElement) { for (const img of Array.from(el.querySelectorAll("img"))) this.pics.unobserve(img); }

  private put(m: ChatMsg, before?: Node): HTMLElement {
    const old = this.msgs.get(m.n);
    if (m.from === "focus") { // Focus's own word: a quiet line
      const line = h("div", "chat-msg from-focus");
      line.append(whoLine(m.text, this.members.list));
      line.title = hhmm(m.at);
      if (m.alarm) this.alarmLine(line, m.alarm);
      if (m.help) line.append(firstSteps(this.api, m.help));
      if (old) old.el.replaceWith(line); else this.list.insertBefore(line, before ?? this.typing);
      this.msgs.set(m.n, { m, el: line });
      return line;
    }
    const mem = this.members.get(m.from);
    const el = h("div", `chat-msg ${m.from === "user" ? "from-user" : `from-ai ${mem ? familyClass(mem) : ""}`}`);
    const meta = h("div", "chat-meta");
    meta.append(mem ? whoEl(mem, "oval") : h("span", "oval", this.who(m.from)), h("span", "chat-n", `#${m.n}`), h("span", "chat-time", hhmm(m.at)));
    if (m.alarm) { const mark = h("span", "chat-alarm"); mark.innerHTML = CLOCK; mark.append(t("alarm.mark")); meta.append(mark); }
    if (m.ask && m.from !== "user") {
      el.classList.toggle("asking", this.open.some((x) => x.n === m.n));
      meta.append(h("span", "chat-asks", t("chat.asks")));
    }
    if (m.re != null) {
      const to = this.byN.get(m.re);
      const re = h("span", "chat-re");
      re.append(whoLine(`↪ #${m.re}${to ? " " + this.who(to.from) : ""}`, this.members.list));
      re.addEventListener("click", (e) => { e.stopPropagation(); this.flash(m.re!); });
      meta.appendChild(re);
    }
    el.append(meta);
    if (m.text) el.appendChild(this.textOf(m.text));
    if (m.images?.length) {
      const imgs = h("div", "chat-imgs");
      m.images.forEach((p, i) => {
        const img = document.createElement("img");
        // its final size first, from the image's size and the CSS limits (unknown: the largest box, the picture fit in it)
        const [w, hh] = m.dims?.[i] ?? [0, 0], k = w > 0 && hh > 0 ? Math.min(1, IMG_W / w, IMG_H / hh) : 0;
        img.style.width = `${k ? Math.max(1, Math.round(w * k)) : IMG_W}px`;
        img.style.height = `${k ? Math.max(1, Math.round(hh * k)) : IMG_H}px`;
        img.dataset.file = p;
        img.title = p;
        img.decoding = "async";
        img.addEventListener("error", () => { // a thumbnail gone: the image itself
          if (img.dataset.near && !img.dataset.whole) { img.dataset.whole = "1"; img.src = fileUrl(p); }
        });
        img.addEventListener("click", (e) => { e.stopPropagation(); this.view(p); });
        // each image has its own copy icon: the picture itself onto the clipboard
        const cell = h("span", "chat-img");
        const copy = this.copyBtn("chat-img-copy", t("chat.copyImage"), () => this.api.chatCopyImage(p));
        cell.append(img, copy);
        imgs.appendChild(cell);
      });
      el.appendChild(imgs);
    }
    // audio and video clips play from the chat's copy of the original file
    for (const x of m.media ?? []) {
      const box = h("div", "chat-media");
      const player = document.createElement(x.kind === "video" ? "video" : "audio");
      player.controls = true;
      player.preload = "metadata";
      player.src = fileUrl(x.file);
      player.title = x.file;
      if (x.kind === "video") { // its final box before the file is read (its frames' shape; unknown: 16:9)
        const a = x.w && x.h ? x.w / x.h : 16 / 9;
        player.style.aspectRatio = String(a);
        player.style.width = `min(100%, ${Math.round(VIDEO_H * a)}px)`;
      }
      player.addEventListener("click", (e) => e.stopPropagation());
      box.append(player, h("span", "chat-media-len", `${x.kind === "video" ? "▶" : "♪"} ${mmss(x.sec)}`));
      el.appendChild(box);
    }
    // copying the text, and answering a message (an agent's: one's own needs no answer) are their own buttons - a
    // click on the text only selects it (no reply by accident)
    const acts = h("div", "chat-acts");
    if (m.text) acts.appendChild(this.copyBtn("chat-like chat-copy", t("chat.copyText"), async () => {
      await navigator.clipboard.writeText(m.text);
      return true;
    }));
    el.appendChild(acts);
    if (m.from !== "user") {
      const reply = h("button", "chat-like chat-reply-btn", `↩ ${t("chat.reply")}`);
      reply.title = t("chat.replyTip");
      reply.addEventListener("click", (e) => { e.stopPropagation(); this.setReply(m.n); });
      acts.appendChild(reply);
      const up = h("button", "chat-like" + (m.like === 1 ? " on" : ""), "👍");
      const down = h("button", "chat-like" + (m.like === -1 ? " on" : ""), "👎");
      named(up, t("chat.like"));
      named(down, t("chat.dislike"));
      up.addEventListener("click", (e) => { e.stopPropagation(); this.api.chatReact(this.id, m.n, m.like === 1 ? 0 : 1); });
      down.addEventListener("click", (e) => { e.stopPropagation(); this.api.chatReact(this.id, m.n, m.like === -1 ? 0 : -1); });
      acts.append(up, down);
    }
    if (!acts.childElementCount) acts.remove(); // the user's images alone: each image has its own copy icon
    if (m.n === this.replyTo) el.classList.add("replying");
    if (old) { this.unwatch(old.el); old.el.replaceWith(el); } else this.list.insertBefore(el, before ?? this.typing);
    this.msgs.set(m.n, { m, el });
    for (const img of Array.from(el.querySelectorAll<HTMLImageElement>(".chat-imgs img"))) this.pics.observe(img);
    return el;
  }

  /** Focus's line of an alarm: the clock before it, after an AI's own that is still to ring - the person's way to take it off. */
  private alarmLine(line: HTMLElement, aid: string) {
    const icon = h("span", "alarm-ic");
    icon.innerHTML = CLOCK;
    line.prepend(icon);
    if (!this.alarms.get(aid)?.by) return;
    const off = h("button", "chat-takeoff", t("alarm.takeOff"));
    off.addEventListener("click", () => void this.api.alarmDel(this.id, aid));
    line.append(" ", off);
  }

  /** A small copy icon; after a copy it says so for a moment. */
  private copyBtn(cls: string, tip: string, copy: () => Promise<boolean>): HTMLElement {
    const b = h("button", cls);
    b.innerHTML = COPY;
    b.title = tip;
    let timer: number | undefined;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      void copy().catch(() => false).then((ok) => {
        if (!ok) return;
        b.classList.add("done");
        b.innerHTML = CHECK;
        b.appendChild(h("span", "chat-copied", t("chat.copied")));
        clearTimeout(timer);
        timer = window.setTimeout(() => { b.classList.remove("done"); b.innerHTML = COPY; }, 1400);
      });
    });
    return b;
  }

  /** A message's text; its board references as chips (kind and text): a click brings the items into view on the board,
   *  a reference to items no longer there says so on hover and does nothing. The text itself stays as written. */
  private textOf(text: string): HTMLElement {
    const el = h("div", "chat-text");
    let at = 0;
    for (const m of text.matchAll(REF)) {
      const ids = m[2].match(/[\w-]+/g) ?? [], i = m.index ?? 0;
      el.append(text.slice(at, i), this.refChip(m[1].trim() || ids.map((x) => `#${x}`).join(" "), ids));
      at = i + m[0].length;
    }
    el.append(text.slice(at));
    return el;
  }

  private refChip(label: string, ids: string[]): HTMLElement {
    const b = h("button", "chat-ref");
    b.innerHTML = BOARD;
    b.append(h("span", "", label));
    const look = () => { // what of it is on the board now
      const there = this.board.has(ids), gone = ids.filter((x) => !there.includes(x));
      b.classList.toggle("gone", !there.length);
      b.title = !there.length ? t("board.refGone")
        : gone.length ? t("board.refPart", { ids: gone.map((x) => `#${x}`).join(" ") }) : t("board.refShow");
      return there;
    };
    look();
    b.addEventListener("mouseenter", look);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const there = look();
      if (there.length) { this.onBoard?.(); this.board.show(there); }
    });
    return b;
  }

  /** "Reference in message" on the board: a reference to the items goes into the input at the caret (a space around it
   *  where needed) and the input gets the focus; nothing is copied or attached. */
  insertRef(items: BoardRef[]) {
    const what = (r: BoardRef) => {
      const kind = t(REF_KIND[r.kind] ?? "board.refItem"), text = refText(r.text ?? ""), frame = refText(r.frame ?? "");
      return text ? `${kind} «${text}»` : frame ? t("board.refIn", { what: kind, frame }) : kind;
    };
    const head = items.length > 1 ? t("board.refMore", { what: what(items[0]), n: items.length - 1 }) : what(items[0]);
    const ref = `[${t("board.refWord")}: ${head} ${items.map((r) => `#${r.id}`).join(" ")}]`;
    const el = this.input, a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
    const before = el.value.slice(0, a), after = el.value.slice(b);
    el.focus();
    el.setRangeText(`${before && !/\s$/.test(before) ? " " : ""}${ref}${/^\s/.test(after) ? "" : " "}`, a, b, "end");
  }

  private flash(n: number) {
    const e = this.reveal(n);
    if (!e) return;
    e.scrollIntoView({ block: e.offsetHeight > this.list.clientHeight ? "start" : "center", behavior: "smooth" });
    e.classList.remove("flash");
    void e.offsetWidth;
    e.classList.add("flash");
  }

  private setReply(n: number | undefined) {
    this.replyTo = n;
    for (const { el } of this.msgs.values()) el.classList.remove("replying");
    const m = n != null ? this.msgs.get(n) : undefined;
    this.replyBar.hidden = !m;
    if (m) {
      m.el.classList.add("replying");
      const x = h("button", "chat-unreply", `✕ ${t("chat.cancelReply")}`);
      x.addEventListener("click", () => this.setReply(undefined));
      const to = h("span");
      to.append(whoLine(t("chat.replyTo", { n: m.m.n, who: this.who(m.m.from) }), this.members.list));
      this.replyBar.replaceChildren(to,
        h("span", "chat-quote", m.m.text.replace(/\s+/g, " ").slice(0, 120)), x);
      this.input.focus();
    }
  }

  // ---------- the input ----------

  private key(e: KeyboardEvent) {
    if (this.suggest.key(e)) return;
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void this.send(); return; }
    if (e.key === "Escape" && this.replyTo != null) { e.preventDefault(); this.setReply(undefined); return; }
    // Up in the first line and Down in the last: the person's own earlier messages
    const el = this.input, at = el.selectionStart, step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (!step || e.shiftKey || at !== el.selectionEnd || (step > 0 ? el.value.slice(0, at) : el.value.slice(at)).includes("\n")) return;
    const sent = this.all.filter((m) => m.from === "user" && m.text).map((m) => m.text), to = this.back + step;
    if (to < 0 || to > sent.length) return;
    e.preventDefault();
    if (!this.back) this.typed = el.value;
    this.back = to;
    el.value = to ? sent[sent.length - to] : this.typed;
    el.selectionStart = el.selectionEnd = el.value.length;
    this.onChange?.();
  }

  private async send() {
    if (this.voice.on && !(await this.voice.finish())) return; // what is being said goes with it
    if (this.preparing.size) { // clips still being prepared: the message goes once they are ready
      this.say(t("chat.preparing"));
      await Promise.allSettled([...this.preparing]);
    }
    const text = this.input.value.trim();
    const images = this.pending.filter((x) => !x.media).map((x) => x.path);
    const media = this.pending.flatMap((x) => (x.media ? [x.media] : []));
    if (!text && !images.length && !media.length) return;
    if (!this.pending.length && (await this.command(text))) return;
    if (this.input.value.trim() !== text) return; // sent meanwhile, or changed
    this.input.value = "";
    this.pending = [];
    this.back = 0;
    this.thumbs.replaceChildren();
    this.thumbs.hidden = true;
    const to = this.answering && this.members.get(this.answering.from);
    const re = this.replyTo ?? (to && this.calls(text).names.includes(fullName(to)) ? this.answering!.n : undefined);
    this.answering = undefined;
    this.setReply(undefined);
    this.onChange?.();
    cfg.firstTime = false;
    await this.api.chatPost(this.id, text, re, images, media);
  }

  /** A line that is a command ("/compact", or "<name>, /compact") goes to that AI's console; true: it is not for the chat. */
  private async command(text: string): Promise<boolean> {
    const here = this.members.here(), line = afterName(text, here.map(fullName));
    const word = /^\/([\w:.-]+)(?=\s|$)/.exec(line.rest)?.[1];
    if (!word) return false;
    const named = here.find((m) => fullName(m) === line.name), claudes = here.filter((m) => m.kind === "claude");
    if ((!named || named.kind === "claude") && !(await this.suggest.commands()).some((c) => c.name === word)) return false;
    const to = named ?? (claudes.length === 1 ? claudes[0] : undefined);
    if (!to) { this.say(t(claudes.length ? "chat.cmdWhom" : "chat.cmdNoClaude")); return true; }
    if (this.asks.waiting(to.id)) { this.say(t("chat.cmdWaits", { who: fullName(to) })); return true; }
    this.input.value = "";
    this.back = 0;
    this.onChange?.();
    this.onCommand?.(to.id, line.rest);
    return true;
  }

  /** Self-test: a message typed and sent. */
  async fillAndSend(text: string, image?: string) {
    this.input.value = text;
    if (image) this.showImage(image);
    await this.send();
  }

  /** Files pasted, dropped or picked with the paperclip: images as they are, audio and video prepared for the AIs, any
   *  other file by its path. */
  async addFiles(files: File[]) {
    for (const f of files) {
      if (f.type.startsWith("image/") || IMAGE_FILE.test(f.name)) await this.addImage(f);
      else if (/^(audio|video)\//.test(f.type) || MEDIA_FILE.test(f.name)) {
        const job = this.addClip(f).catch(() => this.say(t("chat.badMedia", { name: f.name })));
        this.preparing.add(job);
        void job.finally(() => this.preparing.delete(job));
      } else {
        const p = this.api.pathForFile(f);
        if (p) this.insert(`@${await this.api.mentionPath(this.id, p)} `);
      }
    }
  }

  /** A word under the attachments for a while (a clip not taken and why). */
  private say(text: string) {
    this.note.textContent = text;
    this.note.hidden = false;
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => { this.note.hidden = true; }, 9000);
  }

  /** An item waiting in the input: its thumbnail with × (removes it). */
  private addPending(item: { path: string; el: HTMLElement; media?: ChatMedia }, tip: string) {
    const x = h("button", "chat-thumb-x", "×");
    named(x, tip);
    x.addEventListener("click", () => {
      this.pending = this.pending.filter((p) => p !== item);
      item.el.remove();
      this.thumbs.hidden = !this.pending.length && !this.thumbs.childElementCount;
    });
    item.el.appendChild(x);
    this.pending.push(item);
  }

  /** An audio or video clip: checked against the limits, its sound made into WAV, a video's frames taken; all saved by
   *  Focus and sent with the next message (the agents get them with chat_media). Over a limit: a word, nothing kept. */
  private async addClip(f: File) {
    const name = f.name || "clip";
    if (f.size > MAX_BYTES) { this.say(t("chat.tooBig", { name })); return; }
    const el = h("div", "chat-thumb chat-thumb-clip");
    const label = h("span", "chat-clip-label", `${name} …`);
    el.append(label);
    this.thumbs.appendChild(el);
    this.thumbs.hidden = false;
    const drop = (msg?: string) => { el.remove(); this.thumbs.hidden = !this.thumbs.childElementCount; if (msg) this.say(msg); };
    const url = URL.createObjectURL(f);
    try {
      const p = await probe(url);
      if (!p) { drop(t("chat.badMedia", { name })); return; }
      const isVideo = p.v.videoWidth > 0 && !f.type.startsWith("audio/");
      let sec = p.sec;
      if (sec > (isVideo ? MAX_VIDEO_SEC : MAX_AUDIO_SEC)) {
        drop(t(isVideo ? "chat.tooLongVideo" : "chat.tooLongAudio", { name, len: mmss(sec) }));
        return;
      }
      const bytes = new Uint8Array(await f.arrayBuffer());
      let sound: { wav: Uint8Array; sec: number } | undefined;
      try { sound = await toWav(bytes.slice().buffer); } catch { /* a video without sound */ }
      if (!isVideo && !sound) { drop(t("chat.badMedia", { name })); return; }
      if (!sec && sound) sec = sound.sec;
      if (sec > (isVideo ? MAX_VIDEO_SEC : MAX_AUDIO_SEC)) {
        drop(t(isVideo ? "chat.tooLongVideo" : "chat.tooLongAudio", { name, len: mmss(sec) }));
        return;
      }
      const frames = isVideo ? await grabFrames(p.v, sec) : [];
      if (isVideo && !frames.length) { drop(t("chat.badMedia", { name })); return; }
      p.v.removeAttribute("src");
      const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1] || f.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || (isVideo ? "mp4" : "mp3");
      const file = await this.api.saveImage(bytes, ext);
      const audio = sound ? await this.api.saveImage(sound.wav, "wav") : undefined;
      const shots: string[] = [];
      for (const b of frames) shots.push(await this.api.saveImage(new Uint8Array(await b.arrayBuffer()), "jpg"));
      if (!el.isConnected) return; // removed while it was being prepared
      const media: ChatMedia = { kind: isVideo ? "video" : "audio", file, sec, ...(audio ? { audio } : {}), ...(shots.length ? { frames: shots } : {}) };
      label.textContent = `${isVideo ? "▶" : "♪"} ${mmss(sec)}`;
      label.title = name;
      if (shots[0]) {
        const img = document.createElement("img");
        img.src = fileUrl(shots[0]);
        el.prepend(img);
      }
      this.addPending({ path: file, el, media }, t("chat.removeClip"));
    } catch (e) {
      drop();
      throw e;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** A pasted or dropped image: saved by Focus, shown above the input with ×, sent with the next message. */
  private async addImage(f: File) {
    const ext = /\.([a-z0-9]+)$/i.exec(f.name)?.[1] || f.type.split("/")[1] || "png";
    this.showImage(await this.api.saveImage(new Uint8Array(await f.arrayBuffer()), ext));
  }
  private showImage(file: string) {
    const el = h("div", "chat-thumb");
    const img = document.createElement("img");
    img.src = fileUrl(file);
    el.append(img);
    this.thumbs.appendChild(el);
    this.thumbs.hidden = false;
    this.addPending({ path: file, el }, t("chat.removeImage"));
  }

  /** An image of the chat, large, over this tab (a click or Esc closes it). */
  private view(p: string) {
    const back = h("div", "chat-view");
    const img = document.createElement("img");
    img.src = fileUrl(p);
    back.title = t("chat.closeImage");
    back.appendChild(img);
    const close = () => { document.removeEventListener("keydown", key, true); back.remove(); };
    const key = (e: KeyboardEvent) => {
      if (!back.isConnected) { close(); return; } // its tab is closed
      if (e.key !== "Escape" || getComputedStyle(back).visibility === "hidden") return;
      e.preventDefault(); e.stopPropagation(); close();
    };
    back.addEventListener("click", close);
    document.addEventListener("keydown", key, true);
    this.page.appendChild(back);
  }

  private scrollEnd() { this.ended = true; this.lastTop = Infinity; this.list.scrollTop = this.list.scrollHeight; }

  private showDown() { this.down.classList.toggle("on", !!this.list.offsetParent && (this.till < this.all.length || this.below() > DOWN_FROM)); }
  private gliding = false;
  /** The arrow: from far away a leap to the last screen but one, then a glide to the end. */
  private glideEnd() {
    const l = this.list, screen = l.clientHeight;
    if (this.till < this.all.length) { this.drawEnd(); l.scrollTop = 0; }
    this.lastTop = Infinity;
    if (still()) { this.scrollEnd(); return; }
    if (this.below() > screen) l.scrollTop = l.scrollHeight - 2 * screen;
    this.gliding = true;
    l.scrollTo({ top: l.scrollHeight, behavior: "smooth" });
    setTimeout(() => { if (this.gliding) this.scrollEnd(); this.gliding = false; }, GLIDE_MS); // whatever came meanwhile is above the end
  }
}
