// "Frame to chat": a picture of the window, of which the user sends only what they looked at, an area of it or all of it, with red numbered marks and a
// note - to the square of a workflow that waits for them, as an attachment and a line of its field, or to the chat as their message (remarks.ts).
import { boxOf, LEAST, type Mark } from "./grabCover.js";
import { h, named } from "./helpers.js";
import { t } from "./i18n.js";
import { type About, type Desk, deskOf, remarkLine } from "./remarks.js";

/** A rectangle in the window grab's pixels. */
type Box = Mark;
type GrabMode = "result" | "area" | "window";
export interface MarkApi {
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
  chatPost(id: string, text: string, re?: number, images?: string[]): Promise<unknown>;
}

/** The marking window: a click puts a ring, a rectangle is drawn with the mouse held (marks keep their places when the choice changes). */
export class FrameToChat {
  /** The grab's pixels in one pixel of the window. */
  private readonly k: number;
  private readonly whole: Box;
  private readonly result: Box;
  private mode: GrabMode = "result";
  private crop: Box;
  private area?: Box;
  /** Marks in the grab's pixels, a spot without a size: a mark outside the chosen part is not shown and not sent. */
  private readonly marks: Box[] = [];
  /** Where the mouse was pressed. */
  private drag?: { x: number; y: number };

  private readonly back = h("div", "mark-window");
  private readonly modeBtns = new Map<GrabMode, HTMLButtonElement>();
  private readonly sizeEl = h("span", "mark-size");
  private readonly pic = h("div", "mark-pic");
  private readonly view = document.createElement("canvas");
  private readonly sel = h("div", "mark-sel");
  private readonly note = h("input", "mark-note") as HTMLInputElement;
  private readonly hintEl = h("span", "mark-hint", t("mark.hint"));
  private readonly send = h("button", "dlg-primary") as HTMLButtonElement;
  /** Where it goes: a square that waits; none: the chat. Seen only when there is a choice. */
  private readonly to = document.createElement("select");
  private readonly toBox = h("span", "mark-to");
  private desk?: Desk;

  /** full: the window's picture; fr: the place in it of what was looked at (about), only: what that alone is called; page: the tab's page, the window opens
   *  in it; first: a mark that is made already, in the window's pixels. */
  constructor(private readonly full: HTMLCanvasElement, fr: DOMRect, private readonly page: HTMLElement,
    private readonly host: { id: string; api: MarkApi; desks(): Desk[] }, private readonly about: About, private readonly only: string, first?: Mark) {
    this.desk = deskOf(host.desks(), about.paths);
    const k = this.k = full.width / window.innerWidth;
    this.whole = { x: 0, y: 0, w: full.width, h: full.height };
    this.result = this.clip({ x: fr.left * k, y: fr.top * k, w: fr.width * k, h: fr.height * k });
    this.crop = this.result;
    if (first) this.marks.push({ x: first.x * k, y: first.y * k, w: first.w * k, h: first.h * k });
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
    const card = h("div", "mark-card");
    const modes = h("div", "mark-modes");
    for (const [m, key] of [["result", this.only], ["area", t("mark.grabArea")], ["window", t("mark.grabWindow")]] as [GrabMode, string][]) {
      const b = h("button", "", key) as HTMLButtonElement;
      b.addEventListener("click", () => this.setMode(m));
      this.modeBtns.set(m, b);
      modes.appendChild(b);
    }
    // what the agents get: full or 1/2..1/4 of the side (tokens and context go with the area); one choice for all tabs
    const scaleEl = document.createElement("select");
    scaleEl.className = "mark-scale";
    scaleEl.title = t("mark.frameScale");
    for (const s of [1, 2, 3, 4]) scaleEl.add(new Option(s === 1 ? t("mark.frameScaleFull") : `1/${s}`, String(s)));
    scaleEl.value = String(frameScale());
    scaleEl.addEventListener("change", () => { try { localStorage.setItem(FRAME_SCALE_KEY, scaleEl.value); } catch { /* full */ } this.render(); });
    modes.append(this.sizeEl, scaleEl);
    this.sel.hidden = true;
    this.pic.append(this.view, this.sel);
    this.note.placeholder = t("mark.note");
    const row = h("div", "mark-row");
    const clear = h("button", "", t("mark.clear"));
    const cancel = h("button", "", t("mark.cancel"));
    named(this.to, t("mark.where"));
    this.toBox.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.500l6 6 6-6"/></svg>';
    this.toBox.append(this.to);
    this.to.addEventListener("change", () => { this.desk = this.host.desks().find((d) => d.key === this.to.value); this.hintEl.classList.remove("bad"); this.render(); this.note.focus(); });
    this.places();
    row.append(this.hintEl, clear, cancel, this.toBox, this.send);
    card.append(modes, this.pic, this.note, row);
    this.back.appendChild(card);
    clear.addEventListener("click", () => { this.marks.length = 0; this.render(); this.note.focus(); });
    cancel.addEventListener("click", () => this.close());
    this.send.addEventListener("click", () => void this.go());
    this.back.addEventListener("click", (e) => { if (e.target === this.back) this.close(); });
  }

