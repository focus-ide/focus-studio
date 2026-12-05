// YouTube mini-player at the bottom of the git column. One player for the whole window: tabs are separate DOM trees
// and moving an iframe reloads it, so the iframe lives in a window-wide layer and is laid over the empty slot of the
// active tab's frame. Frame or column collapsed: the video is hidden, the sound goes on; the strip has play / pause.
// Referer for the embed player: main (src/ytGuard.ts); links from the player open in the browser.

import { t } from "./i18n.js";

export interface YtState { on: boolean; url?: string; title?: string }

const EMBED = "https://www.youtube-nocookie.com";
const VIDEO = /^[A-Za-z0-9_-]{11}$/;
const LIST = /^[A-Za-z0-9_-]{10,}$/;

/** Seconds from "90", "90s", "1m30s", "1h2m3s". */
function seconds(v: string | null): number {
  if (!v) return 0;
  if (/^\d+$/.test(v)) return Number(v);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

/** Video / playlist of a YouTube link (watch, youtu.be, shorts, embed, live, playlist, music.); undefined if not one. */
export function parseYoutube(text: string): { video?: string; list?: string; start: number } | undefined {
  const s = text.trim();
  if (VIDEO.test(s)) return { video: s, start: 0 };
  let u: URL;
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : "https://" + s); } catch { return undefined; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const list = u.searchParams.get("list") ?? undefined;
  const okList = list && LIST.test(list) ? list : undefined;
  const start = seconds(u.searchParams.get("t") ?? u.searchParams.get("start"));
  let video: string | undefined;
  if (host === "youtu.be") video = u.pathname.split("/")[1];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const [, kind, id] = u.pathname.split("/");
    if (kind === "watch") video = u.searchParams.get("v") ?? undefined;
    else if (["shorts", "embed", "live", "v"].includes(kind) && id !== "videoseries") video = id;
    else if (kind !== "playlist" && kind !== "embed") return undefined;
  } else return undefined;
  if (video && !VIDEO.test(video)) video = undefined;
  if (!video && !okList) return undefined;
  return { video, list: okList, start };
}

/** Embed address: our own player controls, JS API on, nocookie domain. */
export function embedUrl(text: string, autoplay: boolean): string | undefined {
  const p = parseYoutube(text);
  if (!p) return undefined;
  const q = new URLSearchParams({ enablejsapi: "1", playsinline: "1", rel: "0", autoplay: autoplay ? "1" : "0" });
  if (p.list) q.set("list", p.list);
  if (p.start) q.set("start", String(p.start));
  return `${EMBED}/embed/${p.video ?? "videoseries"}?${q}`;
}

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const ICON = {
  play: '<path d="M5 3.5v9l7.5-4.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M5.5 3.5v9M10.5 3.5v9" stroke-width="2.2"/>',
  chevron: '<path d="M4 6l4 4 4-4"/>',
};
const svg = (name: keyof typeof ICON) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;

/** The frame of one tab: head (title, play / pause, show / hide) and, when on, the link field and the video slot. */
class Frame {
  readonly el = h("div", "yt");
  readonly slot = h("div", "yt-slot");
  readonly title = h("span", "yt-title");
  readonly play = h("button", "ic yt-play") as HTMLButtonElement;
  readonly toggle = h("button", "ic yt-toggle") as HTMLButtonElement;
  readonly input = h("input", "yt-url") as HTMLInputElement;

