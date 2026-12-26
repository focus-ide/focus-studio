// The result frame: the task's page (a playable, a 3D scene, a site) as the user sees it, at a phone's or a desktop's
// size. Focus (main) serves the tab's folder over http on this computer and reloads the page
// when a file it loaded changes; with "Auto" off a badge offers the new version instead. Each AI looks and taps at
// its own hidden copy (result_* tools), so this one is the user's.
// "Frame to chat": the result, an area or the whole window goes to the chat as the user's message (frameToChat.ts).
// "Versions": the folder's versions (versionsMenu.ts); an old one is shown here read-only under a banner.
import { t } from "./i18n.js";
import { confirmYesNo, showError } from "./confirmDialogs.js";
import { FrameToChat } from "./frameToChat.js";
import { openVersionsMenu, versionTime, type VersionRow, type VersionsApi } from "./versionsMenu.js";
import { GrabCover, type Mark } from "./grabCover.js";
import { h, named } from "./helpers.js";
import type { GrabKey } from "../tabTypes.js";

export type Device = "phone" | "phone-land" | "desktop";
/** windows: what stands over each of several windows side by side (resultWindows.ts), instead of one page. */
export interface ResultInfo { url?: string; file?: string; device: Device; windows?: string[] }
export interface ResultApi extends VersionsApi {
  resultState(id: string): Promise<ResultInfo>;
  resultDevice(id: string, device: string): void;
  resultRestart(id: string): Promise<unknown>;
  grabKeyGet(): Promise<GrabKey>;
  resultGrab(rect: { x: number; y: number; width: number; height: number }): Promise<{ width: number; height: number; bgra: Uint8Array } | undefined>;
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
  chatPost(id: string, text: string, re?: number, images?: string[]): Promise<unknown>;
}

const DEVICES: Record<Device, { w: number; h: number; icon: string; key: string }> = {
  phone: { w: 390, h: 844, icon: "▯", key: "result.devPhone" },
  "phone-land": { w: 844, h: 390, icon: "▭", key: "result.devLand" },
  desktop: { w: 1280, h: 800, icon: "🖥", key: "result.devDesktop" },
};

const btn = (text: string, tip: string, cls = "") => {
  const b = h("button", "result-btn" + (cls ? " " + cls : ""), text) as HTMLButtonElement;
  b.title = tip;
  return b;
};

