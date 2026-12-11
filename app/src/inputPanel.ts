import { t } from "./i18n.js";

// Input panel under the terminal: multi-line prompt for claude with images, @files, /commands and history.

export interface InputApi {
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
  mentionPath(tabId: string, abs: string): Promise<string>;
  listFiles(tabId: string): Promise<string[]>;
  listSlash(tabId: string): Promise<{ name: string; description: string; source: string }[]>;
  pathForFile(file: File): string;
}

export interface InputHost {
  tabId: string;
  write(data: string): void; // raw bytes to claude's pty
  reset?(): void; // the "Reset" button: Claude starts over with an empty conversation
}

interface Attachment { path: string; url: string; el: HTMLElement }
interface Suggestion { label: string; detail: string; insert: string }

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i;
const paste = (s: string) => `\x1b[200~${s}\x1b[201~`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Subsequence match; bonus for runs, word starts and the file name part. Null = no match. */
function fuzzy(query: string, text: string): number | null {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 0;
  const base = t.lastIndexOf("/") + 1;
  let qi = 0, score = 0, last = -2;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] !== q[qi]) continue;
    score += (last === i - 1 ? 5 : 1) + (i >= base ? 2 : 0) + (i === 0 || "/._- :".includes(t[i - 1]) ? 3 : 0);
    last = i;
    qi++;
  }
  if (qi < q.length) return null;
  if (t.slice(base).startsWith(q)) score += 20;
  return score - t.length * 0.01;
}

export class InputPanel {
  readonly root = document.createElement("div");
  private readonly ta = document.createElement("textarea");
  private readonly thumbs = document.createElement("div");
  private readonly popup = document.createElement("ul");
  private attachments: Attachment[] = [];
  private history: string[] = [];
  private histIdx = 0;
  private draft = "";
  private items: Suggestion[] = [];
  private sel = 0;
  private range?: { start: number; end: number };
  private files?: { at: number; list: string[] };
  private slash?: Suggestion[];
  private sending = false;
  /** Images sent from this panel, oldest first (claude sees them as [Image #N], without the file): a report can attach them. */
  readonly sentImages: string[] = [];

  constructor(private readonly host: InputHost, private readonly api: InputApi) {
    this.root.className = "input-panel";
    this.thumbs.className = "thumbs";
    this.popup.className = "suggest";
    this.popup.hidden = true;
    this.ta.className = "prompt";
    this.ta.placeholder = t("input.placeholder");
    this.ta.spellcheck = false;

    const bar = document.createElement("div");
    bar.className = "input-bar";
    const btn = (text: string, title: string, fn: () => void, cls = "") => {
      const b = document.createElement("button");
      b.textContent = text;
      b.title = title;
      if (cls) b.className = cls;
      b.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the textarea
      b.addEventListener("click", fn);
      bar.appendChild(b);
    };
    btn(t("input.stop"), t("input.stopTip"), () => this.host.write("\x1b"));
    btn("⇧Tab", t("input.modeTip"), () => this.host.write("\x1b[Z"));
    if (host.reset) btn(t("input.reset"), t("input.resetTip"), () => host.reset?.());
    const spacer = document.createElement("span");
    spacer.className = "spacer";
    bar.appendChild(spacer);
    btn(t("input.send"), "Enter", () => void this.send(), "primary");

    this.root.append(this.popup, this.thumbs, this.ta, bar);

    this.ta.addEventListener("keydown", (e) => this.onKey(e));
    this.ta.addEventListener("input", () => { void this.suggest(); this.onChange?.(); });
    this.ta.addEventListener("click", () => void this.suggest());
    this.ta.addEventListener("blur", () => setTimeout(() => this.closePopup(), 150));
    this.ta.addEventListener("paste", (e) => void this.onPaste(e));
  }

  /** Called when the text changes (the window saves drafts). */
  onChange?: () => void;

  get value() { return this.ta.value; }
  set value(v: string) { this.ta.value = v; }

  focus() { this.ta.focus(); }

