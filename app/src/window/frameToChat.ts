// "Frame to chat" of the result frame: a picture of the window, of which the user sends only the result, an area of it or
// all of it, with red numbered marks and a note - posted to the chat as the user's message.
import type { ResultApi } from "./duoResult.js";
import { h } from "./helpers.js";
import { t } from "./i18n.js";

/** A rectangle in the window grab's pixels. */
interface Box { x: number; y: number; w: number; h: number }
type GrabMode = "result" | "area" | "window";

/** The marking window: marks stand where the user clicks (they keep their places when the choice changes). */
export class FrameToChat {
  /** The grab's pixels in one pixel of the window. */
  private readonly k: number;
  private readonly whole: Box;
  private readonly result: Box;
  private mode: GrabMode = "result";
  private crop: Box;
  private area?: Box;
  /** Marks in the grab's pixels: a mark outside the chosen part is not shown and not sent. */
  private readonly marks: { x: number; y: number }[] = [];
  /** Where the drawing of an area began. */
  private drag?: { x: number; y: number };
  private dragged = false;

  private readonly back = h("div", "duo-mark");
  private readonly modeBtns = new Map<GrabMode, HTMLButtonElement>();
  private readonly sizeEl = h("span", "duo-mark-size");
  private readonly pic = h("div", "duo-mark-pic");
  private readonly view = document.createElement("canvas");
  private readonly sel = h("div", "duo-mark-sel");
  private readonly note = h("input", "duo-mark-note") as HTMLInputElement;
  private readonly hintEl = h("span", "duo-mark-hint", t("duo.markHint"));
  private readonly send = h("button", "dlg-primary", t("duo.markSend")) as HTMLButtonElement;

  /** full: the window's picture; fr: the result's place in the window; page: the tab's page, the window opens in it. */
  constructor(private readonly full: HTMLImageElement, fr: DOMRect, private readonly page: HTMLElement,
    private readonly id: string, private readonly api: Pick<ResultApi, "saveImage" | "duoPost">) {
    const k = this.k = full.naturalWidth / window.innerWidth;
    this.whole = { x: 0, y: 0, w: full.naturalWidth, h: full.naturalHeight };
    this.result = this.clip({ x: fr.left * k, y: fr.top * k, w: fr.width * k, h: fr.height * k });
    this.crop = this.result;
    this.build();
    this.wirePicture();
  }

  open() {
    document.addEventListener("keydown", this.key, true);
    this.page.appendChild(this.back);
    this.render();
    this.note.focus();
  }

  private build() {
    const card = h("div", "duo-mark-card");
    const modes = h("div", "duo-mark-modes");
    for (const [m, key] of [["result", "duo.grabResult"], ["area", "duo.grabArea"], ["window", "duo.grabWindow"]] as [GrabMode, string][]) {
      const b = h("button", "", t(key)) as HTMLButtonElement;
      b.addEventListener("click", () => this.setMode(m));
      this.modeBtns.set(m, b);
      modes.appendChild(b);
    }
    // what the agents get: full or 1/2..1/4 of the side (tokens and context go with the area); one choice for all Duos
    const scaleEl = document.createElement("select");
    scaleEl.className = "duo-mark-scale";
    scaleEl.title = t("duo.frameScale");
    for (const s of [1, 2, 3, 4]) scaleEl.add(new Option(s === 1 ? t("duo.frameScaleFull") : `1/${s}`, String(s)));
    scaleEl.value = String(frameScale());
    scaleEl.addEventListener("change", () => { try { localStorage.setItem(FRAME_SCALE_KEY, scaleEl.value); } catch { /* full */ } this.render(); });
    modes.append(this.sizeEl, scaleEl);
    this.sel.hidden = true;
    this.pic.append(this.view, this.sel);
    this.note.placeholder = t("duo.markNote");
    const row = h("div", "duo-mark-row");
    const clear = h("button", "", t("duo.markClear"));
    const cancel = h("button", "", t("duo.markCancel"));
    row.append(this.hintEl, clear, cancel, this.send);
    card.append(modes, this.pic, this.note, row);
    this.back.appendChild(card);
    clear.addEventListener("click", () => { this.marks.length = 0; this.render(); this.note.focus(); });
    cancel.addEventListener("click", () => this.close());
    this.send.addEventListener("click", () => void this.go());
    this.back.addEventListener("click", (e) => { if (e.target === this.back) this.close(); });
  }

