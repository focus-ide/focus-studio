// A text field of the Workflow frame, made of the parts of the chat's own: the paperclip with its thumbnails, the microphone, and in a square's
// chat Send. It is as high as its text and as what is just being said. Main keeps copies of the files in the run's folder.
import type { FlowPut } from "../../flowTypes.js";
import { Attached } from "../attached.js";
import { h, named } from "../helpers.js";
import { t } from "../i18n.js";
import { VoiceInput } from "../voiceInput.js";
import type { FlowApi } from "./flowApi.js";
import type { Draft } from "./flowDrafts.js";
import { sign } from "./flowParts.js";

export class FlowField {
  /** The thumbnails and under them the input with its buttons. */
  readonly parts: HTMLElement[];
  readonly input = h("textarea", "chat-input") as HTMLTextAreaElement;
  readonly attached: Attached;
  private readonly voice: VoiceInput;
  /** Its height changed; what it holds did. */
  onSize?: () => void;
  onChange?: () => void;
  /** Something is being said into it, or not any more: what came of it stands in the field by then. */
  onSpeak?: () => void;

  /** most: its greatest height; say: a word by the field, "" takes it away; send: with Send and Enter, without it the microphone and the
   *  paperclip stand inside of the field. */
  constructor(api: FlowApi, page: HTMLElement, rows: number, private readonly most: number, private readonly say: (text: string) => void, send?: () => void) {
    const f = this.input, box = h("div", `chat-compose ${send ? "flow-compose" : "flow-in"}`), bar = h("div", "chat-compose-bar"), go = h("div", "chat-go");
    f.rows = rows;
    this.attached = new Attached(api, f, say);
    this.attached.onSize = () => { this.onSize?.(); this.onChange?.(); };
    this.voice = new VoiceInput(api, box, f, say, page);
    this.voice.onWords = () => this.fit(this.voice.ghost.full);
    this.voice.onState = () => queueMicrotask(() => this.onSpeak?.()); // (the words are put in right after the end)
    f.addEventListener("input", () => { say(""); this.fit(); this.onChange?.(); });
    if (send) {
      const b = named(h("button", "chat-send"), t("flow.send"));
      b.innerHTML = sign("up");
      b.addEventListener("click", send);
      go.append(this.voice.button, b);
      f.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    } else {
      go.append(this.voice.strip, this.voice.button);
      bar.addEventListener("click", (e) => { if (e.target === bar) f.focus(); });
    }
    bar.append(...this.attached.clip, go);
    box.append(f, this.voice.ghost.root, ...(send ? [this.voice.strip] : []), bar);
    this.parts = [this.attached.root, box];
  }

  /** As high as what it holds; spoken: the height the words that are being said need. */
  fit(spoken = 0) {
    const f = this.input, was = f.style.height;
    if (!f.offsetParent) { f.style.height = ""; return; } // nobody sees it, nothing can be measured
    f.style.height = "auto";
    const need = Math.min(this.most, Math.max(f.scrollHeight + 2, f.offsetHeight, spoken + 2));
    // while something is said it only grows: the words come and change
    f.style.height = spoken ? `${Math.max(need, parseFloat(was) || 0)}px` : `${need}px`;
    if (f.style.height !== was) this.onSize?.();
  }

  /** What it holds as a draft, and such a one put back. */
  get draft(): Pick<Draft, "text" | "files"> { return { text: this.input.value, files: this.attached.files }; }
  restore({ text, files }: Pick<Draft, "text" | "files">) { if (text) this.input.value = text; if (files?.length) this.attached.restore(files); }
  /** What it holds, once what is being said is written down and the clips are ready; none: nothing came of what was said. */
  async take(): Promise<{ text: string; files: FlowPut[] } | undefined> {
    if (this.voice.on && !(await this.voice.finish())) return undefined;
    if (!(await this.attached.ready())) return undefined;
    return { text: this.input.value.trim(), files: this.attached.files.map(({ path, media }) => ({ path, ...(media ? { sec: media.sec, frames: media.frames, sound: media.audio } : {}) })) };
  }
  /** sent: the files that have gone with the words; what was put here since stays. */
  clear(sent?: string[]) {
    this.input.value = "";
    this.attached.clear(sent);
    this.say("");
    this.fit();
    this.onChange?.();
  }
  /** Something lies in it that is not sent yet. */
  get written() { return !!this.input.value.trim() || this.attached.files.length > 0; }
  get speaks() { return this.voice.on; }
  /** The person has left it: what is being said is written down, the keyboard stays where it is. */
  leave() { if (this.voice.on) void this.voice.finish(true); }
  dispose() { this.voice.dispose(); }
}