  constructor(p: MiniPlayer) {
    const head = h("div", "yt-head");
    const name = h("span", "yt-name", t("yt.title"));
    head.append(name, this.title, this.play, this.toggle);
    head.addEventListener("click", (e) => { if (!(e.target as HTMLElement).closest("button")) p.setOn(!p.state.on); });
    // stopPropagation: draw() replaces the button's svg, so the head would see a detached target and toggle back.
    this.play.addEventListener("click", (e) => { e.stopPropagation(); p.playPause(); });
    this.toggle.addEventListener("click", (e) => { e.stopPropagation(); p.setOn(!p.state.on); });
    this.input.type = "text";
    this.input.spellcheck = false;
    this.input.placeholder = t("yt.urlPh");
    this.input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); p.open(this.input.value); }
      if (e.key === "Escape") { this.input.value = p.state.url ?? ""; this.input.classList.remove("bad"); this.input.blur(); }
    });
    this.input.addEventListener("paste", () => setTimeout(() => { if (parseYoutube(this.input.value)) p.open(this.input.value); }, 0));
    this.input.addEventListener("input", () => this.input.classList.remove("bad"));
    this.el.append(head, this.input, this.slot);
  }
}

export class MiniPlayer {
  state: YtState = { on: false };
  onChange?: () => void;
  private readonly layer = h("div", "yt-layer");
  private iframe?: HTMLIFrameElement;
  private readonly frames = new Set<Frame>();
  private active?: Frame;
  private playing = false;
  private error = "";
  private heard = false;
  private ping = 0;
  private queued = false;
  private readonly ro = new ResizeObserver(() => this.place());

  constructor() {
    document.body.appendChild(this.layer);
    window.addEventListener("resize", () => this.place());
    window.addEventListener("message", (e) => this.message(e));
  }

  restore(s?: YtState) {
    if (!s) return;
    this.state = { on: !!s.on, url: s.url, title: s.title };
    this.draw();
  }

  /** A new frame for a tab's git column (put into FilesPanel.bottom). */
  frame(): HTMLElement {
    const f = new Frame(this);
    this.frames.add(f);
    this.drawFrame(f);
    return f.el;
  }

  /** The frame of the shown tab: the video is laid over its slot. */
  show(el: HTMLElement | null | undefined) {
    for (const f of [...this.frames]) if (!f.el.isConnected && f.el !== el) this.frames.delete(f); // closed tabs
    const f = [...this.frames].find((x) => x.el === el);
    this.ro.disconnect();
    this.active = f;
    if (f) { this.ro.observe(f.slot); this.ro.observe(f.el.closest(".files") ?? f.el); }
    this.place();
  }

  setOn(on: boolean) {
    this.state.on = on;
    if (on && !this.iframe && this.state.url) this.load(this.state.url, false);
    this.draw();
    this.onChange?.();
  }

  open(text: string) {
    if (this.iframe && text.trim() === this.state.url) { for (const f of this.frames) f.input.blur(); return; } // the same link again
    const ok = !!embedUrl(text, true);
    for (const f of this.frames) f.input.classList.toggle("bad", !ok && !!text.trim());
    if (!ok) { this.error = text.trim() ? t("yt.badUrl") : ""; this.draw(); return; }
    this.state.url = text.trim();
    this.state.title = undefined;
    this.load(this.state.url, true);
    for (const f of this.frames) f.input.blur();
    this.draw();
    this.onChange?.();
  }

  playPause() {
    if (!this.iframe) { if (this.state.url) { this.load(this.state.url, true); this.draw(); } return; }
    this.command(this.playing ? "pauseVideo" : "playVideo");
  }

  /** Self-test: player state (-1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued) and where it is drawn. */
  probe() {
    const r = this.iframe?.getBoundingClientRect();
    return { playing: this.playing, state: this.lastState, title: this.state.title ?? "", error: this.error, src: this.iframe?.src ?? "",
      visible: this.layer.style.visibility !== "hidden", rect: r ? [r.left, r.top, r.width, r.height].map(Math.round) : [] };
  }
  private lastState = -2;

