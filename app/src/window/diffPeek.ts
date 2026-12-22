// Hover popup of file lists: rest the mouse on a file row for about a second and a small bubble shows that file's diff
// (the one the row stands for: unstaged, staged, a commit or a branch range) instead of the plain tooltip. Text files
// only; a binary file, or one with nothing to show, keeps its tooltip. One bubble for the whole window.

import { t } from "./i18n.js";

/** Which diff a row stands for. */
export type PeekSource =
  | { kind: "unstaged"; untracked?: boolean }
  | { kind: "staged" }
  | { kind: "range"; rev: string; baseRev: string };

export interface PeekApi {
  /** Unified diff of one file ("" = nothing to show: no change, binary, too big). */
  fileDiff(tabId: string, file: string, kind: string, rev?: string, baseRev?: string, untracked?: boolean): Promise<string>;
}

const SHOW_MS = 1000; // hover time before the bubble shows
const FETCH_MS = 400; // the diff is asked for a bit earlier, so it is there by then
const GRACE_MS = 500; // the mouse left the row but is over its list (other rows): time to reach the bubble across them
const AWAY_MS = 100; // the mouse is outside both the list and the bubble
const MAX_LINES = 1500; // drawn lines; the rest is one "… N more lines" row

// Files that are never text: they keep the plain tooltip without asking git (git's "Binary files differ" covers the rest).
const BINARY_EXT = new Set(("png jpg jpeg gif bmp ico icns webp tga tif tiff psd exr hdr dds ktx ktx2 astc pvr basis svgz " +
  "fbx blend max mb 3ds glb usdz abc wav mp3 ogg flac aac m4a wma aiff mp4 mov avi mkv webm wmv m4v " +
  "zip 7z rar gz tgz bz2 xz zst tar jar apk aab ipa dll exe so dylib a lib o pdb bin dat pak bundle " +
  "unitypackage assetbundle ttf otf woff woff2 eot pdf doc docx xls xlsx ppt pptx odt ods sqlite db mdb " +
  "class pyc pyd wasm rlib suo").split(" "));
const isBinary = (file: string) => {
  const n = file.slice(file.lastIndexOf("/") + 1), d = n.lastIndexOf(".");
  return d > 0 && BINARY_EXT.has(n.slice(d + 1).toLowerCase());
};

// ---- cache: one diff per tab, file and source; dropped when the list refreshes ----
const pending = new Map<string, Promise<string>>();
const known = new Map<string, string>();
const keyOf = (tabId: string, file: string, s: PeekSource) =>
  [tabId, s.kind, s.kind === "range" ? s.rev : "", s.kind === "range" ? s.baseRev : "", s.kind === "unstaged" && s.untracked ? "u" : "", file].join("\0");

/** The list was refreshed: forget its diffs ("work" = only unstaged / staged ones; a commit's diff never changes). */
export function dropPeekCache(tabId: string, what: "work" | "all" = "all") {
  for (const k of [...pending.keys()]) {
    const [tab, kind] = k.split("\0");
    if (tab === tabId && (what === "all" || kind !== "range")) { pending.delete(k); known.delete(k); }
  }
  if (wait && !wait.row.isConnected) dropWait(); // the row was redrawn away
  if (shown && !shown.row.isConnected && !bubble?.matches(":hover")) hide(); // the mouse in the bubble keeps it
}

// ---- the one bubble, the row it shows, and the row the mouse rests on (its bubble not up yet) ----
interface Hover { row: HTMLElement; key: string; file: string; tabId: string; src: PeekSource; api: PeekApi; title: string | null; list?: HTMLElement }
let shown: Hover | undefined;
let wait: Hover | undefined;
let bubble: HTMLElement | undefined;
let fetchTimer = 0, showTimer = 0, hideTimer = 0;
let hideAt = 0, leftAt = 0; // when the bubble goes; when the mouse left its row or the bubble

