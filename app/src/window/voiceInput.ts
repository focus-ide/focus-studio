// The microphone under the chat's input. A press records: Stop puts the text where the cursor stands, as if it were typed,
// Send does the same and sends the message. While it records, the words so far stand there in grey (voiceGhost.ts). With no model on this computer the press opens the list of models instead; while
// one is downloaded, a ring on the button shows how much of it is there. The text is made by the main process (voice.ts).
import { h, named } from "./helpers.js";
import { t } from "./i18n.js";
import { type Mic, openMic } from "./mic.js";
import { VoiceGhost } from "./voiceGhost.js";
import { modelList, type VoiceApi, voiceModels, watchModels } from "./voiceModels.js";

const MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11.5" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>';
const STOP = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>';
/** The bars of the wave, one for each 50 ms or so of the last seconds. */
const BARS = 36;
/** A forgotten microphone is stopped by itself. */
const LONGEST_MS = 15 * 60_000;

let lastRec = 0;
/** One microphone, one recording at a time in the whole window. */
let speaking: VoiceInput | undefined;
let listens = false;

export class VoiceInput {
  readonly button = h("button", "chat-mic");
  /** The wave and the time while it records: stands after the input, shows in the input's lower right corner. */
  readonly strip = h("div", "voice-strip");
  /** The words so far, over the input: stands after it. */
  readonly ghost: VoiceGhost;
  /** More of the words is there to be seen. */
  onWords?: () => void;
  /** It has begun to listen, or is done: with words or with none. */
  onState?: () => void;
  private readonly bars = Array.from({ length: BARS }, () => h("i"));
  private readonly time = h("span", "voice-time");
  private readonly pop = h("div", "voice-pop");
  private readonly unwatch: () => void;
  private list?: ReturnType<typeof modelList>;
  private state: "" | "opens" | "records" | "reads" = "";
  private rec = 0;
  private mic?: Mic;
  private began = 0;
  private clock?: number;
  private over?: Promise<boolean>;

  /** box: the input with its bar, field: the input; say: a word above the input; ground: what the list of models lies on where the box
   *  cuts off what sticks out of it. */
  constructor(private readonly api: VoiceApi, private readonly box: HTMLElement, private readonly field: HTMLTextAreaElement,
    private readonly say: (text: string) => void, private readonly ground?: HTMLElement) {
    const wave = h("span", "voice-wave"), corner = h("div", "voice-corner");
    wave.append(...this.bars);
    corner.append(wave, this.time);
    this.strip.append(corner);
    this.ghost = new VoiceGhost(field, corner, fitText);
    if (!listens) {
      listens = true;
      api.onVoiceLive((rec, text) => { if (speaking?.rec === rec) { speaking.ghost.show(text); speaking.onWords?.(); } });
    }
    this.pop.hidden = true;
    (ground ?? box).append(this.pop);
    this.button.addEventListener("click", () => {
      if (this.state === "records") void this.finish();
      else if (!this.state) void this.start();
    });
    // another model without the way through the settings
    this.button.addEventListener("contextmenu", (e) => { e.preventDefault(); if (!this.state) this.showList(this.pop.hidden); });
    this.unwatch = watchModels(api, () => this.draw());
    this.draw();
  }

  /** Something is being said or read: a message waits for it. */
  get on() { return this.state === "records" || this.state === "reads"; }

  private draw() {
    const loading = voiceModels().find((m) => m.state === "loading"), rec = this.state === "records", b = this.button;
    b.innerHTML = rec ? STOP : MIC;
    named(b, t(rec ? "voice.stop" : "voice.start"));
    b.classList.toggle("rec", rec);
    b.classList.toggle("busy", this.state === "opens" || this.state === "reads");
    b.classList.toggle("loading", !!loading && !this.state);
    b.style.setProperty("--got", loading ? `${(loading.got / loading.load) * 100}%` : "0%");
    this.box.classList.toggle("voice-on", this.state !== "" && this.state !== "opens");
    this.strip.classList.toggle("reads", this.state === "reads");
  }
  private go(s: VoiceInput["state"]) { this.state = s; this.draw(); this.onState?.(); }

  private async start() {
    if (!voiceModels().some((m) => m.state === "ready")) return this.showList(this.pop.hidden);
    this.showList(false);
    if (speaking && speaking !== this) await speaking.finish(true); // what was said in another input goes into that one
    if (this.state) return;
    speaking = this;
    this.go("opens");
    const rec = this.rec = ++lastRec;
    const no = await this.api.voiceStart(rec);
    if (no) { this.end(); if (no === "none") this.showList(true); else this.say(t("voice.noMic")); return; }
    try {
      this.mic = await openMic((x) => { this.api.voiceSound(rec, x); this.show(x); }, () => void this.finish());
    } catch (e) {
      this.api.voiceDrop(rec);
      this.end();
      this.say(t((e as Error)?.name === "NotFoundError" ? "voice.noneMic" : "voice.noMic"));
      return;
    }
    if (rec !== this.rec) { void this.mic.close(); return; } // the tab was closed meanwhile
    this.began = performance.now();
    for (const b of this.bars) b.style.height = "";
    this.tick();
    this.clock = window.setInterval(() => this.tick(), 250);
    this.go("records");
  }