  /** Whom it may go to, as it is now. */
  private places() {
    const all = this.host.desks();
    this.to.replaceChildren(...all.map((d) => new Option(t("mark.sendTo", { name: d.name }), d.key)), new Option(t("mark.send"), ""));
    this.to.value = this.desk?.key ?? "";
    this.toBox.hidden = !all.length;
  }
  /** The number of the first mark: in a square they go on from picture to picture. */
  private get no() { return this.desk?.next ?? 1; }

  /** On the picture: the area is drawn with the mouse held; after that a click or a rectangle is a mark. */
  private wirePicture() {
    const { pic, sel } = this;
    pic.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.drag = this.at(e);
      pic.setPointerCapture(e.pointerId);
    });
    pic.addEventListener("pointermove", (e) => {
      if (!this.drag) return;
      const b = boxOf(this.drag, this.at(e));
      sel.hidden = this.small(b);
      this.showSel(b);
    });
    pic.addEventListener("pointercancel", () => { this.drag = undefined; sel.hidden = true; });
    pic.addEventListener("pointerup", (e) => {
      if (!this.drag) return;
      const from = this.drag, b = this.clip(boxOf(from, this.at(e))), small = this.small(b);
      this.drag = undefined;
      sel.hidden = true;
      if (!this.picking()) this.marks.push(small ? { ...from, w: 0, h: 0 } : b);
      else if (!small) this.area = this.crop = b;
      this.render();
      this.note.focus();
    });
  }

  /** Too small for a rectangle on the screen: a click. */
  private small(b: Box) { const px = this.crop.w / this.view.getBoundingClientRect().width; return b.w < LEAST * px && b.h < LEAST * px; }

  /** Drawing the area, not marking yet. */
  private picking() { return this.mode === "area" && !this.area; }

  /** The marks of the chosen part, in its own pixels. */
  private shownMarks(): Box[] {
    const c = this.crop, right = c.x + c.w, bottom = c.y + c.h;
    return this.marks.filter((m) => m.x < right && m.y < bottom && m.x + m.w >= c.x && m.y + m.h >= c.y).map((m) => {
      const x = Math.max(m.x, c.x), y = Math.max(m.y, c.y);
      return { x: x - c.x, y: y - c.y, w: Math.min(m.x + m.w, right) - x, h: Math.min(m.y + m.h, bottom) - y };
    });
  }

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
    for (const d of Array.from(pic.querySelectorAll(".mark-dot, .mark-rect"))) d.remove();
    this.shownMarks().forEach((m, i) => {
      const box = m.w > 0 || m.h > 0, el = h("span", box ? "mark-rect" : "mark-dot"), pc = (v: number, of: number) => `${(v / of) * 100}%`;
      el.dataset.n = String(this.no + i);
      el.style.left = pc(m.x, crop.w);
      el.style.top = pc(m.y, crop.h);
      if (box) { el.style.width = pc(m.w, crop.w); el.style.height = pc(m.h, crop.h); }
      pic.appendChild(el);
    });
    for (const [m, b] of this.modeBtns) b.classList.toggle("on", m === mode);
    const s = frameScale();
    this.sizeEl.textContent = `${Math.round(crop.w / s)}×${Math.round(crop.h / s)}${mode === "window" ? " · " + t("mark.grabWindowNote") : ""}`;
    this.send.textContent = this.desk ? t("mark.sendTo", { name: this.desk.name }) : t("mark.send");
    if (!this.hintEl.classList.contains("bad")) this.hintEl.textContent = this.picking() ? t("mark.grabAreaHint") : t("mark.hint");
    pic.classList.toggle("picking", this.picking());
    this.sel.classList.toggle("marking", !this.picking());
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
    const { send, crop, note, desk, about, host } = this, nos = this.shownMarks().map((_m, i) => this.no + i);
    if (send.disabled) return; // the area is still being drawn, or it is on its way
    send.disabled = true;
    try {
      const path = await host.api.saveImage(await burn(this.full, crop, this.shownMarks(), frameScale(), this.no), "jpg");
      if (!desk) await host.api.chatPost(host.id, about.what ? remarkLine(about.what, nos, note.value) : note.value.trim() || t("mark.default"), undefined, [path]);
      else if (!host.desks().find((d) => d.key === desk.key)?.put({ path, line: remarkLine(about.what, nos, note.value), marks: nos.length, of: about.paths })) { // answered meanwhile: nothing is lost, the chat takes it
        this.desk = undefined;
        this.places();
        this.hintEl.classList.add("bad");
        this.hintEl.textContent = t("mark.gone", { name: desk.name });
        this.render();
        return;
      }
      this.close();
      this.page.dispatchEvent(new CustomEvent("remark"));
    } catch { send.disabled = false; }
  }
}