/** The scrolling list the row is in: the mouse over it keeps the bubble GRACE_MS, elsewhere AWAY_MS. */
function listOf(row: HTMLElement): HTMLElement {
  for (let e = row.parentElement; e; e = e.parentElement) {
    const o = getComputedStyle(e).overflowY;
    if (o === "auto" || o === "scroll") return e;
  }
  return row.parentElement ?? row;
}

function load(h: Hover): Promise<string> {
  let p = pending.get(h.key);
  if (!p) {
    const s = h.src;
    p = h.api.fileDiff(h.tabId, h.file, s.kind, s.kind === "range" ? s.rev : undefined, s.kind === "range" ? s.baseRev : undefined,
      s.kind === "unstaged" ? !!s.untracked : undefined).then((x) => (typeof x === "string" ? x : ""), () => "");
    pending.set(h.key, p);
    const key = h.key;
    void p.then((x) => { if (pending.get(key) === p) known.set(key, x); });
  }
  return p;
}

const giveTitle = (h: Hover) => { if (h.title !== null && !h.row.hasAttribute("title")) h.row.setAttribute("title", h.title); };

/** The mouse left the row it rested on before its bubble came up. */
function dropWait() {
  clearTimeout(fetchTimer); clearTimeout(showTimer);
  fetchTimer = showTimer = 0;
  if (wait) giveTitle(wait);
  wait = undefined;
}

/** Hide the bubble and give its row the tooltip back. */
function hide() {
  keep();
  if (shown) giveTitle(shown);
  shown = undefined;
  bubble?.classList.remove("on");
}

function end() { dropWait(); hide(); }

/** The mouse is on the shown row or in the bubble. */
function keep() {
  clearTimeout(hideTimer);
  hideTimer = 0;
}

function hideAtTime(at: number) {
  clearTimeout(hideTimer);
  hideAt = at;
  hideTimer = window.setTimeout(hide, Math.max(0, at - performance.now()));
}

/** The mouse left the shown row or the bubble: GRACE_MS, cut to AWAY_MS once it is outside the list (mousemove). */
function hideSoon() {
  leftAt = performance.now();
  if (!hideTimer || leftAt + GRACE_MS < hideAt) hideAtTime(leftAt + GRACE_MS);
}

/** Where the mouse is decides how long the bubble stays after its row is left. */
function away(outside: boolean) {
  if (!shown || !hideTimer) return;
  const at = outside ? Math.min(leftAt + GRACE_MS, performance.now() + AWAY_MS) : leftAt + GRACE_MS;
  if (outside ? at < hideAt : at !== hideAt) hideAtTime(at);
}

function ensureBubble(): HTMLElement {
  if (bubble) return bubble;
  bubble = document.body.appendChild(document.createElement("div"));
  bubble.className = "diff-peek";
  // rows crossed on the way to the bubble do not count
  bubble.addEventListener("mouseenter", () => { keep(); dropWait(); });
  bubble.addEventListener("mouseleave", () => { if (shown) hideSoon(); });
  document.addEventListener("mousemove", (e) => {
    const t = e.target as Node;
    if (shown && hideTimer) away(!shown.list?.contains(t) && !bubble!.contains(t));
  }, { capture: true, passive: true });
  document.documentElement.addEventListener("mouseleave", () => { if (shown) { if (!hideTimer) hideSoon(); away(true); } });
  // Gone on a scroll of the list its row is in (other scrolls, the terminal's output among them, do not count), a click
  // outside it, window blur, Esc.
  document.addEventListener("scroll", (e) => {
    const t = e.target as Node;
    if ([shown, wait].some((h) => h && (t === document || t.contains?.(h.row)))) end();
  }, true);
  document.addEventListener("mousedown", (e) => { if ((shown || wait) && !bubble!.contains(e.target as Node)) end(); }, true);
  window.addEventListener("blur", () => end());
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && shown) end(); }, true);
  return bubble;
}

