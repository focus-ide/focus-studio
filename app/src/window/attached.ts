// What goes with a text besides its words: files pasted, dropped or picked with the paperclip wait above the input as thumbnails with ×
// until the text is sent. Pictures are taken as they are, audio and video are prepared for the AIs (clips.ts).
import type { ChatMedia } from "../bridge.js";
import { grabFrames, IMAGE_FILE, MAX_AUDIO_SEC, MAX_BYTES, MAX_VIDEO_SEC, MEDIA_FILE, mmss, probe, toWav } from "./clips.js";
import { h, named, words } from "./helpers.js";
import { t } from "./i18n.js";
import { pastedLink } from "./pictureMenu.js";
import { fileUrl } from "./pictureView.js";

const CLIP = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 7.5 8 13a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3L6.4 11.2a1.2 1.2 0 0 1-1.7-1.7L10 4.2"/></svg>';

export interface AttachApi {
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
  pathForFile(f: File): string;
}
/** media: of a clip, what was made of it for the AIs. */
export interface AttachedFile { path: string; media?: ChatMedia }
const FILE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8.5z"/><path d="M13.5 3v5.5H19"/></svg>';

export class Attached {
  /** The thumbnails; hidden while there are none. */
  readonly root = h("div", "chat-thumbs");
  /** The paperclip and its file dialog. */
  readonly clip: HTMLElement[];
  private items: (AttachedFile & { el: HTMLElement })[] = [];
  /** Clips still being prepared (frames, sound): the text waits for them. */
  private readonly preparing = new Set<Promise<unknown>>();
  /** An item came or went. */
  onSize?: () => void;

  /** say: a word about a file that was not taken; other: what becomes of a file that is neither a picture nor a clip. Without it every
   *  file waits here, and one that lies on the disk is taken from there, under its own name. */
  constructor(private readonly api: AttachApi, field: HTMLTextAreaElement, private readonly say: (text: string) => void,
    private readonly other?: (path: string) => Promise<void>) {
    this.root.hidden = true;
    const b = h("button", "chat-clip"), pick = document.createElement("input");
    b.innerHTML = CLIP;
    b.title = t("chat.attach");
    pick.type = "file"; pick.multiple = true; pick.hidden = true;
    b.addEventListener("click", () => pick.click());
    pick.addEventListener("change", () => { void this.add(Array.from(pick.files ?? [])); pick.value = ""; field.focus(); });
    this.clip = [b, pick];
    field.addEventListener("paste", (e) => {
      const files = Array.from(e.clipboardData?.files ?? []), link = files.length ? "" : pastedLink(e.clipboardData?.getData("text/plain") ?? "");
      if (link) { e.preventDefault(); this.show(link); }
      if (!files.length) return;
      e.preventDefault();
      void this.add(files);
    });
  }

  get files(): AttachedFile[] { return this.items.map(({ path, media }) => ({ path, ...(media ? { media } : {}) })); }
  private fails(why: string) { this.failed = why; this.say(why); }
  /** Why a picture or a clip could not be saved: said again when the message is about to go without it, which is then not done. */
  private failed = "";
  /** Waits for what is still being saved or prepared. false: some of it is not here. */
  async ready(): Promise<boolean> {
    if (this.preparing.size) this.say(t("chat.preparing"));
    while (this.preparing.size) await Promise.allSettled([...this.preparing]);
    const why = this.failed;
    this.failed = "";
    if (why) this.say(why);
    return !why;
  }
  /** What a draft had. A picture that is not there any more goes. */
  restore(files: AttachedFile[]) {
    for (const { path, media } of files) {
      const name = path.replace(/^.*[\\/]/, "");
      if (!media && !IMAGE_FILE.test(name)) { this.showFile(path, name); continue; }
      if (!media) { this.show(path); this.root.lastElementChild?.querySelector("img")?.addEventListener("error", () => this.items.find((x) => x.path === path)?.el.querySelector<HTMLElement>(".chat-thumb-x")?.click()); continue; }
      if (!this.has(path)) this.clipDone(this.clipWaits(""), { path, media }, name);
    }
  }
  /** sent: only what has gone; what was put here since stays. */
  clear(sent = this.items.map((x) => x.path)) {
    for (const x of this.items) if (sent.includes(x.path)) x.el.remove();
    this.items = this.items.filter((x) => !sent.includes(x.path));
    this.shown();
  }

