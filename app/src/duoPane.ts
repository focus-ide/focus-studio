// Focus Duo: the second agent's terminal (Codex, ChatGPT) under Claude's, the work area's panels (Board, Result, Chat)
// and the shared chat of the two agents and the user with each agent's limits and context. Focus (main) keeps the chat
// and each agent's read cursor; what came while an agent worked goes into its terminal in one go when its turn is over;
// the agents post with the lens MCP tool chat_post and read with chat_history.
import { t } from "./i18n.js";
import { terminalTheme } from "./skins.js";
import { claudeModels, claudeModelName, CLAUDE_EFFORTS, type Limits, type ModelInfo } from "./statusStrip.js";
import { DuoResult, type ResultApi } from "./duoResult.js";
import { DuoPanels } from "./duoPanels.js";
import { DuoBoard, type BoardApi } from "./duoBoard.js";

declare const Terminal: any;
declare const FitAddon: any;

export type DuoFrom = "user" | "claude" | "codex";
type Agent = "claude" | "codex";
/** An audio or video clip of a message: the original file, its sound (16 kHz mono WAV), a video's frames (JPEG). */
export interface DuoMedia { kind: "audio" | "video"; file: string; sec: number; audio?: string; frames?: string[] }
export interface DuoMsg { n: number; from: DuoFrom; text: string; at: number; re?: number; like?: 1 | -1; images?: string[]; media?: DuoMedia[] }
/** A model and effort level picked for an agent. */
export interface DuoModel { model: string; effort: string }
/** Codex's own numbers from its session file: context used (%), limit windows, working or not, its model and effort
 *  (next: a switch the user picked that waits for Codex to be free). */
export interface CodexInfo {
  ctx?: number | null; wins?: { minutes: number; pct: number; resets: number }[]; busy?: boolean;
  model?: string; effort?: string; next?: DuoModel | null;
}
/** A model Codex offers ("codex debug models"): slug, full name with version, its effort levels and default. */
export interface CodexModel { slug: string; name: string; efforts: string[]; def?: string; input: string[] }

export interface DuoApi extends ResultApi, BoardApi {
  duoChat(id: string): Promise<DuoMsg[]>;
  duoPost(id: string, text: string, re?: number, images?: string[], media?: DuoMedia[]): Promise<unknown>;
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
  /** A chat image onto the clipboard as an image. */
  duoCopyImage(file: string): Promise<boolean>;
  duoReact(id: string, n: number, like: 1 | -1 | 0): void;
  codexStart(id: string, cols: number, rows: number): void;
  codexInput(id: string, data: string): void;
  codexResize(id: string, cols: number, rows: number): void;
  codexModels(): Promise<CodexModel[]>;
  duoModels(id: string): Promise<{ claude?: DuoModel; codex?: DuoModel }>;
  duoSetModel(id: string, agent: Agent, model: string, effort: string): void;
  duoLayout(id: string): Promise<unknown>;
  duoSetLayout(id: string, layout: unknown): void;
}