  /** Insert text at the caret (e.g. a question from the view). */
  insert(text: string) {
    const { selectionStart: s, selectionEnd: e, value } = this.ta;
    this.ta.value = value.slice(0, s) + text + value.slice(e);
    this.ta.selectionStart = this.ta.selectionEnd = s + text.length;
    this.ta.focus();
  }

  /** Files dropped on the tab: images become attachments, other files @mentions. */
  async dropFiles(files: File[]) {
    for (const f of files) {
      const p = this.api.pathForFile(f);
      if (f.type.startsWith("image/") || IMAGE_EXT.test(f.name)) await this.addImageBlob(f, p);
      else if (p) this.insert(`@${await this.api.mentionPath(this.host.tabId, p)} `);
    }
  }

  /** Self-test: fill the panel and send it. */
  async fillAndSend(text: string, imagePath?: string) {
    this.ta.value = text;
    if (imagePath) this.addAttachment(imagePath, "file:///" + imagePath.replace(/\\/g, "/").replace(/^\//, ""));
    await this.send();
  }

  // ---------- sending ----------

  async send() {
    if (this.sending) return;
    const text = this.ta.value;
    const images = this.attachments.map((a) => a.path);
    if (!text.trim() && images.length === 0) {
      this.host.write("\r"); // empty Enter: confirm in claude dialogs
      return;
    }
    this.sending = true;
    try {
      if (text.trim()) this.history.push(text);
      this.sentImages.push(...images);
      this.sentImages.splice(0, Math.max(0, this.sentImages.length - 20));
      this.histIdx = this.history.length;
      this.draft = "";
      this.ta.value = "";
      this.clearAttachments();
      this.closePopup();
      this.onChange?.();
      // Each image path as its own paste: claude turns a pasted image path into [Image #N].
      for (const p of images) {
        this.host.write(paste(p));
        await sleep(150);
      }
      if (text) this.host.write(paste((images.length ? " " : "") + text));
      await sleep(150);
      this.host.write("\r");
    } finally {
      this.sending = false;
      this.ta.focus();
    }
  }

  // ---------- images ----------

  private async onPaste(e: ClipboardEvent) {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length === 0) return;
    e.preventDefault();
    for (const f of files) {
      const p = this.api.pathForFile(f);
      if (f.type.startsWith("image/") || IMAGE_EXT.test(f.name)) await this.addImageBlob(f, p);
      else if (p) this.insert(`@${await this.api.mentionPath(this.host.tabId, p)} `);
    }
  }

  private async addImageBlob(blob: Blob, sourcePath?: string) {
    const ext = (sourcePath && /\.([a-z0-9]+)$/i.exec(sourcePath)?.[1]) || blob.type.split("/")[1] || "png";
    const saved = await this.api.saveImage(new Uint8Array(await blob.arrayBuffer()), ext);
    this.addAttachment(saved, URL.createObjectURL(blob));
  }

  private addAttachment(path: string, url: string) {
    const el = document.createElement("div");
    el.className = "thumb";
    el.title = path;
    const img = document.createElement("img");
    img.src = url;
    const x = document.createElement("button");
    x.textContent = "×";
    x.title = t("input.remove");
    const att: Attachment = { path, url, el };
    x.addEventListener("mousedown", (e) => e.preventDefault());
    x.addEventListener("click", () => {
      this.attachments = this.attachments.filter((a) => a !== att);
      el.remove();
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    });
    el.append(img, x);
    this.thumbs.appendChild(el);
    this.attachments.push(att);
  }

  private clearAttachments() {
    for (const a of this.attachments) if (a.url.startsWith("blob:")) URL.revokeObjectURL(a.url);
    this.attachments = [];
    this.thumbs.innerHTML = "";
  }

  // ---------- keys and history ----------

  private onKey(e: KeyboardEvent) {
    if (!this.popup.hidden && this.items.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        this.sel = (this.sel + (e.key === "ArrowDown" ? 1 : -1) + this.items.length) % this.items.length;
        this.renderPopup();
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        this.accept(this.items[this.sel]);
        return;
      }
      if (e.key === "Escape") { e.preventDefault(); this.closePopup(); return; }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void this.send();
      return;
    }
    const { value, selectionStart: s, selectionEnd: end } = this.ta;
    if (e.key === "ArrowUp" && s === end && !value.slice(0, s).includes("\n") && this.histIdx > 0) {
      e.preventDefault();
      if (this.histIdx === this.history.length) this.draft = value;
      this.setText(this.history[--this.histIdx]);
    } else if (e.key === "ArrowDown" && s === end && !value.slice(s).includes("\n") && this.histIdx < this.history.length) {
      e.preventDefault();
      this.histIdx++;
      this.setText(this.histIdx === this.history.length ? this.draft : this.history[this.histIdx]);
    }
  }