  add(files: File[]): Promise<void> { return this.waited(this.addAll(files)); }
  private waited<T>(job: Promise<T>): Promise<T> { this.preparing.add(job); void job.catch(() => undefined).then(() => this.preparing.delete(job)); return job; }
  private async addAll(files: File[]) {
    for (const f of files) {
      if (f.type.startsWith("image/") || IMAGE_FILE.test(f.name)) await this.addImage(f).catch((e) => this.fails(t("chat.badImage", { name: f.name, why: words(e) })));
      else if (/^(audio|video)\//.test(f.type) || MEDIA_FILE.test(f.name)) {
        void this.waited(this.addClip(f).catch(() => this.fails(t("chat.badMedia", { name: f.name }))));
      } else {
        const p = this.api.pathForFile(f);
        if (p) { if (this.other) await this.other(p); else this.showFile(p, f.name); }
      }
    }
  }

  private shown() { this.root.hidden = !this.root.childElementCount; this.onSize?.(); }
  private onDisk(f: File): string { return this.other ? "" : this.api.pathForFile(f); }
  private has(path: string) { return this.items.some((x) => x.path === path); }

  /** An item that waits: its thumbnail with × (removes it). */
  private keep(item: AttachedFile & { el: HTMLElement }, tip: string) {
    const x = named(h("button", "chat-thumb-x", "×"), tip);
    x.addEventListener("click", () => {
      this.items = this.items.filter((p) => p !== item);
      item.el.remove();
      this.shown();
    });
    item.el.appendChild(x);
    this.items.push(item);
  }

  /** An audio or video clip: checked against the limits, its sound made into WAV, a video's frames taken; all saved by
   *  Focus and sent with the next message (the agents get them with chat_media). Over a limit: a word, nothing kept. */
  private async addClip(f: File) {
    const name = f.name || "clip", own = this.onDisk(f);
    if (own && this.has(own)) return;
    if (f.size > MAX_BYTES) { this.fails(t("chat.tooBig", { name })); return; }
    const el = this.clipWaits(`${name} …`);
    const drop = (msg?: string) => { el.remove(); this.shown(); if (msg) this.fails(msg); };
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
      const file = own || await this.api.saveImage(bytes, ext);
      const audio = sound ? await this.api.saveImage(sound.wav, "wav") : undefined;
      const shots: string[] = [];
      for (const b of frames) shots.push(await this.api.saveImage(new Uint8Array(await b.arrayBuffer()), "jpg"));
      if (!this.root.contains(el)) return; // removed while it was being prepared
      const media: ChatMedia = { kind: isVideo ? "video" : "audio", file, sec, ...(audio ? { audio } : {}), ...(shots.length ? { frames: shots } : {}) };
      this.clipDone(el, { path: file, media }, name);
    } catch (e) {
      drop();
      throw e;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** A clip's thumbnail while it is prepared, and when it is ready. */
  private clipWaits(text: string): HTMLElement {
    const el = h("div", "chat-thumb chat-thumb-clip");
    el.append(h("span", "chat-clip-label", text));
    this.root.appendChild(el);
    this.shown();
    return el;
  }
  private clipDone(el: HTMLElement, { path, media }: Required<AttachedFile>, name: string) {
    const label = el.querySelector<HTMLElement>(".chat-clip-label")!, shot = media.frames?.[0];
    label.textContent = `${media.kind === "video" ? "▶" : "♪"} ${mmss(media.sec)}`;
    label.title = name;
    if (shot) {
      const img = document.createElement("img");
      img.src = fileUrl(shot);
      el.prepend(img);
    }
    this.keep({ path, el, media }, t("chat.removeClip"));
    this.onSize?.();
  }

  /** A pasted or dropped image: saved by Focus, shown above the input with ×, sent with the next message. */
  private async addImage(f: File) {
    const ext = /\.([a-z0-9]+)$/i.exec(f.name)?.[1] || f.type.split("/")[1] || "png";
    this.show(this.onDisk(f) || await this.api.saveImage(new Uint8Array(await f.arrayBuffer()), ext));
  }
  /** A saved image as an item. */
  show(file: string) {
    if (this.has(file)) return;
    const el = h("div", "chat-thumb");
    const img = document.createElement("img");
    img.src = fileUrl(file);
    el.append(img);
    this.root.appendChild(el);
    this.keep({ path: file, el }, t("chat.removeImage"));
    this.shown(); // (whoever hears of it looks at what is kept)
  }
  /** Any other file, by its name. */
  private showFile(file: string, name: string) {
    if (this.has(file)) return;
    const el = h("div", "chat-thumb chat-thumb-clip chat-thumb-file"), label = h("span", "chat-clip-label", name);
    el.innerHTML = FILE;
    el.title = name;
    el.append(label);
    this.root.appendChild(el);
    this.keep({ path: file, el }, t("flow.fileOff"));
    this.shown();
  }
}
