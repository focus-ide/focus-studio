// Focus Duo: the second agent's terminal (Codex, ChatGPT) under Claude's, the work area's panels (Board, Result, Chat)
// and the shared chat of the two agents and the user with each agent's limits and context. Focus (main) keeps the chat
// and each agent's read cursor; what came while an agent worked goes into its terminal in one go when its turn is over
// (the user's word at once, mid-turn, unless a menu waits for the person there); the agents post with the lens MCP tool chat_post and read with chat_history.
import { t } from "./i18n.js";
import { terminalTheme } from "./skins.js";
import { claudeModels, claudeModelName, CLAUDE_EFFORTS, type Limits, type ModelInfo } from "./statusStrip.js";
import { DuoResult, type ResultApi } from "./duoResult.js";
import { DuoPanels } from "./duoPanels.js";
import { DuoBoard, type BoardApi, type BoardRef } from "./duoBoard.js";
import { parsePrompt, type CliPrompt, type PromptOption } from "./cliPrompt.js";

declare const Terminal: any;
declare const FitAddon: any;

export type DuoFrom = "user" | "claude" | "codex";
type Agent = "claude" | "codex";
/** An audio or video clip of a message: the original file, its sound (16 kHz mono WAV), a video's frames (JPEG). */
export interface DuoMedia { kind: "audio" | "video"; file: string; sec: number; audio?: string; frames?: string[]; w?: number; h?: number }
/** dims: each image's width and height (as `images`; [0, 0] unknown; a message kept before them has none). */
export interface DuoMsg {
  n: number; from: DuoFrom; text: string; at: number; re?: number; like?: 1 | -1; images?: string[]; dims?: [number, number][]; media?: DuoMedia[];
}
/** A model and effort level picked for an agent. */
export interface DuoModel { model: string; effort: string }
/** Codex's own numbers from its session file: context used (%), limit windows, working or not, its model and effort
 *  (next: a switch the user picked that waits for Codex to be free). */
export interface CodexInfo {
  ctx?: number | null; wins?: { minutes: number; pct: number; resets: number }[]; busy?: boolean;
  model?: string; effort?: string; next?: DuoModel | null;
  /** Codex waits for the person in its terminal (its own terminal state "blocked"); ask: its words about it. */
  blocked?: boolean; ask?: string;
}

/** What an agent's CLI waits for: the menu read off its screen (null: a wait the screen does not show as a menu);
 *  answered: the person's click, shown until the screen moves on. */
interface AskState {
  prompt: CliPrompt | null;
  flag: boolean;
  timer?: number;
  answered?: { text: string; sig: string; at: number };
  busy?: boolean;
  /** Waiting as last drawn. */
  on?: boolean;
  hold?: number;
  /** The ticks the person set on a checkbox menu (by option index), kept while the same menu shows. */
  picks?: { sig: string; on: Set<number> };
  el?: HTMLElement;
  key?: string;
  notified?: string;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UP = "\x1b[A", DOWN = "\x1b[B";
/** A model Codex offers ("codex debug models"): slug, full name with version, its effort levels and default. */
export interface CodexModel { slug: string; name: string; efforts: string[]; def?: string; input: string[] }

export interface DuoApi extends ResultApi, BoardApi {
  duoChat(id: string): Promise<DuoMsg[]>;
  duoPost(id: string, text: string, re?: number, images?: string[], media?: DuoMedia[]): Promise<unknown>;
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
  /** A chat image onto the clipboard as an image. */
  duoCopyImage(file: string): Promise<boolean>;
  /** A chat image's small copy to show in the chat (made by Focus the first time; a GIF or a small image: itself). */
  duoThumb(file: string): Promise<string>;
  duoReact(id: string, n: number, like: 1 | -1 | 0): void;
  /** The agents showing a menu or question for the person on their screens (nothing is typed into those). */
  duoWaits(id: string, who: Agent[]): void;
  codexStart(id: string, cols: number, rows: number): void;
  codexInput(id: string, data: string): void;
  /** Keys into the tab's Claude (its terminal's input). */
  writePty(id: string, data: string): void;
  codexResize(id: string, cols: number, rows: number): void;
  codexModels(): Promise<CodexModel[]>;
  duoModels(id: string): Promise<{ claude?: DuoModel; codex?: DuoModel }>;
  duoSetModel(id: string, agent: Agent, model: string, effort: string): void;
  /** Agents the person disconnected from the chat (they work on; nothing of the chat reaches them). */
  duoPaused(id: string): Promise<{ claude?: boolean; codex?: boolean }>;
  duoPause(id: string, agent: Agent, paused: boolean): void;
  /** The autopause (on for every agent unless the person turned it off) and what it holds. */
  duoAuto(id: string): Promise<DuoAuto>;
  duoSetAuto(id: string, agent: Agent, on: boolean): void;
  duoLayout(id: string): Promise<unknown>;
  duoSetLayout(id: string, layout: unknown): void;
}

/** Limits of a clip in the chat (fixed): file size, audio and video length, video frames (one a second, at most this many). */
const MAX_BYTES = 100 * 1024 * 1024, MAX_AUDIO_SEC = 300, MAX_VIDEO_SEC = 120, MAX_FRAMES = 90, FRAME_W = 384;
const MEDIA_FILE = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba|webm|mp4|m4v|mov|mkv|ogv|avi)$/i;
const CLIP = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 7.5 8 13a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3L6.4 11.2a1.2 1.2 0 0 1-1.7-1.7L10 4.2"/></svg>';
const COPY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.6"/><path d="M10.5 3.2V3A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.3"/></svg>';
const PAUSE = '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="4" y="3" width="2.6" height="10" rx=".8"/><rect x="9.4" y="3" width="2.6" height="10" rx=".8"/></svg>';
const PLAY = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5 2.9v10.2a.8.8 0 0 0 1.2.7l8-5.1a.8.8 0 0 0 0-1.4l-8-5.1A.8.8 0 0 0 5 2.9Z"/></svg>';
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
/** The largest a chat picture shows (.duo-imgs img in style.css) and a video (.duo-media video): each cell gets its
 *  final size from the picture's known size before anything loads, so nothing moves as pictures come and go. */