/** Limits of a clip in the chat (fixed): file size, audio and video length, video frames (one a second, at most this many). */
const MAX_BYTES = 100 * 1024 * 1024, MAX_AUDIO_SEC = 300, MAX_VIDEO_SEC = 120, MAX_FRAMES = 90, FRAME_W = 384;
const MEDIA_FILE = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba|webm|mp4|m4v|mov|mkv|ogv|avi)$/i;
const CLIP = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 7.5 8 13a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3L6.4 11.2a1.2 1.2 0 0 1-1.7-1.7L10 4.2"/></svg>';
const COPY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.6"/><path d="M10.5 3.2V3A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.3"/></svg>';
const CHECK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8.5 3 3 7-7"/></svg>';
/** New messages and the typing bubbles move this way: quick start, soft landing. */
const EASE = "cubic-bezier(.2,.8,.2,1)";
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
/** "gpt-6.3-astra" -> "GPT-6.3 Astra" (a model Codex's list does not name). */
const niceSlug = (s: string) => s.replace(/^gpt-/i, "GPT-").replace(/^(GPT-[\d.]+)-(?=[a-z])/i, "$1 ")
  .replace(/(^|[\s-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
let codexModelsOnce: Promise<CodexModel[]> | undefined;

/** A clip's sound: decoded by Chromium (audio files and video containers alike), mixed to mono 16 kHz, as 16-bit WAV. */
async function toWav(buf: ArrayBuffer): Promise<{ wav: Uint8Array; sec: number }> {
  const ac = new AudioContext();
  let ab: AudioBuffer;
  try { ab = await ac.decodeAudioData(buf); } finally { void ac.close(); }
  const rate = 16_000, len = Math.max(1, Math.ceil(ab.duration * rate));
  const off = new OfflineAudioContext(1, len, rate);
  const src = off.createBufferSource();
  src.buffer = ab;
  src.connect(off.destination); // a mono destination mixes the channels down
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const dv = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, "data"); dv.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return { wav: new Uint8Array(dv.buffer), sec: ab.duration };
}

/** Waits for one event of a media element (or its error, or the time running out). */
const once = (el: HTMLMediaElement, ev: string, ms: number) => new Promise<boolean>((resolve) => {
  const done = (ok: boolean) => { clearTimeout(timer); el.removeEventListener(ev, yes); el.removeEventListener("error", no); resolve(ok); };
  const yes = () => done(true), no = () => done(false);
  const timer = setTimeout(() => done(false), ms);
  el.addEventListener(ev, yes);
  el.addEventListener("error", no);
});

/** A media file in a hidden video element: its length and picture size; null when Chromium cannot read it. */
async function probe(url: string): Promise<{ v: HTMLVideoElement; sec: number } | null> {
  const v = document.createElement("video");
  v.muted = true; v.preload = "auto"; v.src = url;
  if (!(await once(v, "loadedmetadata", 15_000))) return null;
  let sec = v.duration;
  if (!Number.isFinite(sec)) { // a recorded webm knows its length only once read to the end
    v.currentTime = 1e9;
    await once(v, "seeked", 5000);
    sec = v.duration;
    v.currentTime = 0;
  }
  return { v, sec: Number.isFinite(sec) ? sec : 0 };
}

/** Frames of a video: one a second, at most MAX_FRAMES spread evenly, FRAME_W wide, as JPEG. */
async function grabFrames(v: HTMLVideoElement, sec: number): Promise<Blob[]> {
  const n = Math.min(MAX_FRAMES, Math.max(1, Math.floor(sec))), out: Blob[] = [];
  const w = Math.min(FRAME_W, v.videoWidth), hh = Math.max(1, Math.round((v.videoHeight * w) / v.videoWidth));
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = hh;
  const g = cv.getContext("2d")!;
  for (let i = 0; i < n; i++) {
    v.currentTime = Math.min(Math.max(0, sec - 0.05), ((i + 0.5) * sec) / n);
    if (!(await once(v, "seeked", 8000))) continue;
    g.drawImage(v, 0, 0, w, hh);
    const b = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/jpeg", 0.75));
    if (b) out.push(b);
  }
  return out;
}

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const who = (f: DuoFrom) => t(f === "user" ? "duo.you" : f === "claude" ? "duo.claude" : "duo.codex");
const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5);
/** A local image file as an address the page may show (file: is allowed for images). */
const fileUrl = (p: string) => "file:///" + encodeURI(p.replace(/\\/g, "/").replace(/^\/+/, "")).replace(/#/g, "%23").replace(/\?/g, "%3F");
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp)$/i;
/** A limit window by its length (5 hours, a week, else hours) and how much of it is used; its reset time in the
 *  tooltip when known (unix seconds; a window already reset shows 0 until new numbers come). */
const winLabel = (minutes: number, pct: number, resets?: number) => {
  const gone = !!resets && resets * 1000 <= Date.now(), n = gone ? 0 : Math.round(pct);
  const el = h("span", "duo-win", minutes <= 360 && minutes >= 240 ? t("duo.h5", { n }) : minutes >= 6 * 1440 ? t("duo.week", { n })
    : t("duo.win", { h: Math.round(minutes / 60), n }));
  if (resets && !gone) {
    const d = new Date(resets * 1000), today = d.toDateString() === new Date().toDateString();
    el.title = t("duo.resets", { when: today ? hhmm(d.getTime()) : d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) });
  }
  return el;
};