  private load(url: string, autoplay: boolean) {
    const src = embedUrl(url, autoplay);
    if (!src) return;
    this.error = "";
    this.playing = false;
    this.lastState = -2;
    this.heard = false;
    this.ready = false;
    this.pending = undefined;
    this.iframe?.remove();
    const f = document.createElement("iframe");
    f.className = "yt-frame";
    f.title = t("yt.title");
    f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    f.allowFullscreen = true;
    f.referrerPolicy = "strict-origin-when-cross-origin";
    // No top navigation; popups (the YouTube logo, "watch on YouTube") end in main's window-open handler -> browser.
    f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox");
    f.src = src;
    this.iframe = f;
    this.layer.appendChild(f);
    // The player starts talking once told we listen; repeat until it answers (it may not be up yet). Every new document
    // in the frame needs it again: a playlist link (embed/videoseries) moves on to the page of its first video.
    clearInterval(this.ping);
    const hello = () => this.post({ event: "listening", id: 1, channel: "widget" });
    f.addEventListener("load", () => {
      if (this.iframe !== f) return;
      this.heard = false;
      this.ready = false;
      clearInterval(this.ping);
      hello();
      this.ping = window.setInterval(() => { if (this.heard || this.iframe !== f) clearInterval(this.ping); else hello(); }, 400);
    });
    this.place();
  }

  private post(msg: object) {
    try { this.iframe?.contentWindow?.postMessage(JSON.stringify(msg), EMBED); } catch { /* not loaded */ }
  }

  /** A command before the player said onReady breaks its API for that page: it waits (the last one wins). */
  private command(func: string, args: unknown[] = []) {
    if (!this.ready) { this.pending = { func, args }; return; }
    this.post({ event: "command", func, args, id: 1, channel: "widget" });
  }
  private ready = false;
  private pending?: { func: string; args: unknown[] };

  private message(e: MessageEvent) {
    if (!this.iframe || e.source !== this.iframe.contentWindow || e.origin !== EMBED) return;
    let m: any;
    try { m = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!m || typeof m !== "object") return;
    this.heard = true;
    if (m.event === "onReady" && !this.ready) {
      this.ready = true;
      const p = this.pending;
      this.pending = undefined;
      if (p) this.command(p.func, p.args);
    }
    const info = m.info;
    let dirty = false;
    if (m.event === "onError") {
      const code = Number(info);
      this.error = code === 101 || code === 150 ? t("yt.errEmbed") : code === 100 ? t("yt.errGone") : t("yt.errOther", { code });
      this.playing = false;
      dirty = true;
    }
    if (info && typeof info === "object") {
      if (typeof info.playerState === "number") {
        this.lastState = info.playerState;
        const on = info.playerState === 1 || info.playerState === 3;
        if (on && this.error) this.error = "";
        if (on !== this.playing) { this.playing = on; dirty = true; }
      }
      const title = info.videoData?.title;
      if (typeof title === "string" && title && title !== this.state.title) { this.state.title = title; dirty = true; this.onChange?.(); }
    }
    if (dirty) this.draw();
  }

  private draw() {
    for (const f of this.frames) this.drawFrame(f);
    this.place();
  }

  private drawFrame(f: Frame) {
    const on = this.state.on;
    f.el.classList.toggle("on", on);
    f.el.classList.toggle("err", !!this.error);
    f.title.textContent = this.error || this.state.title || "";
    f.title.title = f.title.textContent;
    f.play.hidden = !this.state.url;
    f.play.innerHTML = svg(this.playing ? "pause" : "play");
    f.play.title = t(this.playing ? "yt.pause" : "yt.play");
    f.play.setAttribute("aria-label", f.play.title);
    f.toggle.innerHTML = svg("chevron");
    f.toggle.title = t(on ? "yt.collapse" : "yt.expand");
    f.toggle.setAttribute("aria-label", f.toggle.title);
    if (document.activeElement !== f.input && !f.input.classList.contains("bad")) f.input.value = this.state.url ?? "";
  }

  /** Lay the iframe over the active slot (after the current changes; reading the box settles layout); nothing to show ->
   *  hidden, still playing. */
  private place() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      const r = this.active?.slot.getBoundingClientRect();
      const show = !!this.iframe && !!this.active && this.state.on && !!r && r.width > 20 && r.height > 20 && !!this.active.slot.closest(".page.on");
      this.layer.style.visibility = show ? "visible" : "hidden";
      if (!show || !r) return;
      Object.assign(this.layer.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    });
  }
}
