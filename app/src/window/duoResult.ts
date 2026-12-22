// The result frame: the task's page (a playable, a 3D scene, a site) as the user sees it, at a phone's or a desktop's
// size. Focus (main) serves the tab's folder over http on this computer and reloads the page
// when a file it loaded changes; with "Auto" off a badge offers the new version instead. Each AI looks and taps at
// its own hidden copy (result_* tools), so this one is the user's.
// "Frame to chat": the result, an area or the whole window, with red numbered marks and a note, goes to the chat as the
// user's message.
// "Versions": the folder's versions (duoVersions.ts); an old one is shown here read-only under a banner.
import { t } from "./i18n.js";
import { confirmYesNo, showError } from "./filesPanel.js";
import { openVersionsMenu, versionTime, type VersionRow, type VersionsApi } from "./duoVersions.js";

export type Device = "phone" | "phone-land" | "desktop";
export interface ResultInfo { url?: string; file?: string; device: Device }
export interface ResultApi extends VersionsApi {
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

/** A rectangle in the window grab's pixels. */
interface Box { x: number; y: number; w: number; h: number }
type GrabMode = "result" | "area" | "window";

export class DuoResult {
  readonly root = h("section", "duo-result");
  private readonly stage = h("div", "duo-rstage");
  private readonly frameBox = h("div", "duo-rdev");
  private readonly hint = h("div", "duo-rempty", "");
  private readonly fileEl = h("span", "duo-rfile", "");
  private readonly devBtns = new Map<Device, HTMLButtonElement>();
  private readonly autoBtn: HTMLButtonElement;
  /** "New version - reload": files the page loaded changed while "Auto" is off. */
  private readonly newBtn: HTMLButtonElement;
  private readonly changed = new Set<string>();
  /** The pane's bar: its title (the handle to move the pane) and its buttons. */
  readonly head = h("div", "duo-rbar");
  private frame?: HTMLIFrameElement;
  /** The person sees the pane; the page is to be loaded once they do. */
  private shown = false;
  private stale = false;
  private info: ResultInfo = { device: "phone" };
  private auto = true;
  /** "Versions ▾" and its menu; an old version shown in the pane (read-only) under the banner. */
  private readonly verBtn: HTMLButtonElement;
  private readonly banner = h("div", "duo-rver");
  private readonly bannerText = h("span", "duo-rver-text");
  private verClose?: () => void;
  private viewing?: { hash: string; short: string; at: number; page: string; url?: string };
  private git = true;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: ResultApi) {
    const bar = this.head;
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
    this.newBtn = btn(t("duo.newVersion"), "", "duo-rnew");
    this.newBtn.hidden = true;
    this.newBtn.addEventListener("click", () => this.load());
    const grab = btn(`📷 ${t("duo.frameToChat")}`, t("duo.frameToChatTip"), "duo-rgrab");
    grab.addEventListener("click", () => void this.mark());
    this.verBtn = btn(`${t("duo.versions")} ▾`, t("duo.versionsTip"), "duo-rvers");
    this.verBtn.addEventListener("click", () => void this.versions());
    this.verBtn.hidden = true; // shown when versions are on in the settings
    void api.duoHasGit().then((ok) => {
      if (ok === null) return;
      this.verBtn.hidden = false;
      this.git = ok;
      if (ok) return;
      this.verBtn.classList.add("off");
      this.verBtn.title = this.head.title = t("duo.verNoGit"); // said once, in the pane's header
    }).catch(() => undefined);
    bar.append(h("span", "duo-ptitle", t("duo.result")), devs, reload, restart, this.autoBtn, this.newBtn, this.fileEl, this.verBtn, grab);
    const backBtn = btn(t("duo.verBack"), t("duo.verBackTip"), "duo-rver-back");
    backBtn.addEventListener("click", () => void this.back());
    this.banner.append(this.bannerText, backBtn);
    this.banner.hidden = true;
    this.hint.textContent = t("duo.resultEmpty");
    this.stage.append(this.frameBox, this.hint);
    this.root.append(bar, this.banner, this.stage);
    new ResizeObserver(() => this.fit()).observe(this.stage);
    this.draw();
    void api.duoResultState(id).then((i) => this.show(i)).catch(() => undefined);
  }

  /** The person sees the pane or not (not in the set, another tab in front). A page that runs stays as it is; one that is
   *  new or changed meanwhile loads now. */
  setShown(on: boolean) {
    this.shown = on;
    if (on && this.stale) this.load();
  }

  /** The page opened (by an agent's result_open, or restored with the tab) or its device changed. */
  show(info: ResultInfo) {
    const fresh = info.url !== this.info.url;
    this.info = { ...info };
    if (fresh && !this.viewing) this.load(); // an old version on view stays until "back to the current"
    this.draw();
  }