/** "Frame to chat" size: 1 = full, 2..4 = that part of the side. Kept for the whole app (every tab, every run),
 *  under the key it has in the windows of users. */
const FRAME_SCALE_KEY = "focus.duoFrameScale";
function frameScale(): number {
  const s = Number(localStorage.getItem(FRAME_SCALE_KEY) ?? 2);
  return [1, 2, 3, 4].includes(s) ? s : 2;
}

/** The long side of an image as the chat keeps it (chatImages.ts): a larger one would only be made smaller there. */
const IMAGE_SIDE = 1600;
/** no: the number of the first mark. The chosen part of the grab, made `scale` times smaller, with its marks burnt in: a red ring or rectangle with a white
 *  edge and its number (drawn at the final size, so they stay readable). */
async function burn(img: HTMLCanvasElement, crop: Box, marks: Box[], scale: number, no: number): Promise<Uint8Array> {
  scale = Math.max(scale, Math.max(crop.w, crop.h) / IMAGE_SIDE);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(crop.w / scale));
  c.height = Math.max(1, Math.round(crop.h / scale));
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
  const R = Math.max(14, Math.round(Math.min(c.width, c.height) * 0.045));
  marks.forEach((m, i) => {
    const x = m.x / scale, y = m.y / scale, w = m.w / scale, hh = m.h / scale, box = w > 0 || hh > 0;
    // a rectangle's line is thin and stands around what it marks, not over it
    const lw = g.lineWidth = box ? Math.max(3, Math.round(R / 9)) : Math.max(3, R / 4), at = box ? lw / 2 : 0;
    const line = (color: string, out: number) => {
      g.strokeStyle = color;
      g.beginPath();
      if (box) g.rect(x - out, y - out, w + 2 * out, hh + 2 * out); else g.arc(x, y, R + out, 0, Math.PI * 2);
      g.stroke();
    };
    line("#fff", at + lw / 2);
    line("#ff2d2d", at);
    const fs = Math.max(12, Math.round(R * 0.9)), edge = fs * 0.7 + 1;
    g.font = `bold ${fs}px sans-serif`;
    g.textBaseline = "middle";
    g.textAlign = "center";
    // the number at the right top corner, inside the picture
    const lx = Math.min(c.width - edge, box ? x + w : x + R * 0.9), ly = Math.max(edge, box ? y : y - R * 0.9);
    g.fillStyle = "#ff2d2d";
    g.beginPath(); g.arc(lx, ly, fs * 0.7, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#fff";
    g.fillText(String(no + i), lx, ly + 1);
  });
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
  if (!blob) throw new Error("no image");
  return new Uint8Array(await blob.arrayBuffer());
}
