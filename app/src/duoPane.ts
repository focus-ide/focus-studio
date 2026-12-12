// Focus Duo: the second agent's terminal (Codex, ChatGPT) under Claude's, and the shared chat of the two agents and the
// user with each agent's limits and context. Focus (main) keeps the chat and types each message into the other agent's
// terminal when that agent is free; the agents post with the lens MCP tool chat_post.
import { t } from "./i18n.js";
import { terminalTheme } from "./skins.js";
import type { Limits } from "./statusStrip.js";
import { DuoResult, type ResultApi } from "./duoResult.js";

declare const Terminal: any;
declare const FitAddon: any;

export type DuoFrom = "user" | "claude" | "codex";
export interface DuoMsg { n: number; from: DuoFrom; text: string; at: number; re?: number; like?: 1 | -1; images?: string[] }
/** Codex's own numbers from its session file: context used (%), limit windows, working or not. */
export interface CodexInfo { ctx?: number | null; wins?: { minutes: number; pct: number; resets: number }[]; busy?: boolean }

export interface DuoApi extends ResultApi {
  duoChat(id: string): Promise<DuoMsg[]>;
  duoPost(id: string, text: string, re?: number, images?: string[]): Promise<unknown>;
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
  duoReact(id: string, n: number, like: 1 | -1 | 0): void;
  codexStart(id: string, cols: number, rows: number): void;
  codexInput(id: string, data: string): void;
  codexResize(id: string, cols: number, rows: number): void;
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
/** A limit window by its length: 5 hours, a week, else hours. */
const winLabel = (minutes: number, pct: number) => {
  const n = Math.round(pct);
  return minutes <= 360 && minutes >= 240 ? t("duo.h5", { n }) : minutes >= 6 * 1440 ? t("duo.week", { n })
    : t("duo.win", { h: Math.round(minutes / 60), n });
};

export class DuoPane {
  /** Codex terminal frame (goes into the left column under Claude's) and the chat column (the right part). */
  readonly codexBox = h("div", "term duo-codex");
  readonly codexHead = h("div", "duo-label", "");
  readonly claudeHead = h("div", "duo-label", "");
  readonly chat = h("section", "duo-chat");
  /** The divider between the chat and the Result pane (drag: the chat's width), and the pane itself. */
  readonly rsplit = h("div", "duo-rsplit");
  readonly result: DuoResult;
  private readonly list = h("div", "duo-list");
  private readonly replyBar = h("div", "duo-reply");
  private readonly input = h("textarea", "duo-input") as HTMLTextAreaElement;
  private readonly thumbs = h("div", "duo-thumbs");
  /** Images waiting in the input: saved files, sent with the next message. */
  private pending: { path: string; el: HTMLElement }[] = [];
  private readonly meterClaude = h("div", "duo-meter");
  private readonly meterCodex = h("div", "duo-meter");
  private readonly term: any;
  private readonly fit: any;
  private readonly msgs = new Map<number, { m: DuoMsg; el: HTMLElement }>();
  private replyTo?: number;
  private claude = { ctx: null as number | null, limits: undefined as Limits | undefined, busy: false };
  private codex: CodexInfo = {};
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
    box.append(this.input, send);
    this.replyBar.hidden = true;
    this.thumbs.hidden = true;
    this.chat.append(meters, this.list, this.replyBar, this.thumbs, box);
    // images: pasted into the input or dropped anywhere on the chat go with the next message
    this.input.addEventListener("paste", (e) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/") || IMAGE_FILE.test(f.name));
      if (!files.length) return;
      e.preventDefault();
      for (const f of files) void this.addImage(f);
    });
    this.chat.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
    this.chat.addEventListener("drop", (e) => {
      const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith("image/") || IMAGE_FILE.test(f.name));
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      for (const f of files) void this.addImage(f);
      this.input.focus();
    });
    send.addEventListener("click", () => void this.send());
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void this.send(); }
      else if (e.key === "Escape" && this.replyTo != null) { e.preventDefault(); this.setReply(undefined); }
    });
    this.result = new DuoResult(id, page, api);
    const w = Number(localStorage.getItem("duo-chat-w"));
    if (w > 0) page.style.setProperty("--duo-chat-w", `${w}px`);
    this.rsplit.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const x0 = e.clientX, w0 = this.chat.getBoundingClientRect().width;
      let last = w0;
      const move = (ev: MouseEvent) => {
        last = Math.round(Math.max(240, Math.min(window.innerWidth * 0.6, w0 + ev.clientX - x0)));
        page.style.setProperty("--duo-chat-w", `${last}px`);
      };
      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        localStorage.setItem("duo-chat-w", String(last));
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    });
    this.drawMeters();
    void api.duoChat(id).then((all) => { for (const m of all) this.put(m); this.empty(); this.scrollEnd(); });
  }

  /** Starts Codex once the tab's folder and server are up. */
  start() {
    if (this.started) return;
    this.started = true;
    this.refit();
    this.api.codexStart(this.id, this.term.cols, this.term.rows);
  }

  write(d: string) { this.term.write(d); }
  exited(code: number) { this.term.write(`\r\n\x1b[90m[${t("duo.codexExited", { code })}]\x1b[0m\r\n`); }

  refit() {
    if (!this.page.classList.contains("on")) return;
    try { this.fit.fit(); } catch { /* not laid out */ }
  }
  setFont(px: number) { if (this.term.options.fontSize !== px) { this.term.options.fontSize = px; this.refit(); } }
  setTheme() { try { this.term.options.theme = terminalTheme(this.page); } catch { /* disposed */ } }
  focus() { this.input.focus(); }
  dispose() { try { this.term.dispose(); } catch { /* gone */ } this.result.dispose(); }

  /** The terminals column's share of the page in a Duo (one for all Duo tabs, kept between starts). */
  static termsPct(p?: number) {
    if (p !== undefined) localStorage.setItem("duo-terms-pct", String(Math.round(p * 100) / 100));
    const v = Number(localStorage.getItem("duo-terms-pct"));
    if (v > 0) document.body.style.setProperty("--duo-terms-pct", `${v}%`);
  }

  setClaudeCtx(ctx: number | null) { this.claude.ctx = ctx; this.drawMeters(); }
  setClaudeLimits(l: Limits) { this.claude.limits = l; this.drawMeters(); }
  setClaudeBusy(busy: boolean) { this.claude.busy = busy; this.drawMeters(); }
  setCodex(info: CodexInfo) { this.codex = { ...this.codex, ...info }; this.drawMeters(); }

  /** A message came (new, or its like changed). */
  message(m: DuoMsg) {
    const atEnd = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40;
    this.put(m);
    this.empty();
    if (atEnd || m.from === "user") this.scrollEnd();
  }

  // ---------- internals ----------

  private drawMeters() {
    const row = (el: HTMLElement, name: string, busy: boolean, ctx: number | null | undefined, wins: string[]) => {
      el.replaceChildren(h("span", "duo-dot" + (busy ? " busy" : ""), ""), h("b", "", name),
        ...wins.map((w) => h("span", "duo-win", w)),
        ...(typeof ctx === "number" ? [h("span", "duo-win", t("duo.ctx", { n: Math.round(ctx) }))] : []));
      el.title = busy ? t("duo.working") : t("duo.idle");
    };
    const l = this.claude.limits;
    row(this.meterClaude, t("duo.claude"), this.claude.busy, this.claude.ctx,
      [...(l?.five ? [winLabel(300, l.five.pct)] : []), ...(l?.week ? [winLabel(10080, l.week.pct)] : [])]);
    row(this.meterCodex, t("duo.codex"), !!this.codex.busy, this.codex.ctx,
      (this.codex.wins ?? []).map((w) => winLabel(w.minutes, w.pct)));
  }

  private empty() {
    const none = !this.msgs.size;
    let hint = this.list.querySelector(".duo-empty");
    if (none && !hint) { hint = h("div", "duo-empty", t("duo.empty")); this.list.appendChild(hint); }
    if (!none) hint?.remove();
  }

  private put(m: DuoMsg) {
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
        imgs.appendChild(img);
      }
      el.appendChild(imgs);
    }
    // answering a message is its own button: a click on the text only selects it (no reply by accident)
    const acts = h("div", "duo-acts");
    const reply = h("button", "duo-like duo-replybtn", `↩ ${t("duo.reply")}`);
    reply.title = t("duo.replyTip");
    reply.addEventListener("click", (e) => { e.stopPropagation(); this.setReply(m.n); });
    acts.appendChild(reply);
    el.appendChild(acts);
    if (m.from !== "user") {
      const up = h("button", "duo-like" + (m.like === 1 ? " on" : ""), "👍");
      const down = h("button", "duo-like" + (m.like === -1 ? " on" : ""), "👎");
      up.title = t("duo.like");
      down.title = t("duo.dislike");
      up.addEventListener("click", (e) => { e.stopPropagation(); this.api.duoReact(this.id, m.n, m.like === 1 ? 0 : 1); });
      down.addEventListener("click", (e) => { e.stopPropagation(); this.api.duoReact(this.id, m.n, m.like === -1 ? 0 : -1); });
      acts.append(up, down);
    }
    if (old) old.el.replaceWith(el); else this.list.appendChild(el);
    this.msgs.set(m.n, { m, el });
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
    const text = this.input.value.trim(), images = this.pending.map((x) => x.path);
    if (!text && !images.length) return;
    this.input.value = "";
    this.pending = [];
    this.thumbs.replaceChildren();
    this.thumbs.hidden = true;
    const re = this.replyTo;
    this.setReply(undefined);
    await this.api.duoPost(this.id, text, re, images);
  }

  /** A pasted or dropped image: saved by Focus, shown above the input with ×, sent with the next message. */
  private async addImage(f: File) {
    const ext = /\.([a-z0-9]+)$/i.exec(f.name)?.[1] || f.type.split("/")[1] || "png";
    const saved = await this.api.saveImage(new Uint8Array(await f.arrayBuffer()), ext);
    const el = h("div", "duo-thumb");
    const img = document.createElement("img");
    img.src = fileUrl(saved);
    const x = h("button", "duo-thumb-x", "×");
    x.title = t("duo.removeImage");
    const item = { path: saved, el };
    x.addEventListener("click", () => {
      this.pending = this.pending.filter((p) => p !== item);
      el.remove();
      this.thumbs.hidden = !this.pending.length;
    });
    el.append(img, x);
    this.thumbs.appendChild(el);
    this.thumbs.hidden = false;
    this.pending.push(item);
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