  /** On the picture: the area is drawn with the mouse held, then a click puts a mark. */
  private wirePicture() {
    const { pic, sel } = this;
    pic.addEventListener("pointerdown", (e) => {
      if (!this.picking()) return;
      this.drag = this.at(e);
      this.showSel({ ...this.drag, w: 0, h: 0 });
      sel.hidden = false;
      pic.setPointerCapture(e.pointerId);
    });
    pic.addEventListener("pointermove", (e) => { if (this.drag) this.showSel(boxOf(this.drag, this.at(e))); });
    pic.addEventListener("pointerup", (e) => {
      if (!this.drag) return;
      const b = this.clip(boxOf(this.drag, this.at(e)));
      this.drag = undefined;
      sel.hidden = true;
      this.dragged = true;
      if (b.w >= 8 * this.k && b.h >= 8 * this.k) { this.area = b; this.crop = b; this.render(); }
    });
    pic.addEventListener("click", (e) => {
      if (this.dragged) { this.dragged = false; return; } // the end of drawing the area, not a mark
      if (this.picking()) return;
      const p = this.at(e);
      if (!this.inCrop(p)) return;
      this.marks.push(p);
      this.render();
      this.note.focus();
    });
  }

  /** Drawing the area, not marking yet. */
  private picking() { return this.mode === "area" && !this.area; }

  private inCrop = (m: { x: number; y: number }) => {
    const crop = this.crop;
    return m.x >= crop.x && m.y >= crop.y && m.x < crop.x + crop.w && m.y < crop.y + crop.h;
  };

  private clip(b: Box): Box {
    const FW = this.whole.w, FH = this.whole.h;
    const x = Math.max(0, Math.min(FW - 1, b.x)), y = Math.max(0, Math.min(FH - 1, b.y));
    return { x, y, w: Math.max(1, Math.min(FW - x, b.w - (x - b.x))), h: Math.max(1, Math.min(FH - y, b.h - (y - b.y))) };
  }

  /** A point of the event in the grab's pixels. */
  private at(e: MouseEvent) {
    const b = this.view.getBoundingClientRect(), crop = this.crop;
    return { x: crop.x + ((e.clientX - b.left) / b.width) * crop.w, y: crop.y + ((e.clientY - b.top) / b.height) * crop.h };
  }

  private setMode(m: GrabMode) {
    this.mode = m;
    if (m === "area") this.area = undefined;
    this.crop = m === "result" ? this.result : this.whole;
    this.render();
  }

  private showSel(b: Box) {
    const { sel, crop } = this;
    sel.style.left = `${((b.x - crop.x) / crop.w) * 100}%`;
    sel.style.top = `${((b.y - crop.y) / crop.h) * 100}%`;
    sel.style.width = `${(b.w / crop.w) * 100}%`;
    sel.style.height = `${(b.h / crop.h) * 100}%`;
  }

  private render() {
    const { view, crop, pic, mode } = this;
    view.width = Math.round(crop.w);
    view.height = Math.round(crop.h);
    view.getContext("2d")!.drawImage(this.full, crop.x, crop.y, crop.w, crop.h, 0, 0, view.width, view.height);
    for (const d of Array.from(pic.querySelectorAll(".duo-mark-dot"))) d.remove();
    this.marks.filter(this.inCrop).forEach((m, i) => {
      const el = h("span", "duo-mark-dot");
      el.dataset.n = String(i + 1);
      el.style.left = `${((m.x - crop.x) / crop.w) * 100}%`;
      el.style.top = `${((m.y - crop.y) / crop.h) * 100}%`;
      pic.appendChild(el);
    });
    for (const [m, b] of this.modeBtns) b.classList.toggle("on", m === mode);
    const s = frameScale();
    this.sizeEl.textContent = `${Math.round(crop.w / s)}×${Math.round(crop.h / s)}${mode === "window" ? " · " + t("duo.grabWindowNote") : ""}`;
    this.hintEl.textContent = this.picking() ? t("duo.grabAreaHint") : t("duo.markHint");
    pic.classList.toggle("picking", this.picking());
    this.send.disabled = this.picking();
  }

  private close() { document.removeEventListener("keydown", this.key, true); this.back.remove(); }

  private readonly key = (e: KeyboardEvent) => {
    if (!this.back.isConnected) { this.close(); return; } // its tab is closed
    if (getComputedStyle(this.back).visibility === "hidden") return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.close(); }
    else if (e.key === "Enter" && document.activeElement === this.note) { e.preventDefault(); void this.go(); }
  };

  private async go() {
    const { send, crop, note } = this;
    if (send.disabled) return; // the area is still being drawn, or it is on its way
    send.disabled = true;
    try {
      const shown = this.marks.filter(this.inCrop).map((m) => ({ x: m.x - crop.x, y: m.y - crop.y }));
      const path = await this.api.saveImage(await burn(this.full, crop, shown, frameScale()), "png");
      await this.api.duoPost(this.id, note.value.trim() || t("duo.markDefault"), undefined, [path]);
      this.close();
    } catch { send.disabled = false; }
  }
}

const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): Box =>
  ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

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
