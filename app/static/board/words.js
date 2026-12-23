// The words of a picture that Focus drew from a text (board_page, board_explain) can be selected on it as on a page: over a
// word the cursor is a text one; a drag selects, a double click takes a word, a triple one a paragraph, Shift+click goes on
// to there; Ctrl+C and the right-click menu copy. Anywhere else on the picture, and with any other tool, the board works as
// always; a plain click on a word selects the picture.
//
// Where the words are comes with the picture (customData.words, written by window/explain/words.ts: {w, h, fonts, pieces},
// a piece of a line is [x, y, width, height, font, what stands before it, its text] in the page's own pixels). Nothing is
// laid over the board until something is selected; then it is the selection's boxes alone.

const NEAR = 8; // screen px: how close to a line drawn over the picture still means that line
const FRAMES = new Set(["frame", "magicframe"]);

export class Words {
  /** The selection: the picture's id and words, the ends as [piece, letter], what it grows by (1 letters, 2 words, 3 paragraphs). */
  sel = null;
  dragging = false;
  space = false;
  down = { t: 0, x: 0, y: 0, count: 0, ours: false };
  parsed = new Map(); // the last pictures' words, read
  ink = document.createElement("canvas").getContext("2d");
  layer = document.createElement("div");

  /** api: Excalidraw's; live: the board's items, the lowest first; toBoard: a pointer event's place in board px. */
  constructor(api, live, toBoard) {
    Object.assign(this, { api, live, toBoard });
    this.layer.className = "words";
    document.querySelector(".excalidraw").append(this.layer);
    const on = (name, fn) => window.addEventListener(name, fn, true); // before Excalidraw hears of it
    on("pointermove", (e) => this.move(e));
    on("pointerdown", (e) => this.press(e));
    for (const name of ["pointerup", "pointercancel"]) on(name, (e) => this.release(e));
    on("dblclick", (e) => { if (this.down.ours) e.stopImmediatePropagation(); });
    on("copy", (e) => {
      const text = this.text();
      if (!text || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "")) return;
      e.clipboardData.setData("text/plain", text);
      e.preventDefault();
      e.stopImmediatePropagation();
    });
    on("keydown", (e) => { if (e.code === "Space") this.space = true; else if (e.key === "Escape") this.clear(); });
    on("keyup", (e) => { if (e.code === "Space") this.space = false; });
    window.addEventListener("blur", () => { this.space = false; });
  }

  // ---------- what is under the pointer ----------

  wordsOf(e) {
    const s = e.type === "image" && !e.crop && !e.scale?.some((v) => v < 0) && e.customData?.words;
    if (!s) return null;
    let p = this.parsed.get(s);
    if (p) return p;
    try { p = JSON.parse(s); } catch { return null; }
    if (this.parsed.size > 3) this.parsed.delete(this.parsed.keys().next().value);
    this.parsed.set(s, p);
    return p;
  }

  /** The picture whose word is under the pointer: {e, page, x, y, n} (a place on the page, the piece there), or null. */
  under(ev) {
    const st = this.api.getAppState();
    if (this.space || ev.pointerType === "touch" || !(ev.target instanceof HTMLCanvasElement) || st.activeTool.type !== "selection" ||
      st.viewModeEnabled || st.editingTextElement || st.croppingElementId || st.contextMenu || st.openPopup || st.openMenu || st.openDialog) return null;
    const q = this.toBoard(ev), near = NEAR / st.zoom.value, els = this.live();
    for (let i = els.length - 1; i >= 0; i--) {
      const e = els[i];
      if (FRAMES.has(e.type) || !covers(e, q, near)) continue;
      const page = this.wordsOf(e);
      if (!page) return null;
      const [x, y] = onPage(e, page, q);
      const n = page.pieces.findIndex((p) => x >= p[0] - 2 && x <= p[0] + p[2] + 2 && y >= p[1] && y <= p[1] + p[3]);
      return n < 0 ? null : { e, page, x, y, n };
    }
    return null;
  }

  // ---------- the pointer ----------

  move(ev) {
    if (!this.dragging) { document.documentElement.classList.toggle("on-words", !ev.buttons && !!this.under(ev)); return; }
    ev.stopImmediatePropagation();
    const e = this.item();
    if (!e) { this.clear(); return; }
    const { page } = this.sel, [x, y] = onPage(e, page, this.toBoard(ev));
    this.sel.b = this.place(page, nearest(page, x, y), x);
    this.draw();
  }

  press(ev) {
    if (ev.button !== 0 || !(ev.target instanceof HTMLCanvasElement)) return; // the menu and the panels leave the selection
    const at = ev.ctrlKey || ev.metaKey || ev.altKey ? null : this.under(ev);
    const more = ev.shiftKey && this.sel;
    if (!at || (ev.shiftKey && this.sel?.id !== at.e.id)) { this.down.ours = false; this.clear(); return; }
    ev.stopImmediatePropagation();
    const d = this.down, again = d.ours && ev.timeStamp - d.t < 450 && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 5;
    this.down = { t: ev.timeStamp, x: ev.clientX, y: ev.clientY, count: again ? Math.min(3, d.count + 1) : 1, ours: true };
    const here = this.place(at.page, at.n, at.x);
    if (more) this.sel.b = here;
    else this.sel = { id: at.e.id, page: at.page, words: at.e.customData.words, a: here, b: here, by: this.down.count };
    this.dragging = true;
    try { ev.target.setPointerCapture(ev.pointerId); } catch { /* the pointer is gone already */ }
    this.draw();
  }

  release(ev) {
    if (!this.dragging) return;
    ev.stopImmediatePropagation();
    this.dragging = false;
    if (this.text()) return;
    const { id } = this.sel ?? {};
    this.clear();
    if (id) this.pick(id);
  }

  /** A plain click on a word: the picture is selected (with its group), as by a click anywhere on it. */
  pick(id) {
    const els = this.live(), e = els.find((x) => x.id === id);
    if (!e || e.locked) return;
    const group = e.groupIds?.at(-1), ids = group ? els.filter((x) => x.groupIds?.includes(group)).map((x) => x.id) : [id];
    this.api.updateScene({ appState: { selectedElementIds: Object.fromEntries(ids.map((x) => [x, true])), selectedGroupIds: group ? { [group]: true } : {} } });
  }

  // ---------- the selection ----------

  /** The place [piece, letter] nearest to x in piece n. */
  place(page, n, x) {
    const [left, , width, , , , text] = page.pieces[n], at = this.offsets(page, n);
    const want = Math.min(width, Math.max(0, x - left));
    let i = 0;
    while (i < text.length && (at[i] + at[i + 1]) / 2 < want) i++;
    if (/[\udc00-\udfff]/.test(text[i] ?? "")) i++; // not into the middle of an emoji
    return [n, i];
  }
  /** Where each letter of piece n begins, from its left edge; the last one is its width. */
  offsets(page, n) {
    const [, , width, , font, , text] = page.pieces[n];
    this.ink.font = page.fonts[font];
    const k = width / (this.ink.measureText(text).width || 1);
    return Array.from({ length: text.length + 1 }, (_, i) => this.ink.measureText(text.slice(0, i)).width * k);
  }

  /** The ends in the text's order, grown to whole words or paragraphs. */
  ends() {
    const { page, a, b, by } = this.sel, before = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]);
    let [s, e] = before ? [[...a], [...b]] : [[...b], [...a]];
    const { pieces } = page;
    if (by === 2) {
      const from = pieces[s[0]][6], to = pieces[e[0]][6], letter = /[\p{L}\p{N}_]/u;
      while (s[1] > 0 && letter.test(from[s[1] - 1])) s[1]--;
      while (e[1] < to.length && letter.test(to[e[1]])) e[1]++;
      if (s[0] === e[0] && s[1] === e[1] && e[1] < to.length) e[1]++; // on a sign: the sign
    } else if (by === 3) {
      while (s[0] > 0 && /^ ?$/.test(pieces[s[0]][5])) s[0]--;
      while (e[0] < pieces.length - 1 && /^ ?$/.test(pieces[e[0] + 1][5])) e[0]++;
      s[1] = 0;
      e[1] = pieces[e[0]][6].length;
    }
    return [s, e];
  }

  /** The selected words; "" when there are none. */
  text() {
    if (!this.sel) return "";
    const [s, e] = this.ends();
    let out = "";
    for (let n = s[0]; n <= e[0]; n++) {
      const [, , , , , sep, text] = this.sel.page.pieces[n];
      out += (n > s[0] ? sep : "") + text.slice(n === s[0] ? s[1] : 0, n === e[0] ? e[1] : undefined);
    }
    return out;
  }

  clear() {
    this.dragging = false;
    if (!this.sel) return;
    this.sel = null;
    this.layer.replaceChildren();
  }

  /** The selection's picture, or undefined when it is gone or drawn anew. */
  item() { return this.sel && this.live().find((e) => e.id === this.sel.id && e.customData?.words === this.sel.words); }

  draw() {
    const { page } = this.sel, [s, e] = this.ends(), boxes = [];
    for (let n = s[0]; n <= e[0]; n++) {
      const [x, y, w, h] = page.pieces[n], next = n < e[0] && page.pieces[n + 1];
      const at = n === s[0] || n === e[0] ? this.offsets(page, n) : null;
      const x1 = n === s[0] ? x + at[s[1]] : x;
      const x2 = n === e[0] ? x + at[e[1]] : next && /^ ?$/.test(next[5]) && Math.abs(next[1] - y) < 4 && next[0] > x ? next[0] : x + w;
      if (x2 <= x1) continue;
      const box = document.createElement("i");
      box.style.cssText = `left:${x1}px;top:${y}px;width:${x2 - x1}px;height:${h}px`;
      boxes.push(box);
    }
    this.layer.replaceChildren(...boxes);
    const { selectedElementIds: picked } = this.api.getAppState(); // Delete must not take the picture while words are selected
    if (boxes.length && Object.keys(picked).some((id) => picked[id])) this.api.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {} } });
    this.follow();
  }

  /** The board moved, zoomed or changed: the selection stays on its words. */
  follow() {
    if (!this.sel) return;
    const e = this.item();
    if (!e) { this.clear(); return; }
    const { scrollX, scrollY, zoom: { value: z } } = this.api.getAppState(), { w, h } = this.sel.page, W = e.width * z, H = e.height * z;
    this.layer.style.transform = `translate(${(e.x + scrollX) * z}px, ${(e.y + scrollY) * z}px) translate(${W / 2}px, ${H / 2}px) ` +
      `rotate(${e.angle || 0}rad) translate(${-W / 2}px, ${-H / 2}px) scale(${W / w}, ${H / h})`;
  }
}