const IMG_W = 180, IMG_H = 130, VIDEO_H = 220;
/** Messages drawn when the chat opens, and how many more each time the view nears the top. */
const FIRST_MSGS = 150, MORE_MSGS = 100;
/** Pictures within this of the view (the list's height: two and a half screens up and down) have their thumbnails;
 *  farther ones drop them, so their decoded pixels can go. */
const IMG_MARGIN = "250% 0px 250% 0px";
/** Chat image -> its thumbnail's path (asked of Focus once per run). */
const thumbFor = new Map<string, Promise<string>>();
/** A reference to board items in a message: [board: <what> #id #id] - "board" as the language of the chat had it then
 *  (duo.refWord: both words are here), <what> for the person (kind and text), the ids for the agents and for the chip. */
const REF = /\[(?:board|доска): ([^[\]#\n]*?)((?:[\s,]*#[\w-]+)+)\s*\]/gi; // i18n-ignore: the word in both languages
/** A board item's kind as a reference names it. */
const REF_KIND: Record<string, string> = { image: "duo.refImage", card: "duo.refCard", note: "duo.refNote", text: "duo.refText",
  frame: "duo.refFrame", magicframe: "duo.refFrame", arrow: "duo.refArrow", line: "duo.refLine", rectangle: "duo.refShape",
  diamond: "duo.refShape", ellipse: "duo.refShape", freedraw: "duo.refDrawing" };
/** A text for a reference: one line, without the reference's own marks ([ ] # « »), at most 40 characters. */
const refText = (s: string) => {
  const x = s.replace(/[[\]#«»\s]+/g, " ").trim();
  return x.length > 40 ? `${x.slice(0, 39).trimEnd()}…` : x;
};
/** The chip's mark: a small board. */
const BOARD = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="2" width="13" height="9.5" rx="1.5"/><path d="M4.5 8.5 7 6l2 2 2.5-2.5M6 14.5l2-3 2 3"/></svg>';
/** The autopause as main keeps it: agents it is off for, and the agents it holds (which limit, how full, until when
 *  in unix seconds, whether it put the pause on and stopped the turn). */
export interface DuoAuto {
  off?: Partial<Record<Agent, true>>;
  hold?: Partial<Record<Agent, { kind: "five" | "week"; pct: number; until: number; paused?: true; stopped?: true }>>;
}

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

/** Smaller than this the terminal's box is squeezed (hidden, collapsed, not laid out), not a size to work in. */
const MIN_COLS = 10, MIN_ROWS = 3;
/** Lines kept above the screen in the Duo's terminals. */
export const DUO_SCROLLBACK = 500;
/** A terminal's box changing (a divider dragged, the window resized) is fitted once it has been still this long. */
export const FIT_QUIET_MS = 120;

/** Fits a terminal to its box once its size really changed, never to a squeezed box: it keeps its last real size then.
 *  Every change resizes its program's pty, and Claude reprints its whole transcript on a width change. */
export function fitTerminal(term: any, fit: any) {
  let d: { cols: number; rows: number } | undefined;
  try { d = fit.proposeDimensions(); } catch { return; }
  if (!d || !(d.cols >= MIN_COLS && d.rows >= MIN_ROWS)) return;
  if (d.cols !== term.cols || d.rows !== term.rows) { try { fit.fit(); } catch { /* not laid out */ } }
  keepAtEnd(term);
}

/** A terminal at the end of its output shows the end: its scrollbar is put back there too (it can drift while the
 *  terminal is hidden, and the next wheel turn would then jump to the top). Scrolled up by the person: left alone. */
export function keepAtEnd(term: any) {
  const b = term.buffer?.active;
  if (!b || b.viewportY < b.baseY) return;
  const vp = term.element?.querySelector(".xterm-viewport") as HTMLElement | null;
  if (vp && vp.scrollHeight - vp.clientHeight - vp.scrollTop > 1) vp.scrollTop = vp.scrollHeight;
}

export class DuoPane {
  /** Codex terminal frame (goes into the left column under Claude's) and the chat column (the right part). */
  readonly codexBox = h("div", "term duo-codex");
  readonly codexHead = h("div", "duo-label", "");
  readonly claudeHead = h("div", "duo-label", "");
  readonly chat = h("section", "duo-chat");
  private readonly chatHead = h("div", "duo-phead");
  /** The Duo project's actions at (x, y) - the tab sets it. */
  onMenu?: (x: number, y: number) => void;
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
  /** The messages drawn: only the chat's tail, from all[shown] on (older ones are drawn as the view nears the top). */
  private readonly msgs = new Map<number, { m: DuoMsg; el: HTMLElement }>();
  /** The whole chat in order, and by number. */
  private all: DuoMsg[] = [];
  private readonly byN = new Map<number, DuoMsg>();
  private shown = 0;
  /** Loads and drops the pictures' thumbnails as they come near the view and go far from it. */
  private readonly pics: IntersectionObserver;
  private replyTo?: number;
  private claude = { ctx: null as number | null, limits: undefined as Limits | undefined, busy: false, model: undefined as ModelInfo | undefined };
  private codex: CodexInfo = {};
  /** The user's picks per agent (kept with the tab); Claude's waits shown until its status line reports it. */
  private picks: { claude?: DuoModel; codex?: DuoModel } = {};
  /** /compact asked for while the agent worked: typed in when it is free. */
  private compactNext: Partial<Record<Agent, boolean>> = {};
  /** Agents the person disconnected from the chat (main keeps it; the window shows what it says). */
  private paused: Partial<Record<Agent, boolean>> = {};
  private auto: DuoAuto = {};
  private ctxMenu?: { el: HTMLElement; agent: Agent; btn: HTMLElement };
  private readonly ctxMenuOff = (e: Event) => {
    const m = this.ctxMenu;
    if (!m) return;
    if (e instanceof KeyboardEvent ? e.key === "Escape" : !m.el.contains(e.target as Node) && !m.btn.contains(e.target as Node)) this.closeCtxMenu();
  };
  private claudeNext?: DuoModel & { at: number };
  private codexModels: CodexModel[] = [];
  private menu?: { el: HTMLElement; agent: Agent; btn: HTMLElement; model?: string };
  private readonly menuOff = (e: Event) => {
    if (!this.menu) return;
    if (e instanceof KeyboardEvent ? e.key === "Escape" : !this.menu.el.contains(e.target as Node) && !this.menu.btn.contains(e.target as Node)) this.closeMenu();
  };
  private started = false;
  /** Each agent's CLI waiting for the person: its menu as a card in the chat. */
  private readonly asks: Record<Agent, AskState> = { claude: { prompt: null, flag: false }, codex: { prompt: null, flag: false } };
  private claudeTerm?: any;
  private waitingWas = "";
  /** Who waits for the person changed (the tab's look), or a new question came (fresh: a system notification). */
  onWait?: (who: Agent[], fresh?: { agent: Agent; text: string }) => void;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: DuoApi, font: number) {
    this.claudeHead.textContent = t("duo.claude");
    this.codexHead.textContent = t("duo.codex");
    this.term = new Terminal({
      // the chat holds the conversation; a long scrollback here only makes every reflow slower
      fontFamily: "Cascadia Mono, Menlo, Consolas, monospace", fontSize: font, cursorBlink: true, scrollback: DUO_SCROLLBACK,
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
    this.term.onWriteParsed(() => this.scanSoon("codex"));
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
    // "⋯" at the chat header's right: the Duo project's actions (export, rename, folder…), the same as the tab's right click
    const more = h("button", "duo-pmore", "⋯");
    more.title = t("duo.actions");
    more.addEventListener("mousedown", (e) => e.stopPropagation()); // the header drags the panel; the button does not
    more.addEventListener("click", (e) => {
      e.stopPropagation();
      const r = more.getBoundingClientRect();
      this.onMenu?.(r.left, r.bottom + 2);
    });
    this.chatHead.append(h("span", "duo-ptitle", t("duo.chat")), more);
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
    this.board.onRef = (items) => this.insertRef(items);
    this.panels = new DuoPanels(page, {
      board: { root: this.board.root, head: this.board.head },
      result: { root: this.result.root, head: this.result.head },
      chat: { root: this.chat, head: this.chatHead },
    });
    this.panels.onChange = (l) => api.duoSetLayout(id, l);
    void api.duoLayout(id).then((l) => this.panels.apply(l)).catch(() => undefined);
    this.drawMeters();
    this.pics = new IntersectionObserver((es) => { for (const e of es) this.picture(e.target as HTMLImageElement, e.isIntersecting); },
      { root: this.list, rootMargin: IMG_MARGIN });
    this.list.addEventListener("scroll", () => this.fill(), { passive: true });
    void api.duoChat(id).then((all) => {
      // a message that came meanwhile is newer than the loaded copy
      for (const m of this.all) all = [...all.filter((x) => x.n !== m.n), m];
      this.all = all.sort((a, b) => a.n - b.n);
      this.byN.clear();
      for (const m of this.all) this.byN.set(m.n, m);
      for (const { el } of this.msgs.values()) { this.unwatch(el); el.remove(); }
      this.msgs.clear();
      this.shown = Math.max(0, this.all.length - FIRST_MSGS);
      for (const m of this.all.slice(this.shown)) this.put(m);
      this.empty();
      this.scrollEnd();
      this.fill();
    });
    void api.duoModels(id).then((p) => { this.picks = p ?? {}; this.drawMeters(); });
    void api.duoPaused(id).then((p) => this.setPaused(p)).catch(() => undefined);
    void api.duoAuto(id).then((a) => this.setAuto(a)).catch(() => undefined);
    void (codexModelsOnce ??= api.codexModels().then((l) => { if (!l.length) codexModelsOnce = undefined; return l; }))
      .then((l) => { this.codexModels = l; this.drawMeters(); if (this.menu?.agent === "codex") this.fillMenu(); });
  }

  /** Starts Codex once the tab's folder and server are up. */
  start() {
    if (this.started) return;
    this.started = true;
    this.refit(true);
    this.api.codexStart(this.id, this.term.cols, this.term.rows);
  }

  write(d: string) { this.term.write(d); this.watchAsk(d); }

  /** An agent asking at its start whether to trust the Duo's folder (a new folder asks once): the terminals slide out,
   *  the user answers there. */
  private readonly born = Date.now();
  watchAsk(d: string) { if (Date.now() - this.born < 120_000 && /trust/i.test(d)) this.panels.setTerms(true); }
  exited(code: number) { this.term.write(`\r\n\x1b[90m[${t("duo.codexExited", { code })}]\x1b[0m\r\n`); }

  /** now: at once (before starting Codex, the terminals just came out); else once the box stops changing. */
  refit(now = false) {
    clearTimeout(this.fitTimer);
    if (!now) { this.fitTimer = window.setTimeout(() => this.refit(true), FIT_QUIET_MS); return; }
    if (!this.page.classList.contains("on") || !DuoPane.termsOut(this.page)) return;
    fitTerminal(this.term, this.fit);
  }
  private fitTimer = 0;
  /** The terminals are out and still (hidden or sliding, a fit would squeeze them to nothing). */
  static termsOut(page: HTMLElement) { return !page.classList.contains("terms-off") && !page.classList.contains("terms-sliding"); }
  setFont(px: number) { if (this.term.options.fontSize !== px) { this.term.options.fontSize = px; this.refit(); } }
  setTheme() { try { this.term.options.theme = terminalTheme(this.page); } catch { /* disposed */ } }
  focus() { this.input.focus(); }
  dispose() {
    this.closeMenu();
    clearTimeout(this.fitTimer);
    for (const s of Object.values(this.asks)) { clearTimeout(s.timer); clearTimeout(s.hold); }
    try { this.term.dispose(); } catch { /* gone */ }
    this.result.dispose(); this.board.dispose();
    this.pics.disconnect();
  }

  setPaused(p: { claude?: boolean; codex?: boolean } | undefined) {
    this.paused = { claude: !!p?.claude, codex: !!p?.codex };
    this.drawMeters();
  }
  setAuto(a: DuoAuto | undefined) {
    this.auto = a ?? {};
    this.drawMeters();
  }
  setClaudeCtx(ctx: number | null) { this.claude.ctx = ctx; this.drawMeters(); }
  setClaudeLimits(l: Limits) { this.claude.limits = l; this.drawMeters(); }
  setClaudeBusy(busy: boolean) { this.claude.busy = busy; this.drawMeters(); }
  /** Claude's Notification hook: it waits for the person (a permission prompt, a question). */
  setClaudeWait(on: boolean) {
    if (this.asks.claude.flag === on) return;
    this.asks.claude.flag = on;
    this.scan("claude");
  }
  /** Claude's terminal: its screen is read for a menu on every change (a little later, at most every 150 ms). */
  watchClaude(term: any) {
    this.claudeTerm = term;
    term.onWriteParsed(() => this.scanSoon("claude"));
  }
  setCodex(info: CodexInfo) {
    this.codex = { ...this.codex, ...info };
    if (!("next" in info)) this.codex.next = undefined;
    this.asks.codex.flag = !!this.codex.blocked;
    this.scan("codex", false);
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
    const atEnd = this.atEnd(), fresh = !this.byN.has(m.n);
    this.byN.set(m.n, m);
    if (fresh) this.all.push(m); else this.all[this.all.findIndex((x) => x.n === m.n)] = m;
    if (!fresh && !this.msgs.has(m.n)) return; // a like on a message not drawn yet: it is drawn with it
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
      const waits = this.waiting(agent);
      if (waits) name.title = t("duo.waitsYou", { who: who(agent) });
      // the context chip is a button: one item, /compact (sent at once, or when the agent is free)
      const ctxBtn = (n: number) => {
        const b = h("button", "duo-win duo-ctx" + (this.compactNext[agent] ? " wait" : ""),
          t("duo.ctx", { n: Math.round(n) }) + (this.compactNext[agent] ? ` · ${t("duo.compactWait")}` : ""));
        b.title = t("duo.ctxTip", { who: who(agent) });
        b.addEventListener("click", () => (this.ctxMenu?.agent === agent ? this.closeCtxMenu() : this.openCtxMenu(agent, b)));
        if (this.ctxMenu?.agent === agent) this.ctxMenu.btn = b;
        return b;
      };
      // play/pause: shows what a click does (pause while connected); paused, the chat does not reach the agent
      const off = !!this.paused[agent], pause = h("button", "duo-pause");
      pause.innerHTML = off ? PLAY : PAUSE;
      pause.title = t(off ? "duo.resumeTip" : "duo.pauseTip", { who: who(agent) });
      pause.addEventListener("click", () => this.api.duoPause(this.id, agent, !off));
      // the autopause's toggle, left of it: on, the agent is paused near the end of its usage limits and let go when
      // they renew; a pause it put on frames both in blue
      const autoOn = !this.auto.off?.[agent], hold = this.auto.hold?.[agent];
      const auto = h("button", "duo-auto" + (autoOn ? " on" : ""), "A");
      auto.title = t(autoOn ? "duo.autoOnTip" : "duo.autoOffTip", { who: who(agent) });
      auto.setAttribute("aria-pressed", String(autoOn));
      auto.addEventListener("click", () => this.api.duoSetAuto(this.id, agent, !autoOn));
      const held = !!hold?.paused && off;
      if (hold) {
        const d = new Date(hold.until * 1000), today = d.toDateString() === new Date().toDateString();
        const note = t("duo.autoHeldTip", { who: who(agent), limit: t(hold.kind === "five" ? "duo.limitFive" : "duo.limitWeek"),
          n: Math.round(hold.pct), when: today ? hhmm(d.getTime()) : d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }) +
          (hold.stopped ? "\n" + t("duo.autoStopped") : "");
        auto.title += "\n" + note;
        if (held) pause.title = note + "\n" + pause.title;
      }
      pause.setAttribute("aria-label", pause.title);
      el.classList.toggle("paused", off);
      const pair = h("span", "duo-pair" + (held ? " held" : ""));
      pair.append(auto, pause);
      el.replaceChildren(pair,
        h("span", "duo-dot" + (waits ? " wait" : busy ? " busy" : ""), ""), name, mdl, ...wins,
        ...(typeof ctx === "number" ? [ctxBtn(ctx)] : []));
    };
    this.flushCompact();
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
      // an agent waiting for the person: its card in place of "typing…"
      const card = this.askCard(a);
      if (card) {
        if (this.typing.querySelector(`.duo-tbub.from-${a}`)) this.typing.querySelector(`.duo-tbub.from-${a}`)!.remove();
        if (!card.isConnected) { if (a === "claude") this.typing.prepend(card); else this.typing.append(card); changed = true; }
        continue;
      }
      const on = (a === "claude" ? this.claude.busy : !!this.codex.busy) && now >= this.typingHold[a];
      const was = this.typing.querySelector<HTMLElement>(`.duo-tbub.from-${a}`);
      if (on && !was) {
        const b = h("div", `duo-tbub from-${a}`);
        const dots = h("span", "duo-dots");
        dots.append(h("i"), h("i"), h("i"));
        // "Стоп" interrupts this agent's turn: Esc, as the tab's Stop does for Claude and as Codex's "esc to interrupt"
        // says (the bubble goes once the agent is free: Claude's "Interrupted", Codex's turn_aborted)
        const stop = h("button", "duo-tstop", t("duo.stop"));
        stop.title = t("duo.stopTip", { who: who(a) });
        stop.addEventListener("click", (e) => { e.stopPropagation(); this.keys(a, "\x1b"); });
        b.append(h("span", "", t("duo.typing", { who: who(a) })), dots, stop);
        if (a === "claude") this.typing.prepend(b); else this.typing.append(b);
        changed = true;
      } else if (!on && was) { was.remove(); changed = true; }
    }
    this.typing.hidden = !this.typing.childElementCount;
    if (changed && atEnd) this.scrollEnd();
  }

  private atEnd() { return this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40; }

  // ---------- an agent waiting for the person in its CLI: its menu as a card, answered with the CLI's own keys ----------

  /** Waits for the person: a menu on its screen, or its own signal (Claude's Notification hook, Codex's "blocked"). */
  private waiting(a: Agent) { const s = this.asks[a]; return !!s.prompt || s.flag; }

  private scanSoon(a: Agent) {
    const s = this.asks[a];
    if (s.timer !== undefined) return;
    s.timer = window.setTimeout(() => { s.timer = undefined; this.scan(a); }, 150);
  }

  /** The bottom screen of an agent's terminal (hidden terminals keep their buffer and size). */
  private screen(a: Agent): string[] {
    const term = a === "codex" ? this.term : this.claudeTerm;
    if (!term) return [];
    const b = term.buffer.active, out: string[] = [];
    for (let y = 0; y < term.rows; y++) out.push(b.getLine(b.baseY + y)?.translateToString(true) ?? "");
    return out;
  }

  private read(a: Agent): CliPrompt | null {
    try { return parsePrompt(this.screen(a)); } catch { return null; }
  }

  /** The screen changed: the menu read again; the card, the dot and the tab follow it. */
  private scan(a: Agent, draw = true) {
    const s = this.asks[a];
    const was = s.prompt?.sig ?? "";
    s.prompt = this.read(a);
    const now = s.prompt?.sig ?? "", on = this.waiting(a);
    if (was === now && s.on === on && !s.answered) {
      if (s.prompt && s.el && !s.busy) this.markCursor(s);
      return;
    }
    s.on = on;
    if (draw) this.drawMeters(); else this.drawTyping();
    this.tellWait(a);
  }

  /** The tab hears who waits; a new question (not one already told) goes out once as a notification. */
  private tellWait(a: Agent) {
    const who_ = (["claude", "codex"] as Agent[]).filter((x) => this.waiting(x));
    const key = who_.join(",");
    const s = this.asks[a];
    let fresh: { agent: Agent; text: string } | undefined;
    // once per question: the wait's first sign, then only a different menu after one already told ("*": told by the
    // hook or Codex's own signal before its menu was read)
    if (this.waiting(a)) {
      const q = s.prompt?.sig;
      if (s.notified === undefined || (q && s.notified !== "*" && s.notified !== q)) {
        fresh = { agent: a, text: s.prompt?.title || (a === "codex" ? this.codex.ask ?? "" : "") };
      }
      s.notified = q ?? (s.notified || "*");
    } else s.notified = undefined;
    // Focus types the person's words into a working agent at once, but never into a menu on its screen
    if (key !== this.waitingWas) this.api.duoWaits(this.id, who_);
    if (key === this.waitingWas && !fresh) return;
    this.waitingWas = key;
    this.onWait?.(who_, fresh);
  }

  /** The card of an agent that waits (or was just answered); null when it does not wait. Built anew only when the
   *  question changes, so a word being typed into its field stays. */
  private askCard(a: Agent): HTMLElement | null {
    const s = this.asks[a], p = s.prompt, now = Date.now();
    // after a click: "answered: …" until the screen moves on (at least a moment; back to the card if nothing moved)
    if (s.answered) {
      const same = p?.sig === s.answered.sig;
      if ((same && now - s.answered.at < 4000) || now - s.answered.at < 1200) {
        const key = `ans:${s.answered.at}`;
        if (s.key !== key) {
          s.el?.remove();
          s.el = h("div", `duo-ask from-${a} answered`);
          s.el.append(h("div", "duo-ask-head", t("duo.askAnswered", { what: s.answered.text })));
          s.key = key;
        }
        clearTimeout(s.hold);
        s.hold = window.setTimeout(() => this.drawTyping(), (same ? 4050 : 1250) - (now - s.answered.at));
        return s.el ?? null;
      }
      s.answered = undefined;
    }
    if (!this.waiting(a)) { s.el?.remove(); s.el = undefined; s.key = undefined; return null; }
    const key = p ? `p:${p.sig}` : `w:${a === "codex" ? this.codex.ask ?? "" : ""}`;
    if (s.key === key && s.el) return s.el;
    s.el?.remove();
    s.key = key;
    s.el = p ? this.promptCard(a, p) : this.plainCard(a);
    return s.el;
  }

  /** A wait the screen does not show as a menu: it says so and opens the terminals. */
  private plainCard(a: Agent): HTMLElement {
    const el = h("div", `duo-ask from-${a}`);
    el.append(this.askHead(a));
    const ask = a === "codex" ? this.codex.ask : undefined;
    if (ask) el.append(h("div", "duo-ask-q", ask));
    el.append(h("div", "duo-ask-note", t("duo.askInTerm")));
    const open = h("button", "duo-ask-opt", t("duo.askOpenTerms"));
    open.addEventListener("click", () => this.panels.setTerms(true));
    const row = h("div", "duo-ask-opts");
    row.append(open);
    el.append(row);
    return el;
  }

  private askHead(a: Agent): HTMLElement {
    const head = h("div", "duo-ask-head");
    head.append(h("span", "duo-ask-dot"), h("b", "", t("duo.waitsYou", { who: who(a) })));
    const term = h("button", "duo-ask-term", t("duo.askTerm"));
    term.title = t("duo.askTermTip");
    term.addEventListener("click", () => this.panels.setTerms(true));
    head.append(term);
    return head;
  }

  /** The menu as the CLI shows it: the question, what it is about, its options as buttons (checkboxes and "Done" for
   *  several), a field for words when an option takes them. */
  private promptCard(a: Agent, p: CliPrompt): HTMLElement {
    const s = this.asks[a];
    const el = h("div", `duo-ask from-${a}`);
    el.append(this.askHead(a));
    if (p.title) el.append(h("div", "duo-ask-q", p.title));
    if (p.about.trim()) {
      const pre = h("pre", "duo-ask-about", p.about);
      el.append(pre);
      if (p.about.split("\n").length > 6 || p.about.length > 420) {
        pre.classList.add("cut");
        const more = h("button", "duo-ask-more", t("duo.askMore"));
        more.addEventListener("click", () => { const cut = pre.classList.toggle("cut"); more.textContent = t(cut ? "duo.askMore" : "duo.askLess"); });
        el.append(more);
      }
    }
    const opts = h("div", "duo-ask-opts" + (p.multi ? " multi" : ""));
    const wordsFor = p.options.find((o) => o.free && !o.no) ?? p.options.find((o) => o.free) ?? p.options.find((o) => o.no);
    if (p.multi) {
      if (s.picks?.sig !== p.sig) s.picks = { sig: p.sig, on: new Set(p.options.filter((o) => o.checked).map((o) => o.index)) };
      const picks = s.picks;
      for (const o of p.options.filter((x) => x.checked !== undefined)) {
        const lab = h("label", "duo-ask-check");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = picks.on.has(o.index);
        box.addEventListener("change", () => { if (box.checked) picks.on.add(o.index); else picks.on.delete(o.index); });
        lab.append(box, h("span", "", o.label));
        if (o.hint) lab.title = o.hint;
        opts.append(lab);
      }
      const done = h("button", "duo-ask-opt def", t("duo.askDone"));
      done.addEventListener("click", () => void this.answerMulti(a, p, words()));
      opts.append(done);
    } else {
      for (const o of p.options) {
        const b = h("button", "duo-ask-opt" + (o.index === p.cursor ? " def" : ""), o.label);
        b.dataset.i = String(o.index);
        if (o.hint) b.title = o.hint;
        b.addEventListener("click", () => {
          if (o === wordsFor && o.free && !o.no && !words()) { field?.focus(); return; } // "Type something": the words first
          void this.answer(a, p, o, o === wordsFor ? words() : "");
        });
        opts.append(b);
      }
    }
    el.append(opts);
    // words: for "Type something", or a "No" that goes on with what to do instead
    let field: HTMLInputElement | undefined;
    const words = () => field?.value.trim() ?? "";
    if (wordsFor) {
      const row = h("div", "duo-ask-words");
      field = document.createElement("input");
      field.type = "text";
      field.placeholder = t(wordsFor.no ? "duo.askInstead" : "duo.askOwn");
      const go = h("button", "duo-ask-opt", t(wordsFor.no ? "duo.askNoSay" : "duo.send"));
      const send = () => { if (words()) void (p.multi ? this.answerMulti(a, p, words()) : this.answer(a, p, wordsFor, words())); };
      go.addEventListener("click", send);
      field.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); send(); } });
      row.append(field, go);
      el.append(row);
    }
    if (p.footer) el.append(h("div", "duo-ask-foot", p.footer));
    return el;
  }

  /** The CLI's cursor moved (the person used the terminal): the card's default follows it. */
  private markCursor(s: AskState) {
    const c = s.prompt?.cursor;
    for (const b of Array.from(s.el?.querySelectorAll<HTMLElement>(".duo-ask-opt[data-i]") ?? [])) b.classList.toggle("def", Number(b.dataset.i) === c);
  }

  private keys(a: Agent, d: string) { if (a === "codex") this.api.codexInput(this.id, d); else this.api.writePty(this.id, d); }

  /** The same menu is still on the screen (a click on a card the CLI has already left does nothing). */
  private stillShown(a: Agent, p: CliPrompt): CliPrompt | null {
    const now = this.read(a);
    return now && now.sig === p.sig ? now : null;
  }

  /** The cursor onto an option with the arrow keys, one key at a time, checked on the screen. */
  private async moveTo(a: Agent, p: CliPrompt, i: number): Promise<boolean> {
    for (let tries = 0; tries < 3; tries++) {
      const now = this.stillShown(a, p);
      if (!now) return false;
      const d = i - now.cursor;
      if (!d) return true;
      for (let k = 0; k < Math.abs(d); k++) { this.keys(a, d > 0 ? DOWN : UP); await sleep(45); }
      await sleep(220);
    }
    return this.stillShown(a, p)?.cursor === i;
  }

  /** Words typed into the agent's input as a paste, then Enter. */
  private async typeWords(a: Agent, text: string) {
    this.keys(a, `\x1b[200~${text}\x1b[201~`);
    await sleep(150);
    this.keys(a, "\r");
  }

  /** One option clicked: its own key as the CLI shows it (Codex: "(y)", "(p)", "(esc)"; else its number; an unnumbered
   *  menu: the arrows and Enter). Words go along: into "Type something" itself, or after a "No" as the next message. */
  private async answer(a: Agent, p: CliPrompt, o: PromptOption, text: string) {
    const s = this.asks[a];
    if (s.busy) return;
    const now = this.stillShown(a, p);
    if (!now) { this.scan(a); return; }
    s.busy = true;
    try {
      s.answered = { text: o.label + (text ? ` — ${text}` : ""), sig: p.sig, at: Date.now() };
      this.drawTyping();
      if (o.free && !o.no && text) { // the option is a text field of the menu: go onto it and type
        if (await this.moveTo(a, now, o.index)) { await sleep(150); await this.typeWords(a, text); }
        return;
      }
      const k = o.key && a === "codex" ? (o.key === "esc" ? "\x1b" : /^[a-z]$/.test(o.key) ? o.key : "") : "";
      if (k) this.keys(a, k);
      else if (o.num !== undefined && o.num <= 9) this.keys(a, String(o.num));
      else if (await this.moveTo(a, now, o.index)) this.keys(a, "\r");
      else return;
      if (text) { await sleep(900); await this.typeWords(a, text); } // after a no: what to do instead, as its next message
    } finally {
      s.busy = false;
      window.setTimeout(() => this.scan(a), 300);
    }
  }

  /** Checkboxes: each one to change gets the cursor and Space (Enter when Space did not tick it), each checked on the
   *  screen; then its "Submit" option. Anything the screen does not confirm: the terminals open for the rest. */
  private async answerMulti(a: Agent, p: CliPrompt, text: string) {
    const s = this.asks[a], picks = s.picks;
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
        s.answered = { text: p.options.filter((o) => picks.on.has(o.index)).map((o) => o.label).join(", ") || t("duo.askNone"), sig: p.sig, at: Date.now() };
        this.keys(a, "\r");
      } else ok = false;
    } finally {
      s.busy = false;
      if (!ok) this.panels.setTerms(true); // the rest by hand, in the terminal
      window.setTimeout(() => this.scan(a), 300);
    }
  }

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
    this.closeCtxMenu();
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

  /** The context chip's menu: its one item types /compact into that agent's CLI. */
  private openCtxMenu(agent: Agent, btn: HTMLElement) {
    this.closeCtxMenu();
    this.closeMenu();
    const el = h("div", "mdl-menu duo-ctx-menu");
    const b = h("button", "", "/compact");
    b.title = t("duo.ctxTip", { who: who(agent) });
    b.addEventListener("click", () => { this.closeCtxMenu(); this.compact(agent); });
    el.append(b);
    this.ctxMenu = { el, agent, btn };
    document.body.appendChild(el);
    const r = btn.getBoundingClientRect();
    el.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - el.offsetWidth - 6))}px`;
    el.style.top = `${Math.min(r.bottom + 4, window.innerHeight - el.offsetHeight - 6)}px`;
    document.addEventListener("pointerdown", this.ctxMenuOff, true);
    document.addEventListener("keydown", this.ctxMenuOff, true);
  }

  private closeCtxMenu() {
    this.ctxMenu?.el.remove();
    this.ctxMenu = undefined;
    document.removeEventListener("pointerdown", this.ctxMenuOff, true);
    document.removeEventListener("keydown", this.ctxMenuOff, true);
  }

  /** /compact now when the agent is free and asks nothing; else it waits for that (a second click while it waits takes
   *  it back). */
  private compact(agent: Agent) {
    if (this.compactNext[agent] && !this.compactFree(agent)) { delete this.compactNext[agent]; this.drawMeters(); return; }
    this.compactNext[agent] = true;
    this.drawMeters(); // sends it at once when free
  }

  private compactFree(agent: Agent): boolean {
    return !(agent === "claude" ? this.claude.busy : this.codex.busy) && !this.waiting(agent);
  }

  private flushCompact() {
    for (const a of ["claude", "codex"] as const) {
      if (!this.compactNext[a] || !this.compactFree(a)) continue;
      delete this.compactNext[a];
      // typed as keys, the way a person types it: both CLIs take "/compact" + Enter as the command
      this.keys(a, "/compact");
      void sleep(200).then(() => this.keys(a, "\r"));
    }
  }

  private closeMenu() {
    this.menu?.el.remove();
    this.menu = undefined;
    document.removeEventListener("pointerdown", this.menuOff, true);
    document.removeEventListener("keydown", this.menuOff, true);
  }

  private empty() {
    const none = !this.all.length;
    let hint = this.list.querySelector(".duo-empty");
    if (none && !hint) { hint = h("div", "duo-empty", t("duo.empty")); this.list.insertBefore(hint, this.typing); }
    if (!none) hint?.remove();
  }

  /** Older messages while the view is within two screens of the top (or the list does not fill the view yet). */
  private fill() {
    const l = this.list;
    if (this.shown > 0 && l.offsetParent && l.scrollTop < l.clientHeight * 2) { this.older(); requestAnimationFrame(() => this.fill()); }
  }

  /** The chunk before the drawn messages (back to all[upTo] when given), put above them without the view moving: the
   *  first drawn message stays where it was on screen. */
  private older(upTo = Infinity) {
    if (this.shown <= 0) return;
    const from = Math.max(0, Math.min(upTo, this.shown - MORE_MSGS));
    const anchor = this.msgs.get(this.all[this.shown]?.n)?.el, top = anchor?.getBoundingClientRect().top ?? 0;
    for (const m of this.all.slice(from, this.shown)) this.put(m, anchor);
    this.shown = from;
    // every cell has its final size already, so one correction holds (zero when the browser's scroll anchoring did it)
    if (anchor) this.list.scrollTop += anchor.getBoundingClientRect().top - top;
  }

  /** Message #n drawn (with everything between it and the drawn ones), for a jump to an old one. */
  private reveal(n: number): HTMLElement | undefined {
    if (!this.msgs.has(n)) {
      const i = this.all.findIndex((m) => m.n === n);
      if (i >= 0 && i < this.shown) this.older(Math.max(0, i - 5)); // a few before it for context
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
    if (!url) { url = this.api.duoThumb(file).catch(() => file); thumbFor.set(file, url); }
    void url.then((p) => { if (img.dataset.near && !img.hasAttribute("src")) img.src = fileUrl(p); });
  }

  private unwatch(el: HTMLElement) { for (const img of Array.from(el.querySelectorAll("img"))) this.pics.unobserve(img); }

  private put(m: DuoMsg, before?: Node): HTMLElement {
    const old = this.msgs.get(m.n);
    const el = h("div", `duo-msg from-${m.from}`);
    const meta = h("div", "duo-meta");
    meta.append(h("b", "", who(m.from)), h("span", "duo-n", `#${m.n}`), h("span", "duo-time", hhmm(m.at)));
    if (m.re != null) {
      const to = this.byN.get(m.re);
      const re = h("span", "duo-re", `↪ #${m.re}${to ? " " + who(to.from) : ""}`);
      re.addEventListener("click", (e) => { e.stopPropagation(); this.flash(m.re!); });
      meta.appendChild(re);
    }
    el.append(meta);
    if (m.text) el.appendChild(this.textOf(m.text));
    if (m.images?.length) {
      const imgs = h("div", "duo-imgs");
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
        const cell = h("span", "duo-img");
        const copy = this.copyBtn("duo-imgcopy", t("duo.copyImage"), () => this.api.duoCopyImage(p));
        cell.append(img, copy);
        imgs.appendChild(cell);
      });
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
      if (x.kind === "video") { // its final box before the file is read (its frames' shape; unknown: 16:9)
        const a = x.w && x.h ? x.w / x.h : 16 / 9;
        player.style.aspectRatio = String(a);
        player.style.width = `min(100%, ${Math.round(VIDEO_H * a)}px)`;
      }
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
    if (old) { this.unwatch(old.el); old.el.replaceWith(el); } else this.list.insertBefore(el, before ?? this.typing);
    this.msgs.set(m.n, { m, el });
    for (const img of Array.from(el.querySelectorAll<HTMLImageElement>(".duo-imgs img"))) this.pics.observe(img);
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

  /** A message's text; its board references as chips (kind and text): a click brings the items into view on the board,
   *  a reference to items no longer there says so on hover and does nothing. The text itself stays as written. */
  private textOf(text: string): HTMLElement {
    const el = h("div", "duo-text");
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
    const b = h("button", "duo-ref");
    b.innerHTML = BOARD;
    b.append(h("span", "", label));
    const look = () => { // what of it is on the board now
      const there = this.board.has(ids), gone = ids.filter((x) => !there.includes(x));
      b.classList.toggle("gone", !there.length);
      b.title = !there.length ? t("duo.refGone")
        : gone.length ? t("duo.refPart", { ids: gone.map((x) => `#${x}`).join(" ") }) : t("duo.refShow");
      return there;
    };
    look();
    b.addEventListener("mouseenter", look);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const there = look();
      if (there.length) this.board.show(there);
    });
    return b;
  }

  /** "Reference in message" on the board: a reference to the items goes into the input at the caret (a space around it
   *  where needed) and the input gets the focus; nothing is copied or attached. */
  private insertRef(items: BoardRef[]) {
    const what = (r: BoardRef) => {
      const kind = t(REF_KIND[r.kind] ?? "duo.refItem"), text = refText(r.text ?? ""), frame = refText(r.frame ?? "");
      return text ? `${kind} «${text}»` : frame ? t("duo.refIn", { what: kind, frame }) : kind;
    };
    const head = items.length > 1 ? t("duo.refMore", { what: what(items[0]), n: items.length - 1 }) : what(items[0]);
    const ref = `[${t("duo.refWord")}: ${head} ${items.map((r) => `#${r.id}`).join(" ")}]`;
    const el = this.input, a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
    const before = el.value.slice(0, a), after = el.value.slice(b);
    el.focus();
    el.setRangeText(`${before && !/\s$/.test(before) ? " " : ""}${ref}${/^\s/.test(after) ? "" : " "}`, a, b, "end");
  }

  private flash(n: number) {
    const e = this.reveal(n);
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
