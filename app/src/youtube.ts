// The YouTube frame, opened by an AI. One player for the whole window: tabs are separate DOM trees and moving an iframe
// reloads it, so the iframe lives in a window-wide layer and is laid over the empty slot of the active tab's frame. In a
// tab without the frame the video is hidden, the sound goes on. It pauses when an AI needs the person (renderer.ts).
// Referer for the embed player: main (src/ytGuard.ts); links from the player open in the browser.

import { t } from "./i18n.js";

/** A composition that really started playing: video id, the link to open it again, its title. */
export interface YtRecent { id: string; url: string; title?: string }
export interface YtState { url?: string; title?: string; recent?: YtRecent[] }

const RECENT_MAX = 15;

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
  recent: '<path d="M2.5 4h7M2.5 8h5M2.5 12h4"/><circle cx="11.5" cy="11" r="2.8"/><path d="M11.5 9.7V11l.9.7"/>',
  link: '<path d="M6.7 9.3a2.6 2.6 0 0 0 3.7 0l2.4-2.4a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.3 6.7a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.2a1 1 0 0 0 1 .8h3.8a1 1 0 0 0 1-.8l.6-8.2M7 7v4M9 7v4"/>',
};
const svg = (name: keyof typeof ICON) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;

/** The frame of one tab: head (title, play / pause, recent ones), the link field and the video slot. */
class Frame {
  readonly el = h("div", "yt");
  readonly slot = h("div", "yt-slot");
  readonly title = h("span", "yt-title");
  readonly play = h("button", "ic yt-play") as HTMLButtonElement;
  readonly recent = h("button", "ic yt-recent") as HTMLButtonElement;
  /** Shows the link field and hides it again; without a video the field is there anyway. */
  readonly link = h("button", "ic yt-link") as HTMLButtonElement;
  readonly input = h("input", "yt-url") as HTMLInputElement;
  asked = false;

  constructor(p: MiniPlayer) {
    const head = h("div", "yt-head");
    const name = h("span", "yt-name", t("yt.title"));
    head.append(h("i", "yt-mark"), name, this.title, this.link, this.recent, this.play);
    this.link.innerHTML = svg("link");
    this.link.title = t("yt.urlPh");
    this.link.setAttribute("aria-label", this.link.title);
    this.link.addEventListener("click", (e) => {
      e.stopPropagation();
      this.asked = this.input.hidden;
      p.redraw(this);
      if (this.asked) { this.input.focus(); this.input.select(); }
    });
    this.play.addEventListener("click", (e) => { e.stopPropagation(); p.playPause(); });
    this.recent.addEventListener("click", (e) => { e.stopPropagation(); p.toggleRecent(this); });
    this.input.type = "text";
    this.input.spellcheck = false;
    this.input.placeholder = t("yt.urlPh");
    this.input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); p.open(this.input.value); }
      if (e.key === "Escape") { this.input.value = p.state.url ?? ""; this.input.classList.remove("bad"); this.asked = false; this.input.blur(); p.redraw(this); }
    });
    this.input.addEventListener("paste", () => setTimeout(() => { if (parseYoutube(this.input.value)) p.open(this.input.value); }, 0));
    this.input.addEventListener("input", () => this.input.classList.remove("bad"));
    this.el.append(head, this.input, this.slot);
  }
}