export class DuoPane {
  /** Codex terminal frame (goes into the left column under Claude's) and the chat column (the right part). */
  readonly codexBox = h("div", "term duo-codex");
  readonly codexHead = h("div", "duo-label", "");
  readonly claudeHead = h("div", "duo-label", "");
  readonly chat = h("section", "duo-chat");
  private readonly chatHead = h("div", "duo-phead");
  readonly result: DuoResult;
  readonly board: DuoBoard;
  /** Board, Result and Chat side by side (their row goes into the page's work card) and the terminals' strip. */
  readonly panels: DuoPanels;
  private readonly list = h("div", "duo-list");
  /** The agents' "typing…" bubbles: always the list's last child. */
  private readonly typing = h("div", "duo-typing");
  /** Until when an agent's bubble stays hidden: its message just came. */
  private readonly typingHold: Record<Agent, number> = { claude: 0, codex: 0 };
  private readonly replyBar = h("div", "duo-reply");
  private readonly input = h("textarea", "duo-input") as HTMLTextAreaElement;
  private readonly thumbs = h("div", "duo-thumbs");
  /** A word about an attachment that was not taken (too long, too big, unreadable), above the input for a while. */
  private readonly note = h("div", "duo-note");
  private noteTimer?: number;
  /** Images and clips waiting in the input: saved files, sent with the next message. */
  private pending: { path: string; el: HTMLElement; media?: DuoMedia }[] = [];
  /** Clips still being prepared (frames, sound): the message waits for them. */
  private preparing = new Set<Promise<unknown>>();
  private readonly meterClaude = h("div", "duo-meter");
  private readonly meterCodex = h("div", "duo-meter");
  private readonly term: any;
  private readonly fit: any;
  private readonly msgs = new Map<number, { m: DuoMsg; el: HTMLElement }>();
  private replyTo?: number;
  private claude = { ctx: null as number | null, limits: undefined as Limits | undefined, busy: false, model: undefined as ModelInfo | undefined };
  private codex: CodexInfo = {};
  /** The user's picks per agent (kept with the tab); Claude's waits shown until its status line reports it. */
  private picks: { claude?: DuoModel; codex?: DuoModel } = {};
  private claudeNext?: DuoModel & { at: number };
  private codexModels: CodexModel[] = [];
  private menu?: { el: HTMLElement; agent: Agent; btn: HTMLElement; model?: string };
  private readonly menuOff = (e: Event) => {
    if (!this.menu) return;
    if (e instanceof KeyboardEvent ? e.key === "Escape" : !this.menu.el.contains(e.target as Node) && !this.menu.btn.contains(e.target as Node)) this.closeMenu();
  };
  private started = false;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: DuoApi, font: number) {
    this.claudeHead.textContent = t("duo.claude");
    this.codexHead.textContent = t("duo.codex");
    this.term = new Terminal({
      fontFamily: "Cascadia Mono, Menlo, Consolas, monospace", fontSize: font, cursorBlink: true, scrollback: 50_000,
      allowProposedApi: true, allowTransparency: true, minimumContrastRatio: 4.5, theme: terminalTheme(page),
    });
    this.fit = new FitAddon.FitAddon();
    this.term.loadAddon(this.fit);
    this.term.open(this.codexBox);
    this.term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      if (e.type === "keydown" && e.ctrlKey && e.code === "KeyC" && this.term.hasSelection()) {
        void navigator.clipboard.writeText(this.term.getSelection()).catch(() => undefined);
        this.term.clearSelection();
        return false;
      }
      return true;
    });
    this.term.onData((d: string) => api.codexInput(id, d));
    this.term.onResize(({ cols, rows }: { cols: number; rows: number }) => api.codexResize(id, cols, rows));
    new ResizeObserver(() => this.refit()).observe(this.codexBox);

    // chat column: both agents' numbers, the messages, the reply line, the input
    const meters = h("div", "duo-meters");
    meters.append(this.meterClaude, this.meterCodex);
    const box = h("div", "duo-compose");
    const send = h("button", "dlg-primary duo-send", t("duo.send"));
    this.input.placeholder = t("duo.placeholder");
    this.input.rows = 3;
    // the paperclip: images, audio and video from a file dialog
    const clip = h("button", "duo-clip");
    clip.innerHTML = CLIP;
    clip.title = t("duo.attach");
    const pick = document.createElement("input");
    pick.type = "file"; pick.multiple = true; pick.hidden = true;
    pick.accept = "image/*,audio/*,video/*";
    clip.addEventListener("click", () => pick.click());
    pick.addEventListener("change", () => { this.addFiles(Array.from(pick.files ?? [])); pick.value = ""; this.input.focus(); });
    // the input takes the whole width; the paperclip and Send go under it
    const bar = h("div", "duo-cbar");
    bar.append(clip, pick, send);
    box.append(this.input, bar);
    this.typing.hidden = true;
    this.list.append(this.typing);
    this.replyBar.hidden = true;
    this.thumbs.hidden = true;
    this.note.hidden = true;
    this.chatHead.append(h("span", "duo-ptitle", t("duo.chat")));
    this.chat.append(this.chatHead, meters, this.list, this.replyBar, this.thumbs, this.note, box);
    // images and clips: pasted into the input or dropped anywhere on the chat go with the next message
    const taken = (f: File) => f.type.startsWith("image/") || f.type.startsWith("audio/") || f.type.startsWith("video/") ||
      IMAGE_FILE.test(f.name) || MEDIA_FILE.test(f.name);
    this.input.addEventListener("paste", (e) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter(taken);
      if (!files.length) return;
      e.preventDefault();
      this.addFiles(files);
    });
    this.chat.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
    this.chat.addEventListener("drop", (e) => {
      const files = Array.from(e.dataTransfer?.files ?? []).filter(taken);
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      this.addFiles(files);
      this.input.focus();
    });
    send.addEventListener("click", () => void this.send());
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void this.send(); }
      else if (e.key === "Escape" && this.replyTo != null) { e.preventDefault(); this.setReply(undefined); }
    });
    this.result = new DuoResult(id, page, api);
    this.board = new DuoBoard(id, api);
    this.panels = new DuoPanels(page, {
      board: { root: this.board.root, head: this.board.head },
      result: { root: this.result.root, head: this.result.head },
      chat: { root: this.chat, head: this.chatHead },
    });
    this.panels.onChange = (l) => api.duoSetLayout(id, l);
    void api.duoLayout(id).then((l) => this.panels.apply(l)).catch(() => undefined);
    this.drawMeters();
    void api.duoChat(id).then((all) => { for (const m of all) this.put(m); this.empty(); this.scrollEnd(); });
    void api.duoModels(id).then((p) => { this.picks = p ?? {}; this.drawMeters(); });
    void (codexModelsOnce ??= api.codexModels().then((l) => { if (!l.length) codexModelsOnce = undefined; return l; }))
      .then((l) => { this.codexModels = l; this.drawMeters(); if (this.menu?.agent === "codex") this.fillMenu(); });
  }

  /** Starts Codex once the tab's folder and server are up. */
  start() {
    if (this.started) return;
    this.started = true;
    this.refit();
    this.api.codexStart(this.id, this.term.cols, this.term.rows);
  }

  write(d: string) { this.term.write(d); this.watchAsk(d); }

  /** An agent asking at its start whether to trust the Duo's folder (a new folder asks once): the terminals slide out,
   *  the user answers there. */
  private readonly born = Date.now();
  watchAsk(d: string) { if (Date.now() - this.born < 120_000 && /trust/i.test(d)) this.panels.setTerms(true); }
  exited(code: number) { this.term.write(`\r\n\x1b[90m[${t("duo.codexExited", { code })}]\x1b[0m\r\n`); }

  refit() {
    if (!this.page.classList.contains("on") || !DuoPane.termsOut(this.page)) return;
    try { this.fit.fit(); } catch { /* not laid out */ }
  }
  /** The terminals are out and still (hidden or sliding, a fit would squeeze them to nothing). */
  static termsOut(page: HTMLElement) { return !page.classList.contains("terms-off") && !page.classList.contains("terms-sliding"); }
  setFont(px: number) { if (this.term.options.fontSize !== px) { this.term.options.fontSize = px; this.refit(); } }
  setTheme() { try { this.term.options.theme = terminalTheme(this.page); } catch { /* disposed */ } }
  focus() { this.input.focus(); }
  dispose() { this.closeMenu(); try { this.term.dispose(); } catch { /* gone */ } this.result.dispose(); this.board.dispose(); }

  setClaudeCtx(ctx: number | null) { this.claude.ctx = ctx; this.drawMeters(); }
  setClaudeLimits(l: Limits) { this.claude.limits = l; this.drawMeters(); }
  setClaudeBusy(busy: boolean) { this.claude.busy = busy; this.drawMeters(); }
  setCodex(info: CodexInfo) {
    this.codex = { ...this.codex, ...info };
    if (!("next" in info)) this.codex.next = undefined;
    this.drawMeters();
    if (this.menu?.agent === "codex") this.fillMenu();
  }
  /** Claude's model and effort from its status line; a switch the user picked is done once the line shows it (or
   *  Claude, free again, kept something else for a while: then the line is the truth). */
  setClaudeModel(m: ModelInfo) {
    const was = this.claude.model;
    this.claude.model = m;
    const n = this.claudeNext;
    if (n && ((m.id.toLowerCase().replace(/\[.*$/, "") === n.model && (n.effort === "auto" || m.effort === n.effort)) ||
      (!this.claude.busy && Date.now() - n.at > 45_000))) this.claudeNext = undefined;
    if (was?.id !== m.id || was?.effort !== m.effort || !n !== !this.claudeNext) {
      this.drawMeters();
      if (this.menu?.agent === "claude") this.fillMenu();
    }
  }

  /** A message came (new, or its like changed). A new one glides in: the list slides up and the bubble fades in,
   *  rising a little (the history shown at the start comes without it). */
  message(m: DuoMsg) {
    const atEnd = this.atEnd(), fresh = !this.msgs.has(m.n);
    const before = fresh && !still() && this.list.offsetParent ? this.snap() : undefined;
    const el = this.put(m);
    this.empty();
    if (fresh && m.from !== "user") { // its message takes the place of its "typing…" bubble for a moment
      this.typingHold[m.from] = Date.now() + 3500;
      setTimeout(() => this.drawTyping(), 3600);
    }
    this.drawTyping();
    if (atEnd || m.from === "user") this.scrollEnd();
    if (before) this.glide(before, el);
  }

  /** Where the list's last items are on screen (before a change). */
  private snap(): Map<Element, number> {
    const out = new Map<Element, number>();
    for (const k of Array.from(this.list.children).slice(-30)) out.set(k, k.getBoundingClientRect().top);
    return out;
  }

  /** After a change: what moved slides from its old place to the new one; the new bubble fades in rising. */
  private glide(before: Map<Element, number>, el: HTMLElement) {
    const o = { duration: 280, easing: EASE };
    const view = this.list.getBoundingClientRect();
    for (const [k, top] of before) {
      if (k === el || !k.isConnected) continue;
      const now = k.getBoundingClientRect();
      const d = top - now.top;
      if (Math.abs(d) < 0.5 || now.bottom + Math.abs(d) < view.top || now.top - Math.abs(d) > view.bottom) continue;
      k.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], o);
    }
    el.animate([{ opacity: 0, transform: "translateY(14px) scale(.98)" }, { opacity: 1, transform: "none" }],
      { ...o, duration: 300, delay: 30, fill: "backwards" });
  }

  // ---------- internals ----------

  private drawMeters() {
    const row = (el: HTMLElement, agent: Agent, busy: boolean, ctx: number | null | undefined, wins: HTMLElement[]) => {
      const name = h("b", "", t(agent === "claude" ? "duo.claude" : "duo.codex"));
      name.title = busy ? t("duo.working") : t("duo.idle");
      // the model button: the full model name with its version and the effort; a switch still waiting ends with "…"
      const cur = this.current(agent), wait = agent === "claude" ? !!this.claudeNext : !!this.codex.next;
      const mdl = h("button", "duo-mdl" + (wait ? " wait" : ""),
        cur ? `${this.modelName(agent, cur.model)}${cur.effort ? ` · ${cur.effort}` : ""}${wait ? " …" : ""}` : "…");
      mdl.title = t("duo.modelTip", { who: t(agent === "claude" ? "duo.claude" : "duo.codex") }) + (wait ? "\n" + t("duo.modelWait") : "");
      mdl.addEventListener("click", () => (this.menu?.agent === agent ? this.closeMenu() : this.openMenu(agent, mdl)));
      if (this.menu?.agent === agent) this.menu.btn = mdl;
      el.replaceChildren(h("span", "duo-dot" + (busy ? " busy" : ""), ""), name, mdl, ...wins,
        ...(typeof ctx === "number" ? [h("span", "duo-win", t("duo.ctx", { n: Math.round(ctx) }))] : []));
    };
    const l = this.claude.limits;
    row(this.meterClaude, "claude", this.claude.busy, this.claude.ctx,
      [...(l?.five ? [winLabel(300, l.five.pct, l.five.resets)] : []), ...(l?.week ? [winLabel(10080, l.week.pct, l.week.resets)] : [])]);
    row(this.meterCodex, "codex", !!this.codex.busy, this.codex.ctx,
      (this.codex.wins ?? []).map((w) => winLabel(w.minutes, w.pct, w.resets || undefined)));
    this.drawTyping();
  }

  /** "Claude пишет…" bubbles at the end of the list, in the agent's colour, while it works: both when both do. A message
   *  of it that just came hides its bubble for a moment (the message took its place). */
  private drawTyping() {
    const atEnd = this.atEnd(), now = Date.now();
    let changed = false;
    for (const a of ["claude", "codex"] as Agent[]) {
      const on = (a === "claude" ? this.claude.busy : !!this.codex.busy) && now >= this.typingHold[a];
      const was = this.typing.querySelector<HTMLElement>(`.from-${a}`);
      if (on && !was) {
        const b = h("div", `duo-tbub from-${a}`);
        const dots = h("span", "duo-dots");
        dots.append(h("i"), h("i"), h("i"));
        b.append(h("span", "", t("duo.typing", { who: who(a) })), dots);
        if (a === "claude") this.typing.prepend(b); else this.typing.append(b);
        changed = true;
      } else if (!on && was) { was.remove(); changed = true; }
    }
    this.typing.hidden = !this.typing.childElementCount;
    if (changed && atEnd) this.scrollEnd();
  }

  private atEnd() { return this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40; }

  /** What the agent runs (or is switching to): model id/slug and effort. */
  private current(agent: Agent): DuoModel | undefined {
    if (agent === "codex") {
      const x = this.codex.next ?? (this.codex.model ? { model: this.codex.model, effort: this.codex.effort ?? "" } : this.picks.codex);
      return x ?? undefined;
    }
    if (this.claudeNext) return this.claudeNext;
    const m = this.claude.model;
    return m ? { model: m.id.toLowerCase().replace(/\[.*$/, "") || m.name, effort: m.effort ?? "" } : this.picks.claude;
  }

  private modelName(agent: Agent, id: string): string {
    if (agent === "codex") return this.codexModels.find((m) => m.slug === id)?.name ?? niceSlug(id);
    return claudeModelName(id) ?? (this.claude.model && !this.claudeNext ? this.claude.model.name : id);
  }

  /** The model menu of an agent: its models by full name with the version, then the effort levels the chosen one has. */
  private openMenu(agent: Agent, btn: HTMLElement) {
    this.closeMenu();
    const el = h("div", "mdl-menu duo-mdl-menu");
    this.menu = { el, agent, btn };
    document.body.appendChild(el);
    this.fillMenu();
    const r = btn.getBoundingClientRect();
    el.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - el.offsetWidth - 6))}px`;
    el.style.top = `${Math.min(r.bottom + 4, window.innerHeight - el.offsetHeight - 6)}px`;
    document.addEventListener("pointerdown", this.menuOff, true);
    document.addEventListener("keydown", this.menuOff, true);
  }

  private fillMenu() {
    const menu = this.menu;
    if (!menu) return;
    const agent = menu.agent, cur = this.current(agent);
    const model = menu.model ?? cur?.model;
    menu.el.replaceChildren();
    const button = (text: string, on: boolean, click: () => void) => {
      const b = h("button", on ? "on" : "", text);
      b.addEventListener("click", click);
      return b;
    };
    let efforts: string[], def: string | undefined;
    menu.el.append(h("div", "hd", t("strip.model")));
    if (agent === "codex") {
      if (!this.codexModels.length) menu.el.append(h("div", "duo-mdl-none", t(codexModelsOnce ? "duo.modelsLoading" : "duo.modelsNone")));
      const r = h("div", "row");
      for (const m of this.codexModels) r.append(button(m.name, m.slug === model, () => this.pickModel(m.slug, m.efforts, m.def)));
      menu.el.append(r);
      const m = this.codexModels.find((x) => x.slug === model);
      efforts = m?.efforts ?? (cur?.effort ? [cur.effort] : []);
      def = m?.def;
    } else {
      // one row per family, newest first: every button names the version ("Opus 5.5")
      const all = claudeModels();
      for (const f of [...new Set(all.map((m) => m.family))]) {
        const r = h("div", "row");
        for (const m of all.filter((x) => x.family === f)) r.append(button(m.name, m.id === model, () => this.pickModel(m.id, CLAUDE_EFFORTS)));
        menu.el.append(r);
      }
      efforts = CLAUDE_EFFORTS;
    }
    if (!efforts.length || !model) return;
    menu.el.append(h("div", "hd", t("strip.effort")));
    const r = h("div", "row");
    const effort = cur && cur.model === model ? cur.effort : def;
    for (const e of efforts) r.append(button(e, e === effort, () => { this.apply(agent, model, e); this.closeMenu(); }));
    menu.el.append(r);
  }

  /** A model chosen in the menu: switched to at once with the effort it had (or the model's own default when it lacks
   *  it); the menu stays open for the effort. */
  private pickModel(model: string, efforts: string[], def?: string) {
    const agent = this.menu!.agent, cur = this.current(agent);
    const effort = cur?.effort && efforts.includes(cur.effort) ? cur.effort : def && efforts.includes(def) ? def : efforts.includes("high") ? "high" : efforts[0];
    if (!effort) return;
    this.apply(agent, model, effort);
    this.menu!.model = model;
    this.fillMenu();
  }

  private apply(agent: Agent, model: string, effort: string) {
    this.picks[agent] = { model, effort };
    if (agent === "claude") this.claudeNext = { model, effort, at: Date.now() };
    else this.codex.next = { model, effort };
    this.api.duoSetModel(this.id, agent, model, effort);
    this.drawMeters();
  }

  private closeMenu() {
    this.menu?.el.remove();
    this.menu = undefined;
    document.removeEventListener("pointerdown", this.menuOff, true);
    document.removeEventListener("keydown", this.menuOff, true);
  }

  private empty() {
    const none = !this.msgs.size;
    let hint = this.list.querySelector(".duo-empty");
    if (none && !hint) { hint = h("div", "duo-empty", t("duo.empty")); this.list.insertBefore(hint, this.typing); }
    if (!none) hint?.remove();
  }

  private put(m: DuoMsg): HTMLElement {
    const old = this.msgs.get(m.n);
    const el = h("div", `duo-msg from-${m.from}`);
    const meta = h("div", "duo-meta");
    meta.append(h("b", "", who(m.from)), h("span", "duo-n", `#${m.n}`), h("span", "duo-time", hhmm(m.at)));
    if (m.re != null) {
      const to = this.msgs.get(m.re)?.m;
      const re = h("span", "duo-re", `↪ #${m.re}${to ? " " + who(to.from) : ""}`);
      re.addEventListener("click", (e) => { e.stopPropagation(); this.flash(m.re!); });
      meta.appendChild(re);
    }
    el.append(meta);
    if (m.text) el.appendChild(h("div", "duo-text", m.text));
    if (m.images?.length) {
      const imgs = h("div", "duo-imgs");
      for (const p of m.images) {
        const img = document.createElement("img");
        img.src = fileUrl(p);
        img.title = p;
        img.loading = "lazy";
        img.addEventListener("click", (e) => { e.stopPropagation(); this.view(p); });
        // each image has its own copy icon: the picture itself onto the clipboard
        const cell = h("span", "duo-img");
        const copy = this.copyBtn("duo-imgcopy", t("duo.copyImage"), () => this.api.duoCopyImage(p));
        cell.append(img, copy);
        imgs.appendChild(cell);
      }
      el.appendChild(imgs);
    }
    // audio and video clips play from the chat's copy of the original file
    for (const x of m.media ?? []) {
      const box = h("div", "duo-media");
      const player = document.createElement(x.kind === "video" ? "video" : "audio");
      player.controls = true;
      player.preload = "metadata";
      player.src = fileUrl(x.file);
      player.title = x.file;
      player.addEventListener("click", (e) => e.stopPropagation());
      box.append(player, h("span", "duo-media-len", `${x.kind === "video" ? "▶" : "♪"} ${mmss(x.sec)}`));
      el.appendChild(box);
    }
    // copying the text, and answering a message (an agent's: one's own needs no answer) are their own buttons - a
    // click on the text only selects it (no reply by accident)
    const acts = h("div", "duo-acts");
    if (m.text) acts.appendChild(this.copyBtn("duo-like duo-copy", t("duo.copyText"), async () => {
      await navigator.clipboard.writeText(m.text);
      return true;
    }));
    el.appendChild(acts);
    if (m.from !== "user") {
      const reply = h("button", "duo-like duo-replybtn", `↩ ${t("duo.reply")}`);
      reply.title = t("duo.replyTip");
      reply.addEventListener("click", (e) => { e.stopPropagation(); this.setReply(m.n); });
      acts.appendChild(reply);
      const up = h("button", "duo-like" + (m.like === 1 ? " on" : ""), "👍");
      const down = h("button", "duo-like" + (m.like === -1 ? " on" : ""), "👎");
      up.title = t("duo.like");
      down.title = t("duo.dislike");
      up.addEventListener("click", (e) => { e.stopPropagation(); this.api.duoReact(this.id, m.n, m.like === 1 ? 0 : 1); });
      down.addEventListener("click", (e) => { e.stopPropagation(); this.api.duoReact(this.id, m.n, m.like === -1 ? 0 : -1); });
      acts.append(up, down);
    }
    if (!acts.childElementCount) acts.remove(); // the user's images alone: each image has its own copy icon
    if (old) old.el.replaceWith(el); else this.list.insertBefore(el, this.typing);
    this.msgs.set(m.n, { m, el });
    return el;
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
        b.appendChild(h("span", "duo-copied", t("duo.copied")));
        clearTimeout(timer);
        timer = window.setTimeout(() => { b.classList.remove("done"); b.innerHTML = COPY; }, 1400);
      });
    });
    return b;
  }

  private flash(n: number) {
    const e = this.msgs.get(n)?.el;
    if (!e) return;
    e.scrollIntoView({ block: "center", behavior: "smooth" });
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
      const x = h("button", "duo-unreply", `✕ ${t("duo.cancelReply")}`);
      x.addEventListener("click", () => this.setReply(undefined));
      this.replyBar.replaceChildren(h("span", "", t("duo.replyTo", { n: m.m.n, who: who(m.m.from) })),
        h("span", "duo-quote", m.m.text.replace(/\s+/g, " ").slice(0, 120)), x);
      this.input.focus();
    }
  }

  private async send() {
    if (this.preparing.size) { // clips still being prepared: the message goes once they are ready
      this.say(t("duo.preparing"));
      await Promise.allSettled([...this.preparing]);
    }
    const text = this.input.value.trim();
    const images = this.pending.filter((x) => !x.media).map((x) => x.path);
    const media = this.pending.flatMap((x) => (x.media ? [x.media] : []));
    if (!text && !images.length && !media.length) return;
    this.input.value = "";
    this.pending = [];
    this.thumbs.replaceChildren();
    this.thumbs.hidden = true;
    const re = this.replyTo;
    this.setReply(undefined);
    await this.api.duoPost(this.id, text, re, images, media);
  }

  /** Files pasted, dropped or picked with the paperclip: images as they are, audio and video prepared for the agents. */
  private addFiles(files: File[]) {
    for (const f of files) {
      if (f.type.startsWith("image/") || IMAGE_FILE.test(f.name)) void this.addImage(f);
      else {
        const job = this.addClip(f).catch(() => this.say(t("duo.badMedia", { name: f.name })));
        this.preparing.add(job);
        void job.finally(() => this.preparing.delete(job));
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
  private addPending(item: { path: string; el: HTMLElement; media?: DuoMedia }, tip: string) {
    const x = h("button", "duo-thumb-x", "×");
    x.title = tip;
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
    if (f.size > MAX_BYTES) { this.say(t("duo.tooBig", { name })); return; }
    const el = h("div", "duo-thumb duo-thumb-clip");
    const label = h("span", "duo-clip-label", `${name} …`);
    el.append(label);
    this.thumbs.appendChild(el);
    this.thumbs.hidden = false;
    const drop = (msg?: string) => { el.remove(); this.thumbs.hidden = !this.thumbs.childElementCount; if (msg) this.say(msg); };
    const url = URL.createObjectURL(f);
    try {
      const p = await probe(url);
      if (!p) { drop(t("duo.badMedia", { name })); return; }
      const isVideo = p.v.videoWidth > 0 && !f.type.startsWith("audio/");
      let sec = p.sec;
      if (sec > (isVideo ? MAX_VIDEO_SEC : MAX_AUDIO_SEC)) {
        drop(t(isVideo ? "duo.tooLongVideo" : "duo.tooLongAudio", { name, len: mmss(sec) }));
        return;
      }
      const bytes = new Uint8Array(await f.arrayBuffer());
      let sound: { wav: Uint8Array; sec: number } | undefined;
      try { sound = await toWav(bytes.slice().buffer); } catch { /* a video without sound */ }
      if (!isVideo && !sound) { drop(t("duo.badMedia", { name })); return; }
      if (!sec && sound) sec = sound.sec;
      if (sec > (isVideo ? MAX_VIDEO_SEC : MAX_AUDIO_SEC)) {
        drop(t(isVideo ? "duo.tooLongVideo" : "duo.tooLongAudio", { name, len: mmss(sec) }));
        return;
      }
      const frames = isVideo ? await grabFrames(p.v, sec) : [];
      if (isVideo && !frames.length) { drop(t("duo.badMedia", { name })); return; }
      p.v.removeAttribute("src");
      const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1] || f.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || (isVideo ? "mp4" : "mp3");
      const file = await this.api.saveImage(bytes, ext);
      const audio = sound ? await this.api.saveImage(sound.wav, "wav") : undefined;
      const shots: string[] = [];
      for (const b of frames) shots.push(await this.api.saveImage(new Uint8Array(await b.arrayBuffer()), "jpg"));
      if (!el.isConnected) return; // removed while it was being prepared
      const media: DuoMedia = { kind: isVideo ? "video" : "audio", file, sec, ...(audio ? { audio } : {}), ...(shots.length ? { frames: shots } : {}) };
      label.textContent = `${isVideo ? "▶" : "♪"} ${mmss(sec)}`;
      label.title = name;
      if (shots[0]) {
        const img = document.createElement("img");
        img.src = fileUrl(shots[0]);
        el.prepend(img);
      }
      this.addPending({ path: file, el, media }, t("duo.removeClip"));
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
    const saved = await this.api.saveImage(new Uint8Array(await f.arrayBuffer()), ext);
    const el = h("div", "duo-thumb");
    const img = document.createElement("img");
    img.src = fileUrl(saved);
    el.append(img);
    this.thumbs.appendChild(el);
    this.thumbs.hidden = false;
    this.addPending({ path: saved, el }, t("duo.removeImage"));
  }

  /** An image of the chat, large, over this tab (a click or Esc closes it). */
  private view(p: string) {
    const back = h("div", "duo-view");
    const img = document.createElement("img");
    img.src = fileUrl(p);
    back.title = t("duo.closeImage");
    back.appendChild(img);
    const close = () => { document.removeEventListener("keydown", key, true); back.remove(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || getComputedStyle(back).visibility === "hidden") return;
      e.preventDefault(); e.stopPropagation(); close();
    };
    back.addEventListener("click", close);
    document.addEventListener("keydown", key, true);
    this.page.appendChild(back);
  }

  private scrollEnd() { this.list.scrollTop = this.list.scrollHeight; }
}
