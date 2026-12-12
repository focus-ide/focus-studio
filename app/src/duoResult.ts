// Focus Duo: the Result pane next to the chat - the task's page (a playable, a 3D scene, a site) as the user sees it, at
// a phone's or a desktop's size. Focus (main) serves the task folder over http on this computer and reloads the page
// when its files change; each agent looks and taps at its own hidden copy (result_* tools), so this one is the user's.
// "Frame to chat": the user's frame with red numbered marks and a note goes to the chat as the user's message.
import { t } from "./i18n.js";

export type Device = "phone" | "phone-land" | "desktop";
export interface ResultInfo { url?: string; file?: string; device: Device }
export interface ResultApi {
  duoResultState(id: string): Promise<ResultInfo>;
  duoResultDevice(id: string, device: string): void;
  duoResultRestart(id: string): Promise<unknown>;
  duoResultGrab(rect: { x: number; y: number; width: number; height: number }): Promise<string>;
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
  duoPost(id: string, text: string, re?: number, images?: string[]): Promise<unknown>;
}

const DEVICES: Record<Device, { w: number; h: number; icon: string; key: string }> = {
  phone: { w: 390, h: 844, icon: "▯", key: "duo.devPhone" },
  "phone-land": { w: 844, h: 390, icon: "▭", key: "duo.devLand" },
  desktop: { w: 1280, h: 800, icon: "🖥", key: "duo.devDesktop" },
};

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const btn = (text: string, tip: string, cls = "") => {
  const b = h("button", "duo-rbtn" + (cls ? " " + cls : ""), text) as HTMLButtonElement;
  b.title = tip;
  return b;
};