/** Board point q as the item sees it when it is not turned. */
function unturned(e, [x, y]) {
  if (!e.angle) return [x, y];
  const cx = e.x + e.width / 2, cy = e.y + e.height / 2, c = Math.cos(-e.angle), s = Math.sin(-e.angle);
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
}
/** Board point q in the pixels of the picture's page. */
function onPage(e, page, q) {
  const [x, y] = unturned(e, q);
  return [(x - e.x) / e.width * page.w, (y - e.y) / e.height * page.h];
}
/** The piece nearest to a place on the page; a line above or below is further than the same way along the line. */
function nearest(page, x, y) {
  let best = 0, least = Infinity;
  page.pieces.forEach(([px, py, w, h], n) => {
    const d = Math.max(px - x, 0, x - px - w) + 3 * Math.max(py - y, 0, y - py - h);
    if (d < least) { least = d; best = n; }
  });
  return best;
}

/** The item is what a click at q takes: a line only near itself, a shape without a fill only by its edge. */
function covers(e, q, near) {
  const [x, y] = unturned(e, q);
  if (e.type === "arrow" || e.type === "line" || e.type === "freedraw") {
    const px = x - e.x, py = y - e.y, pts = e.points;
    let [ax, ay] = pts[0];
    for (const [bx, by] of pts) {
      const dx = bx - ax, dy = by - ay, t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(px - ax - dx * t, py - ay - dy * t) <= near + e.strokeWidth / 2) return true;
      [ax, ay] = [bx, by];
    }
    return false;
  }
  const inside = (by) => x >= e.x - by && x <= e.x + e.width + by && y >= e.y - by && y <= e.y + e.height + by;
  if (e.type === "image" || e.type === "text" || (e.backgroundColor && e.backgroundColor !== "transparent")) return inside(0);
  if (e.type !== "ellipse") return inside(near) && !inside(-near);
  const rx = e.width / 2 || 1, ry = e.height / 2 || 1;
  return Math.abs(Math.hypot((x - e.x - rx) / rx, (y - e.y - ry) / ry) - 1) * Math.min(rx, ry) <= near;
}