export class MiniPlayer {
  state: YtState = {};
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
    // Older saved state has no list; keep only well-formed entries.
    const recent = Array.isArray(s.recent)
      ? s.recent.filter((r) => r && typeof r.id === "string" && typeof r.url === "string").slice(0, RECENT_MAX)
        .map((r) => ({ id: r.id, url: r.url, title: typeof r.title === "string" ? r.title : undefined }))
      : [];
    this.state = { url: s.url, title: s.title, recent };
    this.draw();
  }

  /** A new frame for a tab. */
  frame(): HTMLElement {
    const f = new Frame(this);
    this.frames.add(f);
    this.drawFrame(f);
    return f.el;
  }

  /** The frame of the shown tab, when it is open: the video is laid over its slot. */
  show(el: HTMLElement | null | undefined) {
    for (const f of [...this.frames]) if (!f.el.isConnected && f.el !== el) this.frames.delete(f); // closed tabs
    const f = [...this.frames].find((x) => x.el === el);
    this.ro.disconnect();
    this.active = f;
    if (f) { this.ro.observe(f.slot); this.ro.observe(f.el); }
    if (f && !this.iframe && this.state.url) this.load(this.state.url, false);
    this.place();
  }

  /** A box over the video (a console that is out): the video is cut to what is seen beside it. */
  cover(rect: DOMRect | undefined) { this.over = rect; this.place(); }
  private over?: DOMRect;
  /** The frame moved with its tab's layout. */
  moved() { this.place(); }

  open(text: string) {
    if (this.iframe && text.trim() === this.state.url) { for (const f of this.frames) f.input.blur(); return; } // the same link again
    const ok = !!embedUrl(text, true);
    for (const f of this.frames) f.input.classList.toggle("bad", !ok && !!text.trim());
    if (!ok) { this.error = text.trim() ? t("yt.badUrl") : ""; this.draw(); return; }
    this.state.url = text.trim();
    this.state.title = undefined;
    this.load(this.state.url, true);
    for (const f of this.frames) { f.asked = false; f.input.blur(); }
    this.draw();
    this.onChange?.();
  }
  redraw(f: Frame) { this.drawFrame(f); this.place(); }

  /** Opens / closes the list of recently played compositions at a frame's header button. */
  toggleRecent(f: Frame) {
    const was = this.menu?.anchor === f.recent;
    this.closeRecent();
    if (!was) this.openRecent(f);
  }

  private menu?: { el: HTMLElement; anchor: HTMLElement; off: (e: Event) => void };

  private openRecent(f: Frame) {
    const el = h("div", "yt-recent-menu");
    (f.el.closest(".page") ?? document.body).appendChild(el); // inside the tab: wears its skin
    const off = (e: Event) => {
      const tg = e.target as Node;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(tg) && !f.recent.contains(tg)) this.closeRecent();
    };
    this.menu = { el, anchor: f.recent, off };
    document.addEventListener("mousedown", off, true);
    document.addEventListener("keydown", off, true);
    this.fillRecent();
  }

  private closeRecent() {
    if (!this.menu) return;
    document.removeEventListener("mousedown", this.menu.off, true);
    document.removeEventListener("keydown", this.menu.off, true);
    this.menu.el.remove();
    this.menu = undefined;
  }

  /** Rows of the open list; it opens above the button (the player sits low), below if there is no room. */
  private fillRecent() {
    const m = this.menu;
    if (!m) return;
    m.el.replaceChildren();
    const list = this.state.recent ?? [];
    if (!list.length) m.el.appendChild(h("div", "yt-recent-empty", t("yt.recentEmpty")));
    for (const r of list) {
      const row = h("div", "yt-recent-row" + (r.url === this.state.url ? " on" : ""));
      const name = h("button", "yt-recent-name", r.title || r.url);
      name.title = r.url;
      name.addEventListener("click", () => {
        this.closeRecent();
        if (this.iframe && r.url === this.state.url) { if (!this.playing) this.playPause(); } // the loaded one: just play
        else this.open(r.url);
      });
      const del = h("button", "ic danger yt-recent-del") as HTMLButtonElement;
      del.innerHTML = svg("trash");
      del.title = t("yt.recentRemove");
      del.setAttribute("aria-label", del.title);
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        this.state.recent = (this.state.recent ?? []).filter((x) => x.id !== r.id);
        this.onChange?.();
        this.fillRecent();
      });
      row.append(name, del);
      m.el.appendChild(row);
    }
    const a = m.anchor.getBoundingClientRect(), b = m.el.getBoundingClientRect();
    let top = a.top - b.height - 4;
    if (top < 4) top = Math.min(a.bottom + 4, innerHeight - b.height - 4);
    m.el.style.left = `${Math.max(4, Math.min(a.right - b.width, innerWidth - b.width - 4))}px`;
    m.el.style.top = `${Math.max(4, top)}px`;
  }

  /** The playing video goes to the top of the recent list (distinct by id, at most RECENT_MAX). */
  private remember() {
    const id = this.video;
    if (!id || !this.state.url) return;
    const own = parseYoutube(this.state.url)?.video === id; // else a later video of a playlist
    const url = own ? this.state.url : `https://www.youtube.com/watch?v=${id}`;
    const list = this.state.recent ?? [];
    const title = (own ? this.state.title : this.videoTitle) || list.find((x) => x.id === id)?.title;
    this.recorded = id;
    const top = list[0];
    if (top?.id === id && top.url === url && top.title === title) return;
    this.state.recent = [{ id, url, title }, ...list.filter((x) => x.id !== id)].slice(0, RECENT_MAX);
    this.onChange?.();
    if (this.menu) this.fillRecent();
  }
  private video?: string;
  private videoTitle?: string;
  private recorded?: string;

  /** Pauses what plays (also what is still loading with autoplay); false: nothing did. */
  pause(): boolean {
    if (!this.iframe || (this.ready && !this.playing)) return false;
    this.command("pauseVideo");
    return true;
  }
  /** Plays the loaded video (loads the last one first); false: there is none. */
  play(): boolean {
    if (this.iframe) this.command("playVideo");
    else if (this.state.url) { this.load(this.state.url, true); this.draw(); } else return false;
    return true;
  }
  /** The player's state in words for an AI. */
  describe(): string {
    if (!this.state.url) return "No video was opened yet.";
    return `${this.error ? `Error: ${this.error}` : this.playing ? "Playing" : this.iframe && !this.ready ? "Loading" : "Paused"}: ${this.state.title ? `"${this.state.title}" ` : ""}${this.state.url}`;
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
    this.video = parseYoutube(url)?.video;
    this.videoTitle = undefined;
    this.recorded = undefined;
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
      const vid = info.videoData?.video_id;
      if (typeof vid === "string" && VIDEO.test(vid) && vid !== this.video) { this.video = vid; this.videoTitle = undefined; this.recorded = undefined; }
      const title = info.videoData?.title;
      if (typeof title === "string" && title) this.videoTitle = title;
      if (typeof title === "string" && title && title !== this.state.title) { this.state.title = title; dirty = true; this.onChange?.(); }
      // Recorded once the video really plays (not a link that failed); a title that comes later updates the entry.
      if (this.lastState === 1 && this.video !== this.recorded) this.remember();
      else if (this.recorded && this.recorded === this.video && typeof title === "string" && title) this.remember();
    }
    if (dirty) this.draw();
  }

  private draw() {
    for (const f of this.frames) this.drawFrame(f);
    this.place();
  }

  private drawFrame(f: Frame) {
    f.el.classList.toggle("err", !!this.error);
    f.title.textContent = this.error || this.state.title || "";
    f.title.title = f.title.textContent;
    f.play.hidden = f.link.hidden = !this.state.url;
    f.input.hidden = !!this.state.url && !f.asked && !f.input.classList.contains("bad");
    f.play.innerHTML = svg(this.playing ? "pause" : "play");
    f.play.title = t(this.playing ? "yt.pause" : "yt.play");
    f.play.setAttribute("aria-label", f.play.title);
    f.recent.innerHTML = svg("recent");
    f.recent.title = t("yt.recent");
    f.recent.setAttribute("aria-label", f.recent.title);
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
      const show = !!this.iframe && !!this.active && !!r && r.width > 20 && r.height > 20 && !!this.active.slot.closest(".page.on");
      this.layer.style.visibility = show ? "visible" : "hidden";
      if (!show || !r) return;
      Object.assign(this.layer.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
      const o = this.over; // cut from the side the box covers
      const hit = !!o && o.right > r.left && o.left < r.right && o.bottom > r.top && o.top < r.bottom;
      this.layer.style.clipPath = !hit ? "" : o!.left <= r.left ? `inset(0 0 0 ${o!.right - r.left}px)` : `inset(0 ${r.right - o!.left}px 0 0)`;
    });
  }
}