  /** The end of the recording, its text put into the input; false: there is none. away: the person has left the input, the keyboard
   *  stays where it is. */
  finish(away = false): Promise<boolean> {
    if (this.state !== "records") return this.over ?? Promise.resolve(false);
    return this.over = this.read(away).finally(() => { this.over = undefined; });
  }
  private async read(away: boolean): Promise<boolean> {
    const rec = this.rec, mic = this.mic;
    clearInterval(this.clock);
    this.go("reads");
    await mic?.close();
    const a = await this.api.voiceEnd(rec);
    if (rec !== this.rec) return false;
    const { top } = this.ghost;
    this.end();
    if (a.text) { typeIn(this.field, a.text, away); this.field.scrollTop = top; } else this.say(t(a.error ? "voice.failed" : "voice.nothing"));
    return !!a.text;
  }

  private end() {
    clearInterval(this.clock);
    this.mic = undefined;
    if (speaking === this) speaking = undefined;
    this.ghost.hide();
    this.go("");
  }

  private tick() {
    const sec = Math.floor((performance.now() - this.began) / 1000);
    this.time.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    if (sec * 1000 >= LONGEST_MS) void this.finish();
  }

  /** A part of the sound as the wave's newest bar. */
  private show(x: Float32Array) {
    let sum = 0;
    for (const v of x) sum += v * v;
    const dB = 10 * Math.log10(sum / x.length + 1e-9), loud = Math.min(1, Math.max(0, (dB + 52) / 42)) ** 1.6;
    for (let i = 0; i < BARS - 1; i++) this.bars[i].style.height = this.bars[i + 1].style.height;
    this.bars[BARS - 1].style.height = `${Math.round(12 + loud * 88)}%`;
  }

  // ---------- the list of models ----------

  private readonly outside = (e: Event) => {
    if (e instanceof KeyboardEvent ? e.key === "Escape" : !this.pop.contains(e.target as Node) && !this.button.contains(e.target as Node)) this.showList(false);
  };
  private showList(on: boolean) {
    if (on === !this.pop.hidden) return;
    this.pop.hidden = !on;
    this.list?.stop();
    this.list = on ? modelList(this.api) : undefined;
    this.pop.replaceChildren(...(this.list ? [h("b", "", t("voice.with")), h("small", "", t("voice.here")), this.list.root] : []));
    if (on && this.ground) { // by the button: above it, or under it where there is no room above
      const o = this.ground.getBoundingClientRect(), b = this.button.getBoundingClientRect(), p = this.pop, left = Math.max(8, Math.min(b.right - o.left - p.offsetWidth, o.width - p.offsetWidth - 8));
      const up = b.top - o.top > p.offsetHeight + 16;
      p.style.cssText = `left:${left}px;right:auto;${up ? `bottom:${o.bottom - b.top + 8}px` : `bottom:auto;top:${b.bottom - o.top + 8}px`}`;
    }
    for (const ev of ["mousedown", "keydown"]) document[on ? "addEventListener" : "removeEventListener"](ev, this.outside, true);
  }

  dispose() {
    this.showList(false);
    this.pop.remove();
    this.unwatch();
    if (this.state) { this.api.voiceDrop(this.rec); void this.mic?.close(); }
    this.rec = -1;
    this.end();
  }
}

/** What was said, at the cursor as if it were typed: Ctrl+Z takes it back. */
function typeIn(el: HTMLTextAreaElement, text: string, away: boolean) {
  const a = el.selectionStart, b = el.selectionEnd, s = fitText(el.value.slice(0, a), text, el.value.slice(b));
  if (!away) el.focus();
  if (document.activeElement === el) {
    el.setSelectionRange(a, b);
    if (document.execCommand("insertText", false, s)) return;
  }
  el.setRangeText(s, a, b, "end");
  el.dispatchEvent(new Event("input"));
}

/** The text said as it goes between what is before the cursor and after it: a space where there is none, and in the middle
 *  of a sentence without the capital and the full stop that the model gives to every recording. */
export function fitText(before: string, text: string, after: string): string {
  let s = text.trim();
  const last = before.trimEnd().slice(-1), inside = !!last && !/[.!?…:\n]/.test(last) && !/\n\s*$/.test(before);
  // a word of capitals (an abbreviation) and "I" stay
  if (inside && /^\p{Lu}(?!\p{Lu})/u.test(s) && !/^I\b/.test(s)) s = s[0].toLowerCase() + s.slice(1);
  if (/^[ \t]*[\p{Ll},;:)]/u.test(after)) s = s.replace(/\.$/, "");
  if (before && !/[\s([{«"'/]$/.test(before)) s = ` ${s}`;
  if (/^[\p{L}\p{N}([«"@#]/u.test(after)) s += " ";
  return s;
}