const el = (tag: string, cls: string, text?: string) => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Fill the bubble: the path with +/- counts, then the hunks (a few context lines around each change). */
function render(b: HTMLElement, file: string, diff: string) {
  const lines = diff.replace(/\r\n/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  const first = lines.findIndex((l) => l.startsWith("@@"));
  const body = el("div", "dp-body"), inner = el("div", "dp-lines");
  body.appendChild(inner);
  let add = 0, del = 0, drawn = 0;
  for (let i = Math.max(0, first); i < lines.length; i++) {
    const l = lines[i], c = l[0];
    if (c === "+") add++; else if (c === "-") del++;
    if (drawn >= MAX_LINES) continue;
    let cls: string;
    if (c === "@") cls = "dp-l dp-h";
    else if (c === "+") cls = "dp-l dp-a";
    else if (c === "-") cls = "dp-l dp-d";
    else if (c === "\\") continue; // "\ No newline at end of file"
    else cls = "dp-l";
    inner.appendChild(el("div", cls, c === "@" ? l : l || " "));
    drawn++;
  }
  const rest = lines.length - Math.max(0, first) - drawn;
  if (drawn >= MAX_LINES && rest > 0) inner.appendChild(el("div", "dp-l dp-h", t("peek.moreLines", { n: rest })));
  const head = el("div", "dp-head");
  head.append(el("span", "dp-path", file), el("span", "dp-add", `+${add}`), el("span", "dp-del", `−${del}`));
  b.replaceChildren(head, body);
  body.scrollTop = 0;
  body.scrollLeft = 0;
}

/** Beside the row (right of it, or left when there is no room), kept inside the window. */
function place(b: HTMLElement, row: HTMLElement) {
  const r = row.getBoundingClientRect(), s = b.getBoundingClientRect();
  const W = window.innerWidth, H = window.innerHeight, m = 8, gap = 6;
  let x = r.right + gap;
  if (x + s.width > W - m) {
    const left = r.left - gap - s.width;
    x = left >= m ? left : Math.max(m, W - m - s.width);
  }
  const y = Math.min(Math.max(m, r.top - 4), Math.max(m, H - m - s.height));
  b.style.left = Math.round(x) + "px";
  b.style.top = Math.round(y) + "px";
}

async function tryShow(h: Hover) {
  if (wait !== h) return;
  if (!h.row.isConnected) { dropWait(); return; }
  // The mouse rests on a row button (stage, revert): its own tip is up, wait until it moves off.
  if (h.row.querySelector("button:hover")) { showTimer = window.setTimeout(() => void tryShow(h), 300); return; }
  const diff = await load(h);
  if (wait !== h) return;
  if (!diff || !h.row.isConnected) {
    // Nothing to show: the plain tooltip again.
    giveTitle(h);
    h.title = null;
    return;
  }
  // the bubble moves to this row
  if (shown) giveTitle(shown);
  keep();
  h.list = listOf(h.row);
  shown = h;
  wait = undefined;
  const b = ensureBubble();
  b.classList.remove("on");
  b.style.left = "-9999px";
  b.style.top = "0px";
  render(b, h.file, diff);
  place(b, h.row);
  b.classList.add("on");
}

/**
 * Give a file row the diff popup. Call it for each drawn row (virtual lists redraw rows: listeners live on the row).
 * The row's own `title` stays its tooltip for binary files and for files with nothing to show.
 */
export function diffPeek(row: HTMLElement, api: PeekApi, tabId: string, file: string, src: PeekSource) {
  if (isBinary(file)) return;
  row.addEventListener("mouseenter", () => {
    if (shown?.row === row) { keep(); dropWait(); return; } // back on the shown row
    dropWait(); // the bubble of another row stays its GRACE_MS: the mouse may be on its way to it
    ensureBubble();
    const key = keyOf(tabId, file, src);
    if (known.get(key) === "") return; // known to have nothing to show: keep the tooltip
    const h: Hover = { row, key, file, tabId, src, api, title: row.getAttribute("title") };
    wait = h;
    row.removeAttribute("title"); // the native tooltip must not come up over the bubble
    fetchTimer = window.setTimeout(() => void load(h), FETCH_MS);
    showTimer = window.setTimeout(() => void tryShow(h), SHOW_MS);
  });
  row.addEventListener("mouseleave", () => {
    if (wait?.row === row) dropWait();
    if (shown?.row === row) hideSoon();
  });
}