  /** Files the page loaded changed: the page anew - or, with "Auto" off, the badge "new version" (the user's game is
   *  not cut short; a click on it reloads). An old version on view is not touched. */
  reload(force = false, files: string[] = []) {
    if (this.viewing && !force) return;
    if (force || this.auto) { this.load(); return; }
    if (!this.info.url) return;
    for (const f of files) this.changed.add(f);
    const list = [...this.changed];
    this.newBtn.title = t("duo.newVersionTip", { files: list.length > 6 ? `${list.slice(0, 6).join(", ")}…` : list.join(", ") || "—" });
    this.newBtn.hidden = false;
  }

  dispose() { this.verClose?.(); this.frame?.remove(); this.frame = undefined; }

  /** The user's pane on the screen (window pixels) for the tab's cover: only while it shows the current page. */
  coverRect(): { x: number; y: number; width: number; height: number } | undefined {
    if (this.viewing || !this.frame || !this.info.url || !this.page.classList.contains("on") || document.hidden) return undefined;
    const b = this.frameBox.getBoundingClientRect();
    return b.width >= 40 && b.height >= 40 ? { x: b.left, y: b.top, width: b.width, height: b.height } : undefined;
  }

  // ---------- versions ----------

  private async versions() {
    if (this.verClose) { this.verClose(); return; }
    const rows = this.git ? await this.api.duoVersions(this.id).catch(() => [] as VersionRow[]) : [];
    if (this.verClose) return;
    this.verClose = openVersionsMenu(this.verBtn, rows, {
      git: this.git, viewing: this.viewing?.hash,
      show: (r) => void this.view(r), restore: (r) => void this.restore(r),
      closed: () => { this.verClose = undefined; },
    });
  }

  /** An old version in the pane, read-only: its files from .duo/versions/<hash>, served apart from the current ones. */
  private async view(r: VersionRow) {
    const v = await this.api.duoVersionView(this.id, r.hash).catch((e) => ({ error: String(e) }));
    if ("error" in v) { void showError(t("duo.verViewFailed"), v.error); return; }
    this.viewing = { hash: r.hash, ...v };
    this.bannerText.textContent = t("duo.verBanner", { when: versionTime(v.at) }) +
      (v.url ? "" : ` · ${t("duo.verNoPage", { page: v.page || "index.html" })}`);
    this.bannerText.title = `${r.short} · ${r.who} · ${r.text}`;
    this.load();
    this.draw();
  }

  /** "Back to the current": the current page again; the version folders go. */
  private async back() {
    if (!this.viewing) return;
    this.viewing = undefined;
    this.load();
    this.draw();
    await this.api.duoVersionBack(this.id).catch(() => undefined);
  }

  /** "Return this version": asked first; the folder's files become the version's as a new version (what is there now
   *  is saved before), the AIs are told in the chat. */
  private async restore(r: VersionRow) {
    const ok = await confirmYesNo(t("duo.verRestoreAsk", { when: versionTime(r.at) }), t("duo.verRestoreText"));
    if (!ok) return;
    if (this.viewing) await this.back();
    const res = await this.api.duoVersionRestore(this.id, r.hash).catch((e) => ({ error: String(e) }));
    if ("error" in res) void showError(t("duo.verRestoreFailed"), res.error);
    else if (res.same) void showError(res.text);
  }

  // ---------- internals ----------

  private load() {
    this.stale = !this.shown; // nobody sees it: it waits for setShown
    if (this.stale) return;
    this.changed.clear();
    this.newBtn.hidden = true;
    this.frame?.remove();
    this.frame = undefined;
    const url = this.viewing ? this.viewing.url : this.info.url;
    if (!url) return;
    const f = document.createElement("iframe");
    // its own origin (the tab's local server), and no way out of the pane: no top navigation, popups or dialogs
    f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-pointer-lock");
    f.setAttribute("allow", "autoplay; fullscreen; gamepad; xr-spatial-tracking; accelerometer; gyroscope");
    f.src = url;
    this.frame = f;
    this.frameBox.appendChild(f);
    this.fit();
  }

  private async restart() {
    await this.api.duoResultRestart(this.id).catch(() => undefined); // the page's saved data (progress, settings) goes
    this.load();
  }