  private setText(t: string) {
    this.ta.value = t;
    this.ta.selectionStart = this.ta.selectionEnd = t.length;
  }

  // ---------- completion ----------

  private async suggest() {
    const { value, selectionStart: pos, selectionEnd } = this.ta;
    if (pos !== selectionEnd) return this.closePopup();
    const before = value.slice(0, pos);
    const lineStart = before.lastIndexOf("\n") + 1;
    const slash = /^\/([^\s]*)$/.exec(before.slice(lineStart));
    const at = /(^|\s)@([^\s@]*)$/.exec(before);
    let items: Suggestion[] = [];
    if (slash) {
      this.range = { start: lineStart, end: pos };
      items = this.rank(slash[1], await this.slashItems(), (s) => s.label);
    } else if (at) {
      this.range = { start: pos - at[2].length - 1, end: pos };
      const files = await this.fileList();
      items = this.rank(at[2], files.map((f) => ({ label: f, detail: "", insert: `@${f} ` })), (s) => s.label);
    } else {
      return this.closePopup();
    }
    // The text may have changed while lists were loading.
    if (this.ta.value !== value || this.ta.selectionStart !== pos) return;
    this.items = items;
    this.sel = 0;
    if (!items.length) return this.closePopup();
    this.popup.hidden = false;
    this.renderPopup();
  }

  private rank(q: string, all: Suggestion[], key: (s: Suggestion) => string): Suggestion[] {
    const scored: [number, Suggestion][] = [];
    for (const s of all) {
      const sc = fuzzy(q, key(s));
      if (sc !== null) scored.push([sc, s]);
    }
    return scored.sort((a, b) => b[0] - a[0]).slice(0, 12).map((x) => x[1]);
  }

  private async fileList(): Promise<string[]> {
    if (!this.files || Date.now() - this.files.at > 20_000)
      this.files = { at: Date.now(), list: await this.api.listFiles(this.host.tabId) };
    return this.files.list;
  }

  private async slashItems(): Promise<Suggestion[]> {
    if (!this.slash) {
      const list = await this.api.listSlash(this.host.tabId);
      this.slash = list.map((c) => ({ label: "/" + c.name, detail: `${c.description}${c.source === "claude" ? "" : ` · ${c.source}`}`, insert: `/${c.name} ` }));
    }
    return this.slash;
  }

  private renderPopup() {
    this.popup.innerHTML = "";
    this.items.forEach((s, i) => {
      const li = document.createElement("li");
      if (i === this.sel) li.className = "on";
      const a = document.createElement("span");
      a.className = "label";
      a.textContent = s.label;
      const b = document.createElement("span");
      b.className = "detail";
      b.textContent = s.detail;
      li.append(a, b);
      li.addEventListener("mousedown", (e) => { e.preventDefault(); this.accept(s); });
      this.popup.appendChild(li);
    });
    (this.popup.children[this.sel] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  }

  private accept(s: Suggestion) {
    if (!this.range) return;
    const v = this.ta.value;
    this.ta.value = v.slice(0, this.range.start) + s.insert + v.slice(this.range.end);
    this.ta.selectionStart = this.ta.selectionEnd = this.range.start + s.insert.length;
    this.closePopup();
    this.ta.focus();
  }

  private closePopup() {
    this.popup.hidden = true;
    this.items = [];
    this.range = undefined;
  }
}