export class ResultFrame {
  readonly root = h("section", "result-pane");
  private readonly stage = h("div", "result-stage");
  private readonly frameBox = h("div", "result-device");
  private readonly hint = h("div", "result-empty", "");
  private readonly fileEl = h("span", "result-file", "");
  private readonly devBtns = new Map<Device, HTMLButtonElement>();
  private readonly autoBtn: HTMLButtonElement;
  /** "New version - reload": files the page loaded changed while "Auto" is off. */
  private readonly newBtn: HTMLButtonElement;
  private readonly changed = new Set<string>();
  /** The pane's bar: its title (the handle to move the pane) and its buttons. */
  readonly head = h("div", "result-bar");
  private frame?: HTMLIFrameElement;
  /** The person sees the pane; the page is to be loaded once they do. */
  private shown = false;
  private stale = false;
  private info: ResultInfo = { device: "phone" };
  private auto = true;
  /** "Versions ▾" and its menu; an old version shown in the pane (read-only) under the banner. */
  private readonly verBtn: HTMLButtonElement;
  private readonly banner = h("div", "result-version");
  private readonly bannerText = h("span", "result-version-text");
  private verClose?: () => void;
  private viewing?: { hash: string; short: string; at: number; page: string; url?: string };
  private git = true;
  private cover?: GrabCover;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: ResultApi) {
    const bar = this.head;
    const devs = h("div", "result-devices");
    for (const d of Object.keys(DEVICES) as Device[]) {
      const b = named(btn(DEVICES[d].icon, ""), t(DEVICES[d].key));
      b.addEventListener("click", () => this.setDevice(d));
      this.devBtns.set(d, b);
      devs.appendChild(b);
    }
    const reload = named(btn("⟳", ""), t("result.reloadTip"));
    reload.addEventListener("click", () => this.reload(true));
    const restart = named(btn("⏮", ""), t("result.restartTip"));
    restart.addEventListener("click", () => void this.restart());
    this.autoBtn = btn(t("result.auto"), t("result.autoTip"), "on");
    this.autoBtn.addEventListener("click", () => { this.auto = !this.auto; this.autoBtn.classList.toggle("on", this.auto); });
    this.newBtn = btn(t("result.newVersion"), "", "result-new");
    this.newBtn.hidden = true;
    this.newBtn.addEventListener("click", () => this.load());
    const grab = btn(`📷 ${t("result.frameToChat")}`, t("result.frameToChatTip"), "result-grab");
    grab.addEventListener("click", () => void this.mark());
    // the key that does the same, as it is set now
    grab.addEventListener("pointerenter", () => void api.grabKeyGet().then((k) => {
      grab.title = t("result.frameToChatTip") + (k === "off" ? "" : `\n${t("result.frameToChatKey", { key: k === "ctrl" ? "Ctrl" : "Alt" })}`);
    }));
    this.verBtn = btn(`${t("versions.title")} ▾`, t("versions.tip"), "result-versions-btn");
    this.verBtn.addEventListener("click", () => void this.versions());
    this.verBtn.hidden = true; // shown when versions are on in the settings
    void api.versionsHasGit().then((ok) => {
      if (ok === null) return;
      this.verBtn.hidden = false;
      this.git = ok;
      if (ok) return;
      this.verBtn.classList.add("off");
      this.verBtn.title = this.head.title = t("versions.noGit"); // said once, in the pane's header
    }).catch(() => undefined);
    bar.append(h("span", "frame-title", t("result.title")), devs, reload, restart, this.autoBtn, this.newBtn, this.fileEl, this.verBtn, grab);
    const backBtn = btn(t("versions.back"), t("versions.backTip"), "result-version-back");
    backBtn.addEventListener("click", () => void this.back());
    this.banner.append(this.bannerText, backBtn);
    this.banner.hidden = true;
    this.hint.textContent = t("result.empty");
    this.stage.append(this.frameBox, this.hint);
    this.root.append(bar, this.banner, this.stage);
    new ResizeObserver(() => this.fit()).observe(this.stage);
    this.draw();
    void api.resultState(id).then((i) => this.show(i)).catch(() => undefined);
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
    this.newBtn.title = t("result.newVersionTip", { files: list.length > 6 ? `${list.slice(0, 6).join(", ")}…` : list.join(", ") || "—" });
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
    const rows = this.git ? await this.api.versionsList(this.id).catch(() => [] as VersionRow[]) : [];
    if (this.verClose) return;
    this.verClose = openVersionsMenu(this.verBtn, rows, {
      git: this.git, viewing: this.viewing?.hash,
      show: (r) => void this.view(r), restore: (r) => void this.restore(r),
      closed: () => { this.verClose = undefined; },
    });
  }

  /** An old version in the pane, read-only: its files from .duo/versions/<hash>, served apart from the current ones. */
  private async view(r: VersionRow) {
    const v = await this.api.versionView(this.id, r.hash).catch((e) => ({ error: String(e) }));
    if ("error" in v) { void showError(t("versions.viewFailed"), v.error); return; }
    this.viewing = { hash: r.hash, ...v };
    this.bannerText.textContent = t("versions.banner", { when: versionTime(v.at) }) +
      (v.url ? "" : ` · ${t("versions.noPage", { page: v.page || "index.html" })}`);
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
    await this.api.versionBack(this.id).catch(() => undefined);
  }

  /** "Return this version": asked first; the folder's files become the version's as a new version (what is there now
   *  is saved before), the AIs are told in the chat. */
  private async restore(r: VersionRow) {
    const ok = await confirmYesNo(t("versions.restoreAsk", { when: versionTime(r.at) }), t("versions.restoreText"));
    if (!ok) return;
    if (this.viewing) await this.back();
    const res = await this.api.versionRestore(this.id, r.hash).catch((e) => ({ error: String(e) }));
    if ("error" in res) void showError(t("versions.restoreFailed"), res.error);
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
    await this.api.resultRestart(this.id).catch(() => undefined); // the page's saved data (progress, settings) goes
    this.load();
  }

  /** The user's choice: this pane and, from their next look, the agents' copies that have no size of their own. */
  private setDevice(d: Device) {
    if (this.info.device === d) return;
    this.info.device = d;
    this.api.resultDevice(this.id, d);
    this.draw();
  }

  private draw() {
    for (const [d, b] of this.devBtns) b.classList.toggle("on", d === this.info.device);
    const all = this.info.windows, where = all ? all.join("\n") : this.info.file ?? this.info.url ?? "";
    for (const b of this.devBtns.values()) b.style.display = all ? "none" : ""; // the windows fill the pane
    this.fileEl.textContent = all ? all.join(" · ") : where ? where.split(/[\\/]/).slice(-2).join("/") : "";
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

  /** "Frame to chat": the whole window is grabbed once; what of it goes, the marks and the note are chosen over it. */
  private async mark() {
    const full = this.frame && this.info.url ? await this.grab() : undefined;
    if (full) this.toChat(full);
  }
  /** The window opens over the tab; first: a mark that is there already. */
  private toChat(full: HTMLCanvasElement, first?: Mark) {
    if (this.frame) new FrameToChat(full, this.frame.getBoundingClientRect(), this.page, this.id, this.api, first).open();
  }

  /** The key of "Frame to chat" goes down or is let go: held, a click on the page or a rectangle drawn over it is the first mark. */
  hold(on: boolean) {
    this.cover?.release();
    this.cover = undefined;
    if (on && this.shown && this.frame && this.info.url && !this.page.querySelector(".mark-window") && !document.querySelector(".dlg-back"))
      this.cover = new GrabCover(this.frameBox, () => this.grab(), (full, first) => this.toChat(full, first));
  }

  private async grab(): Promise<HTMLCanvasElement | undefined> {
    const got = await this.api.resultGrab({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }).catch(() => undefined);
    if (!got) return undefined;
    const full = document.createElement("canvas"), px = new Uint32Array(got.bgra.slice().buffer);
    full.width = got.width;
    full.height = got.height;
    for (let i = 0; i < px.length; i++) { const v = px[i]; px[i] = 0xff000000 | (v & 0xff00) | ((v >>> 16) & 0xff) | ((v & 0xff) << 16); } // to RGBA, opaque
    full.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), got.width, got.height), 0, 0);
    return full;
  }
}