export class DuoResult {
  readonly root = h("section", "duo-result");
  private readonly stage = h("div", "duo-rstage");
  private readonly frameBox = h("div", "duo-rdev");
  private readonly hint = h("div", "duo-rempty", "");
  private readonly fileEl = h("span", "duo-rfile", "");
  private readonly devBtns = new Map<Device, HTMLButtonElement>();
  private readonly autoBtn: HTMLButtonElement;
  private readonly termsBtn: HTMLButtonElement;
  private frame?: HTMLIFrameElement;
  private info: ResultInfo = { device: "phone" };
  private auto = true;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: ResultApi) {
    const bar = h("div", "duo-rbar");
    const devs = h("div", "duo-rdevs");
    for (const d of Object.keys(DEVICES) as Device[]) {
      const b = btn(DEVICES[d].icon, t(DEVICES[d].key));
      b.addEventListener("click", () => this.setDevice(d));
      this.devBtns.set(d, b);
      devs.appendChild(b);
    }
    const reload = btn("⟳", t("duo.reloadTip"));
    reload.addEventListener("click", () => this.reload(true));
    const restart = btn("⏮", t("duo.restartTip"));
    restart.addEventListener("click", () => void this.restart());
    this.autoBtn = btn(t("duo.auto"), t("duo.autoTip"), "on");
    this.autoBtn.addEventListener("click", () => { this.auto = !this.auto; this.autoBtn.classList.toggle("on", this.auto); });
    const grab = btn(`📷 ${t("duo.frameToChat")}`, t("duo.frameToChatTip"), "duo-rgrab");
    grab.addEventListener("click", () => void this.mark());
    this.termsBtn = btn("⇥", t("duo.termsHide"));
    this.termsBtn.addEventListener("click", () => this.toggleTerms());
    bar.append(devs, reload, restart, this.autoBtn, this.fileEl, grab, this.termsBtn);
    this.hint.textContent = t("duo.resultEmpty");
    this.stage.append(this.frameBox, this.hint);
    this.root.append(bar, this.stage);
    new ResizeObserver(() => this.fit()).observe(this.stage);
    this.draw();
    void api.duoResultState(id).then((i) => this.show(i)).catch(() => undefined);
  }

  /** The page opened (by an agent's result_open, or restored with the tab) or its device changed. */
  show(info: ResultInfo) {
    const fresh = info.url !== this.info.url;
    this.info = { ...info };
    if (fresh) this.load();
    this.draw();
  }

  /** Its files changed: the page anew (unless the user turned auto-reload off for this pane). */
  reload(force = false) {
    if (force || this.auto) this.load();
  }

  dispose() { this.frame?.remove(); this.frame = undefined; }

  // ---------- internals ----------

  private load() {
    this.frame?.remove();
    this.frame = undefined;
    if (!this.info.url) return;
    const f = document.createElement("iframe");
    // its own origin (the tab's local server), and no way out of the pane: no top navigation, popups or dialogs
    f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-pointer-lock");
    f.setAttribute("allow", "autoplay; fullscreen; gamepad; xr-spatial-tracking; accelerometer; gyroscope");
    f.src = this.info.url;
    this.frame = f;
    this.frameBox.appendChild(f);
    this.fit();
  }

  private async restart() {
    await this.api.duoResultRestart(this.id).catch(() => undefined); // the page's saved data (progress, settings) goes
    this.load();
  }

  /** The user's choice: this pane and, from their next look, the agents' copies. */
  private setDevice(d: Device) {
    if (this.info.device === d) return;
    this.info.device = d;
    this.api.duoResultDevice(this.id, d);
    this.draw();
  }

  private draw() {
    for (const [d, b] of this.devBtns) b.classList.toggle("on", d === this.info.device);
    const where = this.info.file ?? this.info.url ?? "";
    this.fileEl.textContent = where ? where.split(/[\\/]/).slice(-2).join("/") : "";
    this.fileEl.title = where;
    this.hint.hidden = !!this.info.url;
    this.frameBox.hidden = !this.info.url;
    this.termsBtn.textContent = this.page.classList.contains("terms-off") ? "⇤" : "⇥";
    this.termsBtn.title = t(this.page.classList.contains("terms-off") ? "duo.termsShow" : "duo.termsHide");
    this.fit();
  }

  /** The page at its device's size, scaled down to fit the pane (never up). */
  private fit() {
    const d = DEVICES[this.info.device];
    const W = this.stage.clientWidth - 16, H = this.stage.clientHeight - 16;
    if (W <= 0 || H <= 0) return;
    const s = Math.min(1, W / d.w, H / d.h);
    this.frameBox.style.width = `${Math.round(d.w * s)}px`;
    this.frameBox.style.height = `${Math.round(d.h * s)}px`;
    if (this.frame) {
      this.frame.style.width = `${d.w}px`;
      this.frame.style.height = `${d.h}px`;
      this.frame.style.transform = `scale(${s})`;
    }
  }

  private toggleTerms() {
    this.page.classList.toggle("terms-off");
    this.draw();
  }

  /** "Frame to chat": the user's frame, marks where they click, a note - posted as the user's message with the image. */
  private async mark() {
    if (!this.frame || !this.info.url) return;
    const r = this.frame.getBoundingClientRect();
    const data = await this.api.duoResultGrab({ x: r.left, y: r.top, width: r.width, height: r.height }).catch(() => "");
    if (!data) return;
    const back = h("div", "duo-mark");
    const card = h("div", "duo-mark-card");
    const pic = h("div", "duo-mark-pic");
    const img = document.createElement("img");
    img.src = data;
    pic.appendChild(img);
    const marks: { x: number; y: number; el: HTMLElement }[] = [];
    pic.addEventListener("click", (e) => {
      const b = img.getBoundingClientRect();
      const x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
      if (x < 0 || y < 0 || x > 1 || y > 1) return;
      const el = h("span", "duo-mark-dot");
      el.dataset.n = String(marks.length + 1);
      el.style.left = `${x * 100}%`;
      el.style.top = `${y * 100}%`;
      pic.appendChild(el);
      marks.push({ x, y, el });
      note.focus();
    });
    const note = h("input", "duo-mark-note") as HTMLInputElement;
    note.placeholder = t("duo.markNote");
    const row = h("div", "duo-mark-row");
    const clear = h("button", "", t("duo.markClear"));
    const cancel = h("button", "", t("duo.markCancel"));
    const send = h("button", "dlg-primary", t("duo.markSend")) as HTMLButtonElement;
    row.append(h("span", "duo-mark-hint", t("duo.markHint")), clear, cancel, send);
    card.append(pic, note, row);
    back.appendChild(card);
    const close = () => { document.removeEventListener("keydown", key, true); back.remove(); };
    const key = (e: KeyboardEvent) => {
      if (getComputedStyle(back).visibility === "hidden") return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Enter" && document.activeElement === note) { e.preventDefault(); void go(); }
    };
    const go = async () => {
      send.disabled = true;
      try {
        const path = await this.api.saveImage(await burn(img, marks), "png");
        await this.api.duoPost(this.id, note.value.trim() || t("duo.markDefault"), undefined, [path]);
        close();
      } catch { send.disabled = false; }
    };
    clear.addEventListener("click", () => { for (const m of marks) m.el.remove(); marks.length = 0; note.focus(); });
    cancel.addEventListener("click", close);
    send.addEventListener("click", () => void go());
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    document.addEventListener("keydown", key, true);
    this.page.appendChild(back);
    note.focus();
  }
}

/** The frame with its marks burnt in: a red ring with a white edge and its number at each spot. */
async function burn(img: HTMLImageElement, marks: { x: number; y: number }[]): Promise<Uint8Array> {
  if (!img.complete) await new Promise((r) => { img.onload = r; img.onerror = r; });
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext("2d")!;
  g.drawImage(img, 0, 0);
  const R = Math.max(14, Math.round(Math.min(c.width, c.height) * 0.045));
  marks.forEach((m, i) => {
    const x = m.x * c.width, y = m.y * c.height;
    g.lineWidth = Math.max(3, R / 4);
    g.strokeStyle = "#fff";
    g.beginPath(); g.arc(x, y, R + g.lineWidth / 2, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = "#ff2d2d";
    g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.stroke();
    const fs = Math.max(12, Math.round(R * 0.9));
    g.font = `bold ${fs}px sans-serif`;
    g.textBaseline = "middle";
    g.textAlign = "center";
    const lx = x + R * 0.9, ly = y - R * 0.9;
    g.fillStyle = "#ff2d2d";
    g.beginPath(); g.arc(lx, ly, fs * 0.7, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#fff";
    g.fillText(String(i + 1), lx, ly + 1);
  });
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  if (!blob) throw new Error("no image");
  return new Uint8Array(await blob.arrayBuffer());
}