  /** The user's choice: this pane and, from their next look, the agents' copies that have no size of their own. */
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
    this.banner.hidden = !this.viewing;
    this.root.classList.toggle("viewing", !!this.viewing);
    const shown = this.viewing ? !!this.viewing.url : !!this.info.url;
    this.hint.hidden = shown || !!this.viewing;
    this.frameBox.hidden = !shown;
    this.fit();
  }

  /** A phone page at its screen's size, scaled down to fit the pane (never up); a desktop page fills the pane like a
   *  browser window of that size (a game gets the whole pane, and its resize as the pane changes). */
  private fit() {
    const d = DEVICES[this.info.device];
    const W = this.stage.clientWidth - 16, H = this.stage.clientHeight - 16;
    if (W <= 0 || H <= 0) return;
    const fill = this.info.device === "desktop";
    const w = fill ? W : d.w, hh = fill ? H : d.h, s = fill ? 1 : Math.min(1, W / d.w, H / d.h);
    this.frameBox.style.width = `${Math.round(w * s)}px`;
    this.frameBox.style.height = `${Math.round(hh * s)}px`;
    if (this.frame) {
      this.frame.style.width = `${w}px`;
      this.frame.style.height = `${hh}px`;
      this.frame.style.transform = s === 1 ? "" : `scale(${s})`;
    }
  }

  /** "Frame to chat": the whole window is grabbed once; the user sends only the result, an area of it or all of it,
   *  marks where they click (they keep their places when the choice changes), adds a note - posted as the user's
   *  message with the image. */
  private async mark() {
    if (!this.frame || !this.info.url) return;
    const fr = this.frame.getBoundingClientRect();
    const data = await this.api.duoResultGrab({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }).catch(() => "");
    if (!data) return;
    const full = new Image();
    full.src = data;
    await full.decode().catch(() => undefined);
    if (!full.naturalWidth) return;
    const k = full.naturalWidth / window.innerWidth, FW = full.naturalWidth, FH = full.naturalHeight;
    const clip = (b: Box): Box => {
      const x = Math.max(0, Math.min(FW - 1, b.x)), y = Math.max(0, Math.min(FH - 1, b.y));
      return { x, y, w: Math.max(1, Math.min(FW - x, b.w - (x - b.x))), h: Math.max(1, Math.min(FH - y, b.h - (y - b.y))) };
    };
    const whole: Box = { x: 0, y: 0, w: FW, h: FH };
    const result = clip({ x: fr.left * k, y: fr.top * k, w: fr.width * k, h: fr.height * k });
    let mode: GrabMode = "result", crop = result, area: Box | undefined;
    /** Marks in the grab's pixels: a mark outside the chosen part is not shown and not sent. */
    const marks: { x: number; y: number }[] = [];

    const back = h("div", "duo-mark");
    const card = h("div", "duo-mark-card");
    const modes = h("div", "duo-mark-modes");
    const modeBtns = new Map<GrabMode, HTMLButtonElement>();
    for (const [m, key] of [["result", "duo.grabResult"], ["area", "duo.grabArea"], ["window", "duo.grabWindow"]] as [GrabMode, string][]) {
      const b = h("button", "", t(key)) as HTMLButtonElement;
      b.addEventListener("click", () => setMode(m));
      modeBtns.set(m, b);
      modes.appendChild(b);
    }
    const sizeEl = h("span", "duo-mark-size");
    // what the agents get: full or 1/2..1/4 of the side (tokens and context go with the area); one choice for all Duos
    const scaleEl = document.createElement("select");
    scaleEl.className = "duo-mark-scale";
    scaleEl.title = t("duo.frameScale");
    for (const s of [1, 2, 3, 4]) scaleEl.add(new Option(s === 1 ? t("duo.frameScaleFull") : `1/${s}`, String(s)));
    scaleEl.value = String(frameScale());
    scaleEl.addEventListener("change", () => { try { localStorage.setItem(FRAME_SCALE_KEY, scaleEl.value); } catch { /* full */ } render(); });
    modes.append(sizeEl, scaleEl);
    const pic = h("div", "duo-mark-pic");
    const view = document.createElement("canvas");
    const sel = h("div", "duo-mark-sel");
    sel.hidden = true;
    pic.append(view, sel);
    const note = h("input", "duo-mark-note") as HTMLInputElement;
    note.placeholder = t("duo.markNote");
    const row = h("div", "duo-mark-row");
    const hintEl = h("span", "duo-mark-hint", t("duo.markHint"));
    const clear = h("button", "", t("duo.markClear"));
    const cancel = h("button", "", t("duo.markCancel"));
    const send = h("button", "dlg-primary", t("duo.markSend")) as HTMLButtonElement;
    row.append(hintEl, clear, cancel, send);
    card.append(modes, pic, note, row);
    back.appendChild(card);

    const picking = () => mode === "area" && !area; // drawing the area, not marking yet
    const inCrop = (m: { x: number; y: number }) => m.x >= crop.x && m.y >= crop.y && m.x < crop.x + crop.w && m.y < crop.y + crop.h;
    const render = () => {
      view.width = Math.round(crop.w);
      view.height = Math.round(crop.h);
      view.getContext("2d")!.drawImage(full, crop.x, crop.y, crop.w, crop.h, 0, 0, view.width, view.height);
      for (const d of Array.from(pic.querySelectorAll(".duo-mark-dot"))) d.remove();
      marks.filter(inCrop).forEach((m, i) => {
        const el = h("span", "duo-mark-dot");
        el.dataset.n = String(i + 1);
        el.style.left = `${((m.x - crop.x) / crop.w) * 100}%`;
        el.style.top = `${((m.y - crop.y) / crop.h) * 100}%`;
        pic.appendChild(el);
      });
      for (const [m, b] of modeBtns) b.classList.toggle("on", m === mode);
      const s = frameScale();
      sizeEl.textContent = `${Math.round(crop.w / s)}×${Math.round(crop.h / s)}${mode === "window" ? " · " + t("duo.grabWindowNote") : ""}`;
      hintEl.textContent = picking() ? t("duo.grabAreaHint") : t("duo.markHint");
      pic.classList.toggle("picking", picking());
      send.disabled = picking();
    };
    const setMode = (m: GrabMode) => {
      mode = m;
      if (m === "area") area = undefined;
      crop = m === "result" ? result : m === "area" ? whole : whole;
      render();
    };
    /** A point of the event in the grab's pixels. */
    const at = (e: MouseEvent) => {
      const b = view.getBoundingClientRect();
      return { x: crop.x + ((e.clientX - b.left) / b.width) * crop.w, y: crop.y + ((e.clientY - b.top) / b.height) * crop.h };
    };
    let drag: { x: number; y: number } | undefined, dragged = false;
    const box = (a: { x: number; y: number }, b: { x: number; y: number }): Box =>
      ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
    const showSel = (b: Box) => {
      sel.style.left = `${((b.x - crop.x) / crop.w) * 100}%`;
      sel.style.top = `${((b.y - crop.y) / crop.h) * 100}%`;
      sel.style.width = `${(b.w / crop.w) * 100}%`;
      sel.style.height = `${(b.h / crop.h) * 100}%`;
    };
    pic.addEventListener("pointerdown", (e) => {
      if (!picking()) return;
      drag = at(e);
      showSel({ ...drag, w: 0, h: 0 });
      sel.hidden = false;
      pic.setPointerCapture(e.pointerId);
    });
    pic.addEventListener("pointermove", (e) => { if (drag) showSel(box(drag, at(e))); });
    pic.addEventListener("pointerup", (e) => {
      if (!drag) return;
      const b = clip(box(drag, at(e)));
      drag = undefined;
      sel.hidden = true;
      dragged = true;
      if (b.w >= 8 * k && b.h >= 8 * k) { area = b; crop = b; render(); }
    });
    pic.addEventListener("click", (e) => {
      if (dragged) { dragged = false; return; } // the end of drawing the area, not a mark
      if (picking()) return;
      const p = at(e);
      if (!inCrop(p)) return;
      marks.push(p);
      render();
      note.focus();
    });
    const close = () => { document.removeEventListener("keydown", key, true); back.remove(); };
    const key = (e: KeyboardEvent) => {
      if (!back.isConnected) { close(); return; } // its tab is closed
      if (getComputedStyle(back).visibility === "hidden") return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Enter" && document.activeElement === note) { e.preventDefault(); void go(); }
    };
    const go = async () => {
      if (send.disabled) return; // the area is still being drawn, or it is on its way
      send.disabled = true;
      try {
        const shown = marks.filter(inCrop).map((m) => ({ x: m.x - crop.x, y: m.y - crop.y }));
        const path = await this.api.saveImage(await burn(full, crop, shown, frameScale()), "png");
        await this.api.duoPost(this.id, note.value.trim() || t("duo.markDefault"), undefined, [path]);
        close();
      } catch { send.disabled = false; }
    };
    clear.addEventListener("click", () => { marks.length = 0; render(); note.focus(); });
    cancel.addEventListener("click", close);
    send.addEventListener("click", () => void go());
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    document.addEventListener("keydown", key, true);
    this.page.appendChild(back);
    render();
    note.focus();
  }
}

/** "Frame to chat" size: 1 = full, 2..4 = that part of the side. Kept for the whole app (every Duo, every run). */
const FRAME_SCALE_KEY = "focus.duoFrameScale";
function frameScale(): number {
  const s = Number(localStorage.getItem(FRAME_SCALE_KEY) ?? 2);
  return [1, 2, 3, 4].includes(s) ? s : 2;
}

/** The chosen part of the grab, made `scale` times smaller, with its marks burnt in: a red ring with a white edge and
 *  its number at each spot (drawn at the final size, so they stay readable). */
async function burn(img: HTMLImageElement, crop: Box, marks: { x: number; y: number }[], scale = 1): Promise<Uint8Array> {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(crop.w / scale));
  c.height = Math.max(1, Math.round(crop.h / scale));
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
  const R = Math.max(14, Math.round(Math.min(c.width, c.height) * 0.045));
  marks.forEach((m, i) => {
    const x = m.x / scale, y = m.y / scale;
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
