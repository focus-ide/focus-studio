// The Board - a whiteboard shared by the user and the AIs of the tab (Excalidraw), inside the board panel's frame.
// The user draws with Excalidraw's own tools; the agents work through Focus (the board_* tools): the panel passes each
// call here as a message and gets the answer back. The scene is Excalidraw's own JSON, saved by Focus as the tab's
// .duo/board.excalidraw (a short while after each change), its pictures as files of their own in .duo/board/ (see "the
// pictures" below).
//
// vendor/ is a prebuilt bundle (esbuild, once, outside the repository) of @excalidraw/excalidraw 0.18.1, React 19 and
// @excalidraw/mermaid-to-excalidraw 2.2.2 (licenses: vendor/LICENSES.txt), made from this entry:
//   export * from "@excalidraw/excalidraw";
//   export { createElement } from "react";
//   export { createRoot } from "react-dom/client";
//   export const loadMermaid = () => import("@excalidraw/mermaid-to-excalidraw");
//   import "@excalidraw/excalidraw/index.css";
// with: esbuild entry.js --bundle --format=esm --minify --conditions=production --define:process.env.NODE_ENV="production"
//   --legal-comments=none --loader:.woff2=file --asset-names=fonts/[name] --external:@excalidraw/mermaid-to-excalidraw
//   --outfile=vendor/excalidraw.js
// then the import of "@excalidraw/mermaid-to-excalidraw" in excalidraw.js pointed at "./mermaid.js" (the same build of
// `export * from "@excalidraw/mermaid-to-excalidraw"`, loaded only for board_flow and Excalidraw's own Mermaid dialog),
// the fonts' fallback address (ASSETS_FALLBACK_URL, a CDN) replaced by (window.EXCALIDRAW_ASSET_PATH||"./"), and
// vendor/fonts/ = the package's dist/prod/fonts without the CJK font Xiaolai. Nothing is fetched from the network.
// Two more edits in excalidraw.js: pictures keep their own colours in the dark theme (Excalidraw turns SVG pictures
// negative there: the conditions `...?.mimeType!==FA.svg` of the image filter and `w.mimeType!==FA.svg&&` of the SVG
// export are gone), and a frame's title on screen is cut to the frame's width at the current zoom (the title's
// maxWidth `${I.width}px` became `${I.width*this.state.zoom.value}px`; it already ends with an ellipsis).
// And Focus's own items open the right-click menu (commented `/*Focus: ...*/` there): getContextMenuItems puts
// `...(window.focusMenu?.(i)??[])` and a separator first in the element's and the canvas's lists, and the menu shows an
// item's `focusLabel` as it is (Excalidraw's labels are its own translation keys). See "references" below. And
// inserting a picture the board already has reads its data URL only when it is one (`/*Focus: ...*/`: ours are blob: URLs).
// And getContextMenuItems hands both lists to `window.focusMenuTrim` (Excalidraw's menu cut down to a few items, see
// MENU_KEEP), and the toolbar's web-embed tool is gone (it loads outside sites), both marked `/*Focus: ...*/`.
// And the view zooms out to 3% (Excalidraw's MIN_ZOOM is 10%), below 40% in finer steps, marked the same way.
//
// The agents' calls run one at a time, in order (each sees what the previous one made); their short ids (c4, f2, i7)
// come from counters kept in the board file ("focus": {"ids": ...}), never handed out twice.
//
// The view (scroll and zoom) is the user's: the agents' changes never move it. The panel's header has an oval per AI;
// a click there makes the user follow that agent (see "the view" below).

window.EXCALIDRAW_ASSET_PATH = new URL("./vendor/", location.href).href; // read when the fonts register: set first
const X = await import("./vendor/excalidraw.js");
const { Words } = await import("./words.js");
const { Excalidraw, MainMenu, createElement: h, createRoot, convertToExcalidrawElements, exportToBlob, exportToSvg, serializeAsJSON,
  newElementWith, CaptureUpdateAction, FONT_FAMILY, getSceneVersion, getCommonBounds, loadMermaid,
  viewportCoordsToSceneCoords } = X;

const FONT = FONT_FAMILY.Nunito, fontName = "Nunito"; // "Normal" in Excalidraw's font menu (not the hand-written one)
const GAP = 40, PAD = 30, PAD_TOP = 50, ARROW_GAP = 8, INK = "#1e1e1e";
const STROKE = { black: INK, red: "#e03131", green: "#2f9e44", blue: "#1971c2", orange: "#f08c00", yellow: "#f08c00",
  violet: "#6741d9", purple: "#6741d9", pink: "#c2255c", teal: "#0c8599", grey: "#868e96", gray: "#868e96" };
const FILL = { red: "#ffc9c9", green: "#b2f2bb", blue: "#a5d8ff", yellow: "#ffec99", orange: "#ffd8a8", violet: "#d0bfff",
  purple: "#d0bfff", pink: "#fcc2d7", teal: "#99e9f2", grey: "#e9ecef", gray: "#e9ecef", white: "#ffffff",
  none: "transparent", transparent: "transparent" };
const PREFIX = { card: "c", note: "n", rectangle: "r", diamond: "d", ellipse: "e", text: "t", image: "i", frame: "f", arrow: "a" };

// The board's font, known to the page from the start: Excalidraw adds its fonts only once the scene uses them, and texts
// the agents add are measured before that (too narrow: labels would stick out of their cards).
const NUNITO = [
  ["TQ3j6zbXWjgeg", "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, " +
    "U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"],
  ["To3j6zbXWjgevT5", "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, " +
    "U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF"],
  ["TA3j6zbXWjgevT5", "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116"],
];
for (const [f, unicodeRange] of NUNITO) {
  document.fonts.add(new FontFace(fontName, `url(./vendor/fonts/Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhd${f}.woff2)`,
    { weight: "500", unicodeRange }));
}

let api;
/** Selecting the words of the pictures that Focus drew from a text (words.js), once the board is up. */
let words;
let loadedOk;
/** The scene is loaded (Excalidraw takes its initial data a moment after it is up): the agents' calls wait for it. */
const loaded = new Promise((r) => { loadedOk = r; });
const up = window.parent;
const post = (m, transfer = []) => up.postMessage(m, "*", transfer);

let queue = Promise.resolve(); // the agents' calls, one at a time
window.addEventListener("message", (e) => {
  if (e.source !== up || !e.data) return;
  if (e.data.type === "init") start(e.data);
  else if (e.data.type === "glass") setGlass(Number(e.data.alpha), e.data.light === true);
  else if (e.data.type === "tool") { const m = e.data; queue = queue.then(() => run(m)); }
  else if (e.data.type === "follow") follow(e.data.agent);
  else if (e.data.type === "members") names = e.data.names ?? {};
  else if (e.data.type === "show") void show(e.data.ids);
  else if (e.data.type === "toast") api?.setToast(e.data.text ? { message: String(e.data.text), closable: true, duration: 6000 } : null);
  else if (e.data.type === "flush") { userEdits(); saveChanged(); }
  else if (e.data.type === "rest") void rest();
});
window.addEventListener("pagehide", () => { if (saveTimer) save(); }); // the panel closed before the save was due
post({ type: "ready" });

// ---------- the board ----------

// The pictures: the scene file names them only (id, type, size); each is a file of its own in .duo/board/, read by Focus
// and handed over as bytes. Excalidraw gets each as a blob: URL in place of a data URL (it only ever loads it into an
// image), so the page keeps the bytes as a blob, not as base64 text; a blob made here is of this page's origin, so the
// canvas of board_shot and of copying stays clean. SVGs stay data URLs (Excalidraw reads their text on adding them).
// A picture new to the board (pasted, dropped, an agent's) goes to Focus once, as bytes; the saves carry no pictures.

/** Pictures Focus has on disk (or has been sent): id -> size in bytes. */
const stored = new Map();
const sending = new Set();
/** A picture's bytes as the URL Excalidraw loads it from. */
function pictureURL(bytes, mimeType) {
  if (mimeType === "image/svg+xml") {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${mimeType};base64,${btoa(s)}`;
  }
  return URL.createObjectURL(new Blob([bytes], { type: mimeType || "application/octet-stream" }));
}
/** Pictures the scene has that Focus has not stored yet: their bytes go to it, once. */
function storeNew(files) {
  for (const [id, f] of Object.entries(files)) {
    if (stored.has(id) || sending.has(id) || !f?.dataURL) continue;
    sending.add(id);
    fetch(f.dataURL).then((r) => r.arrayBuffer()).then((buf) => {
      stored.set(id, buf.byteLength);
      post({ type: "file", fileId: id, mimeType: f.mimeType, bytes: new Uint8Array(buf) }, [buf]);
    }).catch(() => undefined).finally(() => sending.delete(id)); // a picture that cannot be read (from another board's page) is not kept
  }
}

/** The panel wants to let this page go for a while (nobody looks at the board): all is handed over first, and what the file
 *  does not keep - the view, the agents' last changes - goes along and comes back with "init". */
async function rest() {
  await loaded;
  await queue;
  if (!api) return;
  userEdits();
  saveChanged();
  while (sending.size) await new Promise((r) => setTimeout(r, 50));
  const { x, y, z } = viewNow();
  post({ type: "rested", kept: { view: { x, y, z }, lastEdit } });
}

// ---------- the background ----------
// In a skin with a picture behind the frames the board's background lets a little of it through ("glass", its opacity; the
// panel tells it). Only on the screen: the scene is kept, and pictures of the board are made, with the plain colour.

let glass = 1, light = false, draw;
const plainBg = (c) => (/^#[0-9a-f]{8}$/i.test(c ?? "") ? c.slice(0, 7) : c || "#ffffff");
const glassBg = (c) => { const p = plainBg(c); return glass < 1 && /^#[0-9a-f]{6}$/i.test(p) ? p + Math.round(glass * 255).toString(16).padStart(2, "0") : p; };
function setGlass(a, isLight) {
  glass = a > 0 && a < 1 ? a : 1;
  if (light !== isLight) {
    light = isLight;
    document.documentElement.classList.toggle("light", light);
    draw?.();
  }
  document.documentElement.classList.toggle("glass", glass < 1);
  drawBg();
}
/** The background as it is to be now: plain while the dialog that saves the board as a picture is open. */
function drawBg() {
  if (!api) return;
  const s = api.getAppState(), want = s.openDialog?.name === "imageExport" ? plainBg(s.viewBackgroundColor) : glassBg(s.viewBackgroundColor);
  if (want !== s.viewBackgroundColor) api.updateScene({ appState: { viewBackgroundColor: want }, captureUpdate: CaptureUpdateAction.NEVER });
}

let started = false, fixedOnLoad = false;
function start({ scene, files: pics, lang, labels, kept }) {
  if (started) return;
  started = true;
  if (labels?.ref) refLabel = String(labels.ref);
  if (labels?.copy) copyLabel = String(labels.copy);
  const pdfLabel = String(labels?.pdf ?? "PDF");
  let data = null;
  try { data = scene ? JSON.parse(scene) : null; } catch { data = null; }
  // the scene's pictures: from their files; one still inside the scene (old format, not written out) stays as it is
  const files = {};
  const have = new Map((Array.isArray(pics) ? pics : []).map((p) => [p.id, p]));
  for (const [id, f] of Object.entries(data?.files ?? {})) {
    if (f?.dataURL) { files[id] = f; continue; }
    const p = have.get(id);
    if (!p?.bytes) continue; // its file is missing: the item shows as a broken picture
    files[id] = { ...f, id, mimeType: p.mimeType || f.mimeType, dataURL: pictureURL(p.bytes, p.mimeType || f.mimeType) };
    stored.set(id, p.bytes.length);
  }
  const elements = Array.isArray(data?.elements) ? data.elements : [];
  for (const [k, v] of Object.entries(data?.focus?.ids ?? {})) if (/^[a-z]+$/.test(k) && Number(v) > 0) nextNum[k] = Number(v);
  seedIds(elements.map((e) => e.id));
  const renamed = dedupe(elements);
  if (renamed.length) {
    fixedOnLoad = true;
    post({ type: "notice", text: `The board had items sharing one id; each copy now has an id of its own (nothing was ` +
      `removed, pictures kept): ${renamed.join("; ")}. Use the new ids (board_get).` });
  }
  const appState = { ...(data?.appState ?? {}) };
  appState.currentItemRoughness ??= 0; // straight lines; the user can still pick another style per element
  appState.currentItemFontFamily ??= FONT;
  delete appState.collaborators;
  appState.viewBackgroundColor = glassBg(appState.viewBackgroundColor);
  if (kept) {
    Object.assign(lastEdit, kept.lastEdit);
    viewSet = kept.view;
    Object.assign(appState, { scrollX: viewSet.x, scrollY: viewSet.y, zoom: { value: viewSet.z } });
  }
  const root = createRoot(document.getElementById("app"));
  draw = () => root.render(h(Excalidraw, {
    excalidrawAPI: (a) => { if (a && !api) { api = a; drawBg(); setTimeout(() => loadedOk(), 5000); } }, // the first change says it sooner
    initialData: { elements, appState, files, scrollToContent: !kept },
    theme: light ? "light" : "dark", // the skin's
    langCode: lang === "ru" ? "ru-RU" : "en",
    onChange: changed,
    onScrollChange: viewChanged,
    // nothing on the board leads outside Focus: no AI (Excalidraw's own server), no web embeds, no file/theme/reset
    // actions in the menu (the board is saved by Focus, the theme is Focus's); the links left in Excalidraw's dialogs
    // are hidden in board.html
    aiEnabled: false,
    validateEmbeddable: false,
    UIOptions: { canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: null, export: false, clearCanvas: false } },
  }, h(MainMenu, null, h(MainMenu.DefaultItems.SaveAsImage),
    h(MainMenu.Item, { icon: pdfIcon(), onSelect: () => void pdf() }, pdfLabel), h(MainMenu.DefaultItems.ChangeCanvasBackground))));
  draw();
}

let lastVersion = "", saveTimer = 0, idsTimer = 0;
/** What the file has: its items' version and what goes with them (the background, the grid). undefined: the scene is not up yet, and what
 *  stands here is not it. */
let onDisk;
const standing = () => `${getSceneVersion(api.getSceneElementsIncludingDeleted())}:${Object.keys(api.getFiles()).length}:` +
  serializeAsJSON([], { ...api.getAppState(), viewBackgroundColor: plainBg(api.getAppState().viewBackgroundColor) }, {}, "local");
/** Before the page goes: only what has changed since the file was read or written. */
function saveChanged() { if (api && onDisk !== undefined && onDisk !== standing()) save(); }
function changed(elements, state, files) {
  words ??= new Words(api, live, (e) => { const p = viewportCoordsToSceneCoords(e, api.getAppState()); return [p.x, p.y]; });
  words.follow();
  document.documentElement.classList.toggle("only-pictures", onlyPictures(elements, state));
  if (glass < 1 && (state.openDialog?.name === "imageExport") === (plainBg(state.viewBackgroundColor) !== state.viewBackgroundColor)) setTimeout(drawBg, 0); // another colour picked, that dialog opened or closed
  const v = `${getSceneVersion(elements)}:${Object.keys(files).length}`;
  if (v === lastVersion) return;
  const first = !lastVersion;
  lastVersion = v;
  storeNew(files);
  clearTimeout(idsTimer);
  idsTimer = setTimeout(postIds, first ? 0 : 300);
  if (first) { // the scene as it was loaded
    base = snap();
    onDisk = fixedOnLoad ? "" : standing();
    loadedOk();
    if (!fixedOnLoad) return; // ids given to copies on load are saved at once
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 700);
  clearTimeout(editTimer);
  editTimer = setTimeout(userEdits, 1500);
}
/** Nothing but pictures (sheets, explanations, files) and frames is selected: the panel of colours and strokes has nothing to
 *  say of them and stays away (board.html); layers, copying and deleting are in the right-click menu and on the keyboard. */
function onlyPictures(elements, state) {
  const ids = Object.keys(state.selectedElementIds ?? {}).filter((id) => state.selectedElementIds[id]);
  if (!ids.length || state.activeTool?.type !== "selection") return false;
  const want = new Set(ids);
  return elements.every((e) => !want.has(e.id) || e.type === "image" || isFrame(e));
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!api || onDisk === undefined) return;
  onDisk = standing();
  storeNew(api.getFiles());
  // the pictures by name only: their bytes are in .duo/board/
  const files = {};
  for (const [id, f] of Object.entries(api.getFiles()))
    files[id] = { id, mimeType: f.mimeType, created: f.created, ...(stored.has(id) ? { size: stored.get(id) } : {}) };
  const json = serializeAsJSON(api.getSceneElements(), { ...api.getAppState(), viewBackgroundColor: plainBg(api.getAppState().viewBackgroundColor) }, files, "local");
  // the id counters go with the scene (Excalidraw's own reader skips the field)
  post({ type: "save", json: json.replace("{", `{\n  "focus": ${JSON.stringify({ ids: nextNum })},`) });
}

// ---------- the agents' tools ----------

async function run(m) {
  await loaded;
  // texts are measured in the board's font: it must be loaded first (Latin and Cyrillic), or labels come out too wide
  await document.fonts.load(`20px ${fontName}`, "Aa Яя").catch(() => undefined);
  const agent = String(m.agent ?? "");
  let res;
  area = null;
  try {
    const fn = TOOLS[m.op];
    res = fn ? await fn(m.args ?? {}, agent) : { text: `Unknown board tool: ${m.op}.` };
  } catch (e) {
    res = { text: `board_${m.op} failed: ${e?.message ?? e}` };
  }
  if (area) edited(agent, area);
  area = null;
  post({ type: "reply", id: m.id, ...res }, res.png ? [res.png.buffer] : []);
}

// ---------- short ids ----------

/** The last number handed out per prefix (c, n, f, i, ...): kept with the board, only ever grows. */
const nextNum = {};
const ID_RE = /^([a-z]+)(\d+)$/;
function seedIds(ids) {
  for (const id of ids) {
    const m = ID_RE.exec(String(id ?? ""));
    if (m) nextNum[m[1]] = Math.max(nextNum[m[1]] ?? 0, Number(m[2]));
  }
}
/** A fresh short id: past every id the board ever had and every one in `taken` (taken gets it too). */
function newId(prefix, taken) {
  let n = nextNum[prefix] ?? 0, id;
  do id = `${prefix}${++n}`; while (taken.has(id));
  nextNum[prefix] = n;
  taken.add(id);
  return id;
}
const takenIds = () => new Set(api.getSceneElementsIncludingDeleted().map((e) => e.id));

/** A board saved with one id on several items (two calls once ran side by side): every copy after the first gets an id
 *  of its own. Nothing is removed and pictures keep their files; a copy's label follows it, and what a frame holds goes
 *  to the copy whose area holds it (the smallest one). Returns "f5 -> f13, f14" per shared id. */
function dedupe(elements) {
  const byId = new Map();
  for (const e of elements) if (e?.id) { if (byId.has(e.id)) byId.get(e.id).push(e); else byId.set(e.id, [e]); }
  const taken = new Set(byId.keys()), out = [];
  const inside = (x, f) => {
    const cx = x.x + (x.width ?? 0) / 2, cy = x.y + (x.height ?? 0) / 2;
    return cx >= f.x && cx <= f.x + f.width && cy >= f.y && cy <= f.y + f.height;
  };
  for (const [id, list] of byId) {
    if (list.length < 2) continue;
    const m = ID_RE.exec(id), copies = list.slice(1);
    for (const c of copies) {
      c.id = newId(m ? m[1] : "x", taken);
      for (const b of c.boundElements ?? []) { // its own label (labels have ids of their own)
        if (b.type !== "text") continue;
        const lab = elements.find((x) => x.id === b.id && x.containerId === id);
        if (lab) lab.containerId = c.id;
      }
    }
    if (list.some(isFrame)) {
      for (const x of elements) {
        if (x.frameId !== id) continue;
        const homes = list.filter((f) => isFrame(f) && inside(x, f)).sort((a, b) => a.width * a.height - b.width * b.height);
        if (homes[0]) x.frameId = homes[0].id;
      }
    }
    out.push(`${id} -> ${copies.map((c) => c.id).join(", ")}`);
  }
  return out;
}

// ---------- the user's edits: a short account of them goes to the agents ----------

let base = null, editTimer = 0;
/** What the agents care about of each item (labels folded into their containers). */
function snap() {
  const els = api.getSceneElementsIncludingDeleted(), all = mapOf(els), m = new Map();
  for (const e of els) {
    if (e.containerId) continue;
    m.set(e.id, { kind: kindOf(e), type: e.type, x: e.x, y: e.y, w: e.width, h: e.height, text: textOf(e, all),
      stroke: e.strokeColor, fill: e.backgroundColor, frame: e.frameId ?? null, gone: !!e.isDeleted });
  }
  return m;
}
/** The user's changes since the last look, as {frame, title, what, id} (the frame an item is in: null outside frames;
 *  a frame's own changes count under it), posted to Focus; the look moves on. */
function userEdits() {
  clearTimeout(editTimer);
  editTimer = 0;
  if (!api || !base) return;
  const now = snap(), out = [];
  const titleOf = (fid) => (fid ? (now.get(fid)?.text ?? base.get(fid)?.text ?? "") : "");
  const note = (s, id, what) => {
    const fid = s.kind === "frame" ? id : s.frame;
    out.push({ frame: fid, title: titleOf(fid), what, id, kind: s.kind });
  };
  const shiftOf = new Map(); // frames moved: what they hold moved along with them, not by itself
  for (const [id, n] of now) {
    const b = base.get(id);
    if (n.kind === "frame" && b && !n.gone && !b.gone) shiftOf.set(id, [n.x - b.x, n.y - b.y]);
  }
  const far = (a, b) => Math.abs(a - b) > 1;
  for (const [id, n] of now) {
    const b = base.get(id), was = b && !b.gone;
    if (!n.gone && !was) { note(n, id, "added"); continue; }
    if (n.gone) { if (was) note(b, id, "removed"); continue; }
    const line = n.type === "arrow" || n.type === "line"; // they follow what they are attached to
    const fs = shiftOf.get(n.frame), dx = n.x - b.x, dy = n.y - b.y;
    const along = fs && !far(fs[0], dx) && !far(fs[1], dy);
    if (n.frame !== b.frame || (!line && !along && (far(dx, 0) || far(dy, 0)))) note(n, id, "moved");
    if (!line && n.type !== "text" && (far(n.w, b.w) || far(n.h, b.h))) note(n, id, "resized");
    if (n.text !== b.text) note(n, id, n.kind === "frame" ? "renamed" : "edited");
    if (n.stroke !== b.stroke || n.fill !== b.fill) note(n, id, "recoloured");
  }
  for (const [id, b] of base) if (!now.has(id) && !b.gone) note(b, id, "removed");
  base = now;
  if (out.length) post({ type: "edited", changes: out });
}

const live = () => api.getSceneElements();
const mapOf = (els) => new Map(els.map((e) => [e.id, e]));
const isFrame = (e) => e.type === "frame" || e.type === "magicframe";
const labelId = (e) => e.boundElements?.find((b) => b.type === "text")?.id;
const r0 = Math.round;
const colorOf = (v, table) => {
  if (v == null || v === "") return undefined;
  const s = String(v).trim().toLowerCase();
  return table[s] ?? (/^#[0-9a-f]{3,8}$/.test(s) ? s : undefined);
};
/** An agent's change: the user's edits before it are told first; the agent's own change is not the user's. */
const commit = (elements) => {
  userEdits();
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  base = snap();
};

function kindOf(e) {
  if (e.customData?.kind) return e.customData.kind;
  return e.type === "rectangle" && labelId(e) ? "card" : e.type;
}
function textOf(e, all) {
  if (e.type === "text") return e.originalText ?? e.text ?? "";
  if (isFrame(e)) return e.name ?? "";
  const l = labelId(e), t = l && all.get(l);
  return t ? (t.originalText ?? t.text ?? "") : "";
}
const quote = (s) => `"${String(s).replace(/\s+/g, " ").trim().slice(0, 300)}"`;

/** An item by its id, or by its exact text when only one has it (a label's id means its container). */
function resolve(all, ref) {
  const s = String(ref ?? "").trim();
  if (!s) return undefined;
  let e = all.get(s);
  if (!e) {
    const low = s.toLowerCase();
    const hits = [...all.values()].filter((x) => !x.containerId && textOf(x, all).trim().toLowerCase() === low);
    if (hits.length === 1) e = hits[0];
  }
  if (e?.containerId) e = all.get(e.containerId) ?? e;
  return e;
}

function describe(e, all) {
  const out = [e.id, kindOf(e)];
  const text = textOf(e, all);
  if (text) out.push(quote(text));
  if (e.customData?.explain) out.push(`${quote(e.customData.file)} (made by ${e.customData.page ? "board_page" : "board_explain"})`);
  if (e.type === "arrow" || e.type === "line") {
    const from = e.startBinding?.elementId, to = e.endBinding?.elementId;
    if (from || to) out.push(`${from ?? "(free end)"} -> ${to ?? "(free end)"}`);
    const p = e.points.at(-1) ?? [0, 0];
    out.push(`from ${r0(e.x)},${r0(e.y)} to ${r0(e.x + p[0])},${r0(e.y + p[1])}`);
  } else out.push(`at ${r0(e.x)},${r0(e.y)} size ${r0(e.width)}x${r0(e.height)}`);
  if (e.strokeColor && e.strokeColor !== INK && e.type !== "image" && !isFrame(e)) out.push(`color ${e.strokeColor}`);
  if (e.backgroundColor && e.backgroundColor !== "transparent") out.push(`fill ${e.backgroundColor}`);
  if (e.link) out.push(`link ${e.link}`);
  return out.join(" ");
}

function get() {
  const scene = live(), all = mapOf(scene);
  const items = scene.filter((e) => !e.containerId);
  if (!items.length) return { text: "The board is empty." };
  const frames = items.filter(isFrame);
  const out = [`Board: ${items.length} item(s); x grows right, y grows down (board pixels). Quotes: an item's text, ` +
    "label or frame title. Refer to items by id."];
  for (const f of frames) {
    out.push(describe(f, all));
    for (const e of items) if (e.frameId === f.id && e !== f) out.push(`  ${describe(e, all)}`);
  }
  const loose = items.filter((e) => !isFrame(e) && !(e.frameId && all.has(e.frameId)));
  if (frames.length && loose.length) out.push("Outside frames:");
  for (const e of loose) out.push(describe(e, all));
  return { text: out.join("\n") };
}

// ---------- adding: each item is made at 0,0, then laid out as a block ----------

/** Excalidraw's own elements of one item (a shape and its label, a text, an image). */
async function makeItem(it, taken, files) {
  const kind = String(it.type ?? "card").toLowerCase();
  if (!(kind in PREFIX) || kind === "frame" || kind === "arrow") throw new Error(`unknown type '${it.type}'`);
  const id = newId(PREFIX[kind], taken);
  const text = it.text != null ? String(it.text) : "";
  const stroke = colorOf(it.color, STROKE) ?? INK, fill = colorOf(it.fill, FILL);
  const w = Number(it.width) > 0 ? Number(it.width) : undefined, hh = Number(it.height) > 0 ? Number(it.height) : undefined;
  const label = (extra = {}) => (text ? { text, fontFamily: FONT, fontSize: 20, strokeColor: stroke, ...extra } : undefined);
  const shape = { id, x: 0, y: 0, roughness: 0, strokeColor: stroke, strokeWidth: 2, fillStyle: "solid" };
  let sk, minH = 0;
  if (kind === "card") {
    sk = { ...shape, type: "rectangle", width: w ?? (text.length > 14 ? 240 : 180), height: hh, roundness: { type: 3 },
      backgroundColor: fill ?? "#a5d8ff", label: label(), customData: { kind } };
    minH = 70;
  } else if (kind === "note") {
    sk = { ...shape, type: "rectangle", width: w ?? 220, height: hh, roundness: { type: 3 }, strokeWidth: 1,
      backgroundColor: fill ?? "#ffec99", label: label({ textAlign: "left", verticalAlign: "top", fontSize: 18 }), customData: { kind } };
    minH = 110;
  } else if (kind === "rectangle" || kind === "diamond" || kind === "ellipse") {
    sk = { ...shape, type: kind, width: w ?? (kind === "diamond" ? 180 : 160), height: hh ?? (kind === "diamond" ? 120 : 100),
      backgroundColor: fill ?? "transparent", label: label(), ...(kind === "rectangle" ? { roundness: { type: 3 } } : {}) };
  } else if (kind === "text") {
    if (!text) throw new Error("a text item needs text");
    sk = { type: "text", id, x: 0, y: 0, text, fontFamily: FONT, fontSize: Number(it.size) > 0 ? Number(it.size) : 20, strokeColor: stroke };
  } else {
    const { nw, nh, fileId } = await picture(it, files);
    const s = w ? w / nw : hh ? hh / nh : Math.min(1, 480 / Math.max(nw, nh));
    sk = { type: "image", id, x: 0, y: 0, width: nw * s, height: nh * s, fileId, status: "saved", roughness: 0, strokeColor: "transparent",
      customData: it.explain ? explained(it) : it.file ? { file: fileName(it.file) } : undefined }; // its name, for references
  }
  const els = convertToExcalidrawElements([sk], { regenerateIds: false });
  const main = els[0];
  if (minH && main.height < minH) { // a card or a note keeps a card's height, its label in the middle (a note's on top)
    const l = els.find((e) => e.containerId === main.id);
    main.height = minH;
    if (l && kind === "card") l.y = main.y + (minH - l.height) / 2;
  }
  return { els, main, kind, text, frame: it.frame, x: num(it.x), y: num(it.y) };
}
const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
const fileName = (f) => String(f).split(/[\\/]/).pop();
/** A picture read by the panel (it.dataURL, it.mimeType; it.error when it could not be read): its natural size and its
 *  file id, the file pushed to `files` for the scene. */
async function picture(it, files) {
  if (!it.dataURL) throw new Error(it.error || "an image item needs a file");
  // its size from the load event, not decode(): decode waits for the page to be painted, and a board in a hidden tab
  // or a minimized window is not painted - the call would hang until the user looks
  const img = new Image();
  await new Promise((ok, bad) => {
    const t = setTimeout(ok, 10000); // no size in time: the default one below
    img.onload = () => { clearTimeout(t); ok(); };
    img.onerror = () => { clearTimeout(t); bad(new Error(`not a picture the board can show: ${it.file ?? ""}`)); };
    img.src = it.dataURL;
  });
  // the file's id comes from its content (Excalidraw's way): two pictures never share one, the same picture is kept once
  const fileId = it.contentId ?? await contentId(it.dataURL);
  const mimeType = it.mimeType || "image/png";
  // kept as a blob like the board's other pictures (see "the pictures"); one the board already has is not made again
  const have = api.getFiles()[fileId];
  const url = have?.dataURL ?? (mimeType === "image/svg+xml" ? it.dataURL
    : URL.createObjectURL(await (await fetch(it.dataURL)).blob()));
  files.push({ id: fileId, dataURL: url, mimeType, created: Date.now() });
  return { nw: img.naturalWidth || 200, nh: img.naturalHeight || 200, fileId };
}
async function contentId(dataURL) {
  try {
    const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(dataURL));
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`; }
}
/** Pictures for the scene: one the board already has is not added again. */
function addFiles(files) {
  const have = api.getFiles(), fresh = files.filter((f) => !have[f.id]);
  if (fresh.length) api.addFiles(fresh);
}

function bounds(b) {
  const [x1, y1, x2, y2] = getCommonBounds(b.els);
  Object.assign(b, { bx: x1, by: y1, w: x2 - x1, h: y2 - y1 });
  return b;
}
/** Blocks left to right in rows within maxW, from (ox, oy); sets each block's px, py. */
function flowAt(blocks, ox, oy, maxW) {
  let x = ox, y = oy, rowH = 0, right = ox;
  for (const b of blocks) {
    if (x > ox && x + b.w > ox + maxW) { x = ox; y += rowH + GAP; rowH = 0; }
    b.px = x; b.py = y;
    x += b.w + GAP; rowH = Math.max(rowH, b.h); right = Math.max(right, b.px + b.w);
  }
  return { right, bottom: y + rowH };
}
function shift(b, px, py, frameId) {
  const dx = px - b.bx, dy = py - b.by;
  for (const e of b.els) { e.x += dx; e.y += dy; if (frameId !== undefined) e.frameId = frameId; }
  b.bx = px; b.by = py;
}

const exact = (b) => b.x !== undefined && b.y !== undefined;
/** A frame's new items: those with x and y exactly there (board pixels), the others in rows from the frame's left edge,
 *  under what it holds (`below`: the bottom of what it held before). Returns the frame's box grown to hold them all. */
function fillFrame(kids, fx, fy, fw, fh, below, rowW) {
  let bottom = below;
  for (const k of kids) if (exact(k)) { k.px = k.x; k.py = k.y; bottom = Math.max(bottom ?? -Infinity, k.y + k.h); }
  flowAt(kids.filter((k) => !exact(k)), fx + PAD, bottom === undefined ? fy + PAD_TOP : Math.max(fy + PAD_TOP, bottom + GAP), rowW);
  let x1 = fx, y1 = fy, x2 = fx + fw, y2 = fy + fh;
  for (const k of kids) {
    x1 = Math.min(x1, k.px - PAD); y1 = Math.min(y1, k.py - PAD);
    x2 = Math.max(x2, k.px + k.w + PAD); y2 = Math.max(y2, k.py + k.h + PAD);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Puts blocks on the board. Given x and y are kept exactly, in a frame or not; the rest is laid out: in a frame under
 *  what it holds (the frame grows), or else in rows under everything on the board. A new frame goes where asked, else
 *  around its items that have x and y, else in those rows. */
function placeAll(blocks, frameSpecs) {
  const scene = live(), frames = scene.filter(isFrame);
  const same = (a, s) => a && String(a).trim().toLowerCase() === s;
  const findFrame = (ref) => {
    const s = String(ref).trim().toLowerCase();
    return frameSpecs.find((f) => same(f.id, s) || same(f.name, s)) ?? frames.find((f) => same(f.id, s) || same(f.name, s));
  };
  const notes = [], top = [], inOld = new Map();
  for (const b of blocks) {
    const f = b.frame != null && b.frame !== "" ? findFrame(b.frame) : undefined;
    if (b.frame != null && b.frame !== "" && !f) notes.push(`no frame '${b.frame}': ${b.main?.id ?? "item"} placed outside`);
    if (!f) top.push(b);
    else if (frameSpecs.includes(f)) (f.kids ??= []).push(b);
    else { if (!inOld.has(f)) inOld.set(f, []); inOld.get(f).push(b); }
  }
  for (const f of frameSpecs) {
    const kids = f.kids ?? [], fixed = kids.filter(exact);
    let fx = f.x, fy = f.y;
    if ((fx === undefined || fy === undefined) && fixed.length) { // around its items that have their places
      fx ??= Math.min(...fixed.map((k) => k.x)) - PAD;
      fy ??= Math.min(...fixed.map((k) => k.y)) - PAD_TOP;
    }
    f.placed = fx !== undefined && fy !== undefined; // else laid out at 0,0 and moved with its items to its place
    const box = fillFrame(kids, fx ?? 0, fy ?? 0, f.width ?? 0, f.height ?? 0, undefined, f.width ? f.width - 2 * PAD : 720);
    f.box = { ...box, w: Math.max(box.w, 360), h: Math.max(box.h, 240) };
  }
  const tops = [...top, ...frameSpecs.map((f) => ({ spec: f, w: f.box.w, h: f.box.h,
    x: f.placed ? f.box.x : undefined, y: f.placed ? f.box.y : undefined }))];
  let ox = 0, oy = 0, maxW = 1000;
  if (scene.length) {
    const [x1, , x2, y2] = getCommonBounds(scene);
    ox = x1; oy = y2 + 80; maxW = Math.max(1000, x2 - x1);
  }
  flowAt(tops.filter((b) => !exact(b)), ox, oy, maxW);
  for (const b of tops) if (exact(b)) { b.px = b.x; b.py = b.y; }
  const made = [], replaced = new Map();
  for (const b of tops) {
    if (!b.spec) { shift(b, b.px, b.py, null); continue; }
    const f = b.spec, dx = b.px - f.box.x, dy = b.py - f.box.y;
    for (const k of f.kids ?? []) shift(k, k.px + dx, k.py + dy, f.id);
    f.at = [b.px, b.py]; f.w = f.box.w; f.h = f.box.h;
    const [fr] = convertToExcalidrawElements([{ type: "frame", id: f.id, name: f.name, x: b.px, y: b.py, width: f.w, height: f.h,
      children: [] }], { regenerateIds: false });
    Object.assign(fr, { x: b.px, y: b.py, width: f.w, height: f.h }); // exactly where it was laid out
    made.push(fr);
  }
  for (const [f, kids] of inOld) {
    const inside = scene.filter((e) => e.frameId === f.id);
    const box = fillFrame(kids, f.x, f.y, f.width, f.height, inside.length ? getCommonBounds(inside)[3] : undefined,
      Math.max(300, f.width - 2 * PAD));
    for (const k of kids) shift(k, k.px, k.py, f.id);
    replaced.set(f.id, newElementWith(f, { x: box.x, y: box.y, width: box.w, height: box.h }));
  }
  const fresh = [...blocks.flatMap((b) => b.els), ...made];
  commit([...scene.map((e) => replaced.get(e.id) ?? e), ...fresh]);
  changedHere(fresh);
  return notes;
}

async function add({ items }) {
  const list = Array.isArray(items) ? items : items ? [items] : [];
  if (!list.length) return { text: 'Nothing to add: give items, e.g. [{"type": "card", "text": "..."}].' };
  const taken = takenIds(), files = [], blocks = [], specs = [], errors = [];
  for (const it of list) {
    if (String(it?.type ?? "").toLowerCase() !== "frame") continue;
    specs.push({ id: newId("f", taken), name: String(it.text ?? it.title ?? "Frame"), x: num(it.x), y: num(it.y),
      width: num(it.width), height: num(it.height) });
  }
  for (const it of list) {
    if (String(it?.type ?? "").toLowerCase() === "frame") continue;
    try { blocks.push(bounds(await makeItem(it ?? {}, taken, files))); }
    catch (e) { errors.push(`${it?.type ?? "item"}${it?.text ? ` ${quote(it.text)}` : ""}: ${e?.message ?? e}`); }
  }
  if (!blocks.length && !specs.length) return { text: `Nothing added. ${errors.join("; ")}` };
  if (files.length) addFiles(files);
  const notes = placeAll(blocks, specs);

  const lines = [
    ...specs.map((f) => `${f.id} frame ${quote(f.name)} at ${r0(f.at[0])},${r0(f.at[1])} size ${r0(f.w)}x${r0(f.h)}`),
    ...blocks.map((b) => `${b.main.id} ${b.kind}${b.text ? ` ${quote(b.text)}` : ""} at ${r0(b.main.x)},${r0(b.main.y)} ` +
      `size ${r0(b.main.width)}x${r0(b.main.height)}${b.main.frameId ? ` in frame ${b.main.frameId}` : ""}`),
  ];
  return { text: `Added:\n${lines.join("\n")}${errors.length ? `\nNot added: ${errors.join("; ")}` : ""}${notes.length ? `\nNote: ${notes.join("; ")}` : ""}` };
}

// ---------- arrows ----------

const center = (e) => [e.x + e.width / 2, e.y + e.height / 2];
/** The point of e's outline toward a point, a small gap off it. */
function edge(e, toward) {
  const [cx, cy] = center(e);
  let dx = toward[0] - cx, dy = toward[1] - cy;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;
  const a = Math.max(1, e.width / 2), b = Math.max(1, e.height / 2);
  const r = e.type === "ellipse" ? 1 / Math.sqrt((dx / a) ** 2 + (dy / b) ** 2)
    : e.type === "diamond" ? 1 / (Math.abs(dx) / a + Math.abs(dy) / b)
    : Math.min(Math.abs(dx) > 1e-9 ? a / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? b / Math.abs(dy) : Infinity);
  return [cx + dx * (r + ARROW_GAP), cy + dy * (r + ARROW_GAP)];
}
const BINDABLE = new Set(["rectangle", "diamond", "ellipse", "text", "image", "frame", "magicframe", "embeddable", "iframe"]);
const binding = (e) => (BINDABLE.has(e.type) ? { elementId: e.id, focus: 0, gap: ARROW_GAP } : null);

/** A straight arrow from a's outline to b's, bound to both (it follows them when they move), with its label. */
function makeArrow(id, a, b, text, color) {
  const p1 = edge(a, center(b)), p2 = edge(b, center(a));
  const els = convertToExcalidrawElements([{ type: "arrow", id, x: p1[0], y: p1[1], points: [[0, 0], [p2[0] - p1[0], p2[1] - p1[1]]],
    roughness: 0, strokeWidth: 2, strokeColor: colorOf(color, STROKE) ?? INK, endArrowhead: "arrow",
    label: text ? { text: String(text), fontFamily: FONT, fontSize: 16 } : undefined }], { regenerateIds: false });
  const arrow = els[0];
  arrow.startBinding = binding(a);
  arrow.endBinding = binding(b);
  const frameId = a.frameId && a.frameId === b.frameId ? a.frameId : null;
  for (const e of els) e.frameId = frameId;
  return els;
}

function link({ from, to, label, color }) {
  const scene = live(), all = mapOf(scene);
  const a = resolve(all, from), b = resolve(all, to);
  if (!a || !b) return { text: `No item '${!a ? from : to}' on the board (board_get lists them).` };
  if (a === b) return { text: "An arrow needs two different items." };
  const id = newId("a", takenIds());
  const els = makeArrow(id, a, b, label, color);
  const tie = (e) => (binding(e) ? newElementWith(e, { boundElements: [...(e.boundElements ?? []), { id, type: "arrow" }] }) : e);
  commit([...scene.map((e) => (e.id === a.id || e.id === b.id ? tie(e) : e)), ...els]);
  changedHere([a, b, ...els]);
  return { text: `Arrow ${id}: ${a.id} -> ${b.id}${label ? ` ${quote(label)}` : ""}.` };
}

/** Arrows bound to moved items run straight between their items again (their labels in the middle). */
function rearrow(arrows, get) {
  const out = [];
  for (const ar of arrows) {
    const A = ar.startBinding && get(ar.startBinding.elementId), B = ar.endBinding && get(ar.endBinding.elementId);
    const last = ar.points[ar.points.length - 1];
    let p1 = [ar.x, ar.y], p2 = [ar.x + last[0], ar.y + last[1]];
    const cA = A ? center(A) : p1, cB = B ? center(B) : p2;
    if (A) p1 = edge(A, cB);
    if (B) p2 = edge(B, cA);
    out.push(newElementWith(ar, { x: p1[0], y: p1[1], points: [[0, 0], [p2[0] - p1[0], p2[1] - p1[1]]],
      width: Math.abs(p2[0] - p1[0]), height: Math.abs(p2[1] - p1[1]) }));
    const l = labelId(ar) && get(labelId(ar));
    if (l) out.push(newElementWith(l, { x: (p1[0] + p2[0]) / 2 - l.width / 2, y: (p1[1] + p2[1]) / 2 - l.height / 2 }));
  }
  return out;
}

// ---------- changing and removing ----------

/** A container's label made anew (wrapped to its width; the container grows to fit, never shrinks). */
function relabel(c, text, all, color) {
  const oldId = labelId(c), old = oldId ? all.get(oldId) : undefined;
  const lab = text ? { text, fontFamily: old?.fontFamily ?? FONT, fontSize: old?.fontSize ?? (c.type === "arrow" ? 16 : 20),
    textAlign: old?.textAlign, verticalAlign: old?.verticalAlign, strokeColor: color ?? old?.strokeColor ?? INK } : undefined;
  const sk = c.type === "arrow"
    ? { type: "arrow", id: c.id, x: c.x, y: c.y, points: c.points, label: lab }
    : { type: c.type, id: c.id, x: c.x, y: c.y, width: c.width, height: c.height, label: lab };
  const els = convertToExcalidrawElements([sk], { regenerateIds: false });
  const nc = els[0], nl = els.find((e) => e.containerId === c.id);
  if (nl) nl.frameId = c.frameId ?? null;
  const container = newElementWith(c, { ...(c.type === "arrow" ? {} : { height: Math.max(c.height, nc.height) }),
    boundElements: [...(c.boundElements ?? []).filter((b) => b.id !== oldId), ...(nl ? [{ id: nl.id, type: "text" }] : [])] });
  return { container, label: nl, dead: old ? newElementWith(old, { isDeleted: true }) : undefined };
}

// The item comes as `item`: the request's own "id" field is taken by the window's request number on the way here.
async function update(a) {
  const ref = a.item ?? a.id;
  if (ref == null || String(ref).trim() === "") return { text: "Give the item: its id (board_get lists them) or exact text." };
  const all0 = mapOf(live()), e0 = resolve(all0, ref);
  if (!e0) return { text: `No item '${ref}' on the board (board_get lists them).` };
  // a new picture is loaded first (it takes a moment); the scene is read after that, as it is then
  let pic, files = [];
  if (a.explain || (a.file != null && a.file !== "")) {
    if (e0.type !== "image") return { text: `${e0.id} is a ${kindOf(e0)}, not an image: only an image takes a new picture (file).` };
    try { pic = await picture(a, files); } catch (err) { return { text: `${e0.id}: the picture was not changed - ${err?.message ?? err}` }; }
  }
  const scene = live(), all = mapOf(scene);
  const e = all.get(e0.id);
  if (!e) return { text: `${e0.id} is no longer on the board (board_get lists them).` };
  const next = new Map(), extra = [];
  const cur = (id) => next.get(id) ?? all.get(id);
  const set = (el, props) => next.set(el.id, newElementWith(cur(el.id), props));
  const stroke = colorOf(a.color, STROKE), fill = colorOf(a.fill, FILL);
  const done = [];
  // where it goes: a point, or into a frame (under what the frame holds)
  let target = num(a.x) !== undefined || num(a.y) !== undefined ? [num(a.x) ?? e.x, num(a.y) ?? e.y] : undefined;
  let frameId;
  if (a.frame != null && a.frame !== "") {
    const s = String(a.frame).trim().toLowerCase();
    if (s === "none") frameId = null;
    else {
      const f = scene.find((x) => isFrame(x) && (x.id.toLowerCase() === s || (x.name ?? "").toLowerCase() === s));
      if (!f) return { text: `No frame '${a.frame}' on the board.` };
      if (f.id === e.id) return { text: "A frame cannot go into itself." };
      frameId = f.id;
      if (!target) {
        const inside = scene.filter((x) => x.frameId === f.id && x.id !== e.id && !x.containerId);
        target = [f.x + PAD, inside.length ? getCommonBounds(inside)[3] + GAP : f.y + PAD_TOP];
      }
    }
  }
  // what moves with it: its label, a frame's contents
  const group = [e, ...scene.filter((x) => x.containerId === e.id || (isFrame(e) && x.frameId === e.id))];
  for (const x of [...group]) if (isFrame(e) && x.frameId === e.id) group.push(...scene.filter((y) => y.containerId === x.id));
  if (target) {
    const dx = target[0] - e.x, dy = target[1] - e.y;
    for (const x of new Set(group)) set(x, { x: x.x + dx, y: x.y + dy });
    done.push(`moved to ${r0(target[0])},${r0(target[1])}`);
  }
  if (frameId !== undefined) {
    for (const x of group.filter((y) => y === e || y.containerId === e.id)) set(x, { frameId });
    done.push(frameId ? `in frame ${frameId}` : "out of its frame");
  }
  const w = num(a.width), hh = num(a.height);
  if (pic) {
    // the new picture keeps its own proportions: given a width or a height, the other follows; given neither, it fits
    // the item's old box, centred in it (the same box when the proportions match) - nothing around it is covered
    const now = cur(e.id), r = pic.nh / pic.nw;
    let nw, nh;
    if (w && hh) { nw = w; nh = hh; }
    else if (w || hh) { nw = w ?? hh / r; nh = hh ?? w * r; }
    else { const s = Math.min(now.width / pic.nw, now.height / pic.nh); nw = pic.nw * s; nh = pic.nh * s; }
    const nx = w || hh ? now.x : now.x + (now.width - nw) / 2, ny = w || hh ? now.y : now.y + (now.height - nh) / 2;
    const { explain: _text, drawn: _width, page: _page, words: _words, ...rest } = cur(e.id).customData ?? {}; // the old picture's own
    set(e, { fileId: pic.fileId, status: "saved", x: nx, y: ny, width: nw, height: nh,
      customData: a.explain ? explained(a) : { ...rest, file: fileName(a.file) } });
    done.push(`picture ${quote(a.explain ? a.name : fileName(a.file))} at ${r0(nx)},${r0(ny)} size ${r0(nw)}x${r0(nh)}`);
  } else if ((w || hh) && e.type !== "arrow" && e.type !== "line") {
    set(e, { width: w ?? e.width, height: hh ?? e.height });
    done.push(`size ${r0(w ?? e.width)}x${r0(hh ?? e.height)}`);
  }
  if (stroke) { set(e, { strokeColor: stroke }); const l = labelId(e); if (l && all.get(l)) set(all.get(l), { strokeColor: stroke }); done.push(`color ${stroke}`); }
  if (fill && e.type !== "text" && e.type !== "arrow") { set(e, { backgroundColor: fill, fillStyle: "solid" }); done.push(`fill ${fill}`); }
  if (a.text != null) {
    const text = String(a.text);
    if (isFrame(e)) set(e, { name: text });
    else if (e.type === "text") {
      if (!text) return { text: "A text item cannot be empty: remove it with board_remove." };
      const now = cur(e.id);
      const [t] = convertToExcalidrawElements([{ type: "text", id: e.id, x: now.x, y: now.y, text, fontSize: e.fontSize,
        fontFamily: e.fontFamily, textAlign: e.textAlign }], { regenerateIds: false });
      set(e, { text: t.text, originalText: t.originalText, width: t.width, height: t.height });
    } else if (["rectangle", "diamond", "ellipse", "arrow"].includes(e.type)) {
      const r = relabel(cur(e.id), text, all, stroke);
      next.set(e.id, r.container);
      if (r.dead) next.set(r.dead.id, r.dead);
      if (r.label) extra.push(r.label);
    } else return { text: `A ${e.type} has no text.` };
    done.push(`text ${quote(text)}`);
  }
  if (!done.length) return { text: "Nothing to change: give text, x/y, width/height, color, fill, frame or (an image) file." };
  // its frame grows to hold it (a frame cuts off what sticks out of it)
  const now = cur(e.id), fid = now.frameId && !isFrame(now) ? now.frameId : null, fr = fid && cur(fid);
  if (fr) {
    const [x1, y1, x2, y2] = getCommonBounds([now, ...group.filter((x) => x.containerId === e.id).map((x) => cur(x.id))]);
    const nx = Math.min(fr.x, x1 - PAD), ny = Math.min(fr.y, y1 - PAD);
    const nw = Math.max(fr.x + fr.width, x2 + PAD) - nx, nh = Math.max(fr.y + fr.height, y2 + PAD) - ny;
    if (nx !== fr.x || ny !== fr.y || nw !== fr.width || nh !== fr.height) set(fr, { x: nx, y: ny, width: nw, height: nh });
  }
  // arrows bound to what moved or changed size follow it
  const touched = new Set([...next.keys()]);
  const arrows = scene.filter((x) => x.type === "arrow" && !touched.has(x.id) &&
    (touched.has(x.startBinding?.elementId) || touched.has(x.endBinding?.elementId)));
  for (const x of rearrow(arrows.map((x) => cur(x.id)), cur)) next.set(x.id, x);
  if (files.length) addFiles(files);
  commit([...scene.map((x) => next.get(x.id) ?? x), ...extra]);
  changedHere([cur(e.id), ...extra]);
  return { text: `${e.id}: ${done.join(", ")}.` };
}

function remove({ ids }) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter((x) => x != null && x !== "").map(String);
  if (!list.length) return { text: "Give the ids to remove (board_get lists them)." };
  const scene = live(), all = mapOf(scene), gone = new Set(), missing = [];
  for (const ref of list) { const e = resolve(all, ref); if (e) gone.add(e.id); else missing.push(ref); }
  const asked = gone.size;
  // a frame takes what it holds; arrows bound to a removed item go too; labels go with their items
  for (const e of scene) if (e.frameId && gone.has(e.frameId)) gone.add(e.id);
  for (const e of scene) if (e.type === "arrow" && (gone.has(e.startBinding?.elementId) || gone.has(e.endBinding?.elementId))) gone.add(e.id);
  for (const e of scene) if (e.containerId && gone.has(e.containerId)) gone.add(e.id);
  commit(scene.map((e) => gone.has(e.id) ? newElementWith(e, { isDeleted: true })
    : e.boundElements?.some((b) => gone.has(b.id)) ? newElementWith(e, { boundElements: e.boundElements.filter((b) => !gone.has(b.id)) })
    : e));
  changedHere(scene.filter((e) => gone.has(e.id))); // where they were
  const visible = [...gone].filter((id) => !all.get(id)?.containerId);
  return { text: `${asked ? `Removed ${visible.join(", ")}.` : "Nothing removed."}${missing.length ? ` Not on the board: ${missing.join(", ")}.` : ""}` };
}

/** board_batch: several changes in one call, in order (each sees what the ones before made); a failed step does not stop
 *  the rest. As every agent change, it never moves the user's view - unless the user follows this agent: then the view
 *  goes once to all the batch changed (run() does it with `area`). */
const STEPS = { add: (s) => add(s), update: (s) => update(s), link: (s) => link(s),
  remove: (s) => remove({ ids: s.ids ?? s.item ?? s.id }) };
async function batch({ steps }) {
  const list = Array.isArray(steps) ? steps : [];
  if (!list.length) return { text: 'Nothing to do: give steps, e.g. [{"do": "update", "item": "c4", "text": "..."}].' };
  const out = [], boxes = [], ids = [];
  for (const [i, s] of list.entries()) {
    const op = String(s?.do ?? "").trim().toLowerCase(), fn = STEPS[op];
    area = null;
    let text;
    try { text = fn ? (await fn(s ?? {})).text : `unknown step '${s?.do ?? ""}' (add, update, link or remove)`; }
    catch (e) { text = `failed: ${e?.message ?? e}`; }
    if (area) { boxes.push(area.box); ids.push(...area.ids); }
    out.push(`${i + 1}. ${fn ? `${op}: ` : ""}${text}`);
  }
  area = boxes.length ? { ids, box: [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])),
    Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))] } : null;
  return { text: out.join("\n") };
}

// ---------- diagrams from Mermaid ----------

async function flow({ mermaid, title, frame, x, y }) {
  const def = String(mermaid ?? "").trim();
  if (!def) return { text: "Give the diagram as Mermaid text, e.g. \"flowchart TD\\n A[Start] --> B{Ok?}\"." };
  const { parseMermaidToExcalidraw } = await loadMermaid();
  let parsed;
  try { parsed = await parseMermaidToExcalidraw(def, { themeVariables: { fontSize: "18px" } }); }
  catch (e) { return { text: `The Mermaid text did not parse: ${e?.message ?? e}` }; }
  const sk = parsed.elements ?? [];
  if (!sk.length) return { text: "The Mermaid text gave an empty diagram." };
  for (const s of sk) { // the board's clean look: straight lines, the normal font
    s.roughness = 0;
    if (s.label) s.label.fontFamily = FONT;
    if (s.type === "text") s.fontFamily = FONT;
  }
  // short ids like the board's own (c4, d2, a7), arrows' ends renamed along
  const taken = takenIds(), specs = [], ids = new Map();
  for (const s of sk) {
    const kind = s.type === "rectangle" ? "card" : s.type;
    const id = newId(PREFIX[kind] ?? (kind === "line" ? "l" : "x"), taken);
    if (s.id) ids.set(s.id, id);
    s.id = id;
  }
  for (const s of sk) {
    for (const end of [s.start, s.end]) if (end?.id && ids.has(end.id)) end.id = ids.get(end.id);
    if (Array.isArray(s.children)) s.children = s.children.map((c) => ids.get(c) ?? c);
  }
  const els = convertToExcalidrawElements(sk, { regenerateIds: false });
  if (parsed.files) addFiles(Object.values(parsed.files));
  const block = bounds({ els, main: els[0], frame, x: num(x), y: num(y) });
  if (title && !frame) {
    specs.push({ id: newId("f", taken), name: String(title) });
    block.frame = specs[0].id;
    block.x = block.y = undefined;
    specs[0].x = num(x); specs[0].y = num(y);
  }
  const notes = placeAll([block], specs);
  const shapes = els.filter((e) => !e.containerId && e.type !== "arrow").length, arrows = els.filter((e) => e.type === "arrow").length;
  const where = specs.length ? ` in a new frame ${specs[0].id} ${quote(specs[0].name)}` : block.els[0].frameId ? ` in frame ${block.els[0].frameId}` : "";
  if (els.length === 1 && els[0].type === "image") // Mermaid's own drawing: this diagram does not convert to board items
    return { text: `This diagram came as a picture (${els[0].id}${where}, at ${r0(block.bx)},${r0(block.by)}), not as board items: ` +
      "only flowcharts without subgraphs, sequence and class diagrams convert. For groups use frames (title, or board_add frames)." };
  return { text: `Diagram placed${where} at ${r0(block.bx)},${r0(block.by)} size ${r0(block.w)}x${r0(block.h)}: ${shapes} shapes, ` +
    `${arrows} arrows (board_get lists their ids).${notes.length ? ` Note: ${notes.join("; ")}` : ""}` };
}

// ---------- explanations ----------

/** What an explanation's picture keeps with it: its point as the name, the text it was drawn from and at what width,
 *  whether it is a page (board_page), and where its words are (words.js; one string, so that copies of the item share it). */
const explained = (a) => ({ file: String(a.name ?? ""), explain: String(a.explain), drawn: a.drawn, ...(a.page ? { page: true } : {}), words: a.words });

/** board_explain, board_page: the panel drew the text (a.png), the picture goes on the board like any other and keeps its text;
 *  with an item it is drawn anew in that picture's place; an item without a text: its text is given. */
async function explain({ item, text, png, name, width, page, words, frame, x, y }) {
  const e = item != null && item !== "" ? resolve(mapOf(live()), item) : undefined;
  if (item != null && item !== "" && !e?.customData?.explain)
    return { text: `${item} is not a picture made by board_explain or board_page (board_get lists them).` };
  if (!png) return { text: `The text of ${e.id}:\n${e.customData.explain}`, width: e.customData.drawn };
  const url = URL.createObjectURL(new Blob([png], { type: "image/png" }));
  const made = { dataURL: url, contentId: await contentId(`${text}|${width}|${light}|${words}`), mimeType: "image/png", explain: text, name, drawn: width, page, words };
  try { // one the user made smaller or bigger stays so
    const res = e ? await update({ ...made, item: e.id, width: e.width * width / e.customData.drawn, x, y, frame })
      : await add({ items: [{ ...made, type: "image", width, x, y, frame }] });
    return { text: res.text, done: true };
  } finally { URL.revokeObjectURL(url); }
}

// ---------- pictures ----------

/** board_shot: the whole board, or items (item / id, or ids: just them - frames with their titles and what they hold,
 *  labels with their items - cropped to their bounds with a small margin). The item comes as `item`: the request's own
 *  "id" field is taken by the window's request number on the way here. */
async function shot({ item, id, ids }) {
  const scene = live();
  if (!scene.length) return { text: "The board is empty: nothing to picture." };
  let elements = scene, what = "the whole board", note = "", crop = false;
  const refs = [...(Array.isArray(ids) ? ids : ids != null ? [ids] : []), item ?? id].map((s) => String(s ?? "").trim()).filter(Boolean);
  if (refs.length) {
    const all = mapOf(scene), found = [], missing = [];
    for (const r of refs) { const e = resolve(all, r); if (!e) missing.push(r); else if (!found.includes(e)) found.push(e); }
    if (!found.length) return { text: `No item ${missing.map(quote).join(", ")} on the board (board_get lists them).` };
    if (missing.length) note = ` (not on the board: ${missing.join(", ")})`;
    // a frame is exported as an element with what it holds, not as Excalidraw's "exporting frame" (that one is cut
    // exactly to the frame's edge, without its title or a margin); what sticks out of a frame stays cut off by it
    const keep = new Set(found.map((e) => e.id));
    for (const x of scene) if (x.frameId && keep.has(x.frameId) && isFrame(all.get(x.frameId))) keep.add(x.id);
    for (const x of scene) if (x.containerId && keep.has(x.containerId)) keep.add(x.id);
    elements = scene.filter((x) => keep.has(x.id));
    what = found.map((e) => `${isFrame(e) ? "frame " : ""}${e.id}`).join(", ");
    crop = true;
  }
  const blob = await exportToBlob({
    elements, files: api.getFiles(), mimeType: "image/png", exportPadding: crop ? 16 : 24,
    appState: { exportBackground: true, viewBackgroundColor: plainBg(api.getAppState().viewBackgroundColor), exportWithDarkMode: !light },
    getDimensions: (w, hh) => { const s = Math.min(2, 2000 / Math.max(w, hh, 1)); return { width: Math.round(w * s), height: Math.round(hh * s), scale: s }; },
  });
  return { text: `A picture of ${what}${note}`, png: new Uint8Array(await blob.arrayBuffer()) };
}

/** What a reference names, for those who do not see the board (the participants of a workflow): whole pictures by their files, what
 *  is written on it all of it as text, and a picture of what shows only here - a frame, shapes, arrows, a cropped or turned picture. */
async function hand({ ids }) {
  const scene = live(), all = mapOf(scene), found = [], missing = [];
  for (const r of ids ?? []) { const e = resolve(all, r); if (!e) missing.push(String(r)); else if (!found.includes(e)) found.push(e); }
  if (missing.length || !found.length) return { hand: { missing } };
  const frames = new Set(found.filter(isFrame).map((f) => f.id)), files = api.getFiles();
  const items = [...found, ...scene.filter((e) => !e.containerId && frames.has(e.frameId) && !found.includes(e))];
  const whole = (e) => e.type === "image" && files[e.fileId] && !e.crop && !e.angle && !e.scale?.some((v) => v < 0);
  const said = items.flatMap((e) => {
    const text = e.customData?.explain ?? textOf(e, all), ends = e.type === "arrow" && (e.startBinding || e.endBinding) ? `${e.startBinding?.elementId ?? "(free end)"} -> ${e.endBinding?.elementId ?? "(free end)"}` : "";
    if (isFrame(e) || (!text.trim() && !ends)) return [];
    return [`## #${e.id}, ${kindOf(e)}${e.customData?.file ? ` "${e.customData.file}"` : ""}${ends ? `, ${ends}` : ""}\n\n${text.trim()}`.trim()];
  });
  const titles = found.filter((f) => isFrame(f) && f.name).map((f) => `# #${f.id}, frame "${f.name}"`);
  const drawn = found.filter((e) => !whole(e)), plain = drawn.length === 1 && !isFrame(drawn[0]) && ["text", "note", "card"].includes(kindOf(drawn[0])) && textOf(drawn[0], all).trim();
  const png = drawn.length && !plain ? (await shot({ ids: drawn.map((e) => e.id) })).png : undefined;
  return { hand: { pictures: items.filter(whole).map((e) => ({ id: e.id, file: e.fileId, mime: files[e.fileId].mimeType })), ...(said.length ? { text: [...titles, ...said].join("\n\n") + "\n" } : {}) }, ...(png ? { png } : {}) };
}

// ---------- the PDF ----------
// "Export as PDF" in the menu: the whole board as one SVG, its lines, shapes and texts as they are, in the colours of the
// screen. Pictures go by name (focus-picture:<id>:<type>, Focus has their files). In the place of a picture that Focus drew
// from a text (board_page, board_explain) stands <!--page id width height-->the picture<!--/page-->, and its text goes along: the
// panel lays it out there anew, so that in the PDF it is text.

const pdfIcon = () => h("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" },
  h("path", { d: "M14 3v5h5" }), h("path", { d: "M19 8v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7z" }), h("path", { d: "M9 13h6M9 17h4" }));

async function pdf() {
  const scene = live();
  if (!scene.length) return;
  const files = {}, pages = {};
  for (const [id, f] of Object.entries(api.getFiles())) files[id] = { ...f, dataURL: `focus-picture:${id}:${f.mimeType}` };
  const svg = await exportToSvg({ elements: scene, files, exportPadding: 24,
    appState: { exportBackground: true, viewBackgroundColor: plainBg(api.getAppState().viewBackgroundColor), exportWithDarkMode: false } });
  if (!light) darken(svg);
  for (const e of scene) {
    const c = e.customData;
    if (e.type !== "image" || !c?.explain || e.crop || e.scale?.some((v) => v < 0) || pages[e.fileId]) continue;
    pages[e.fileId] = { text: c.explain, page: !!c.page, width: c.drawn };
    for (const use of svg.querySelectorAll(`use[href="#image-${e.fileId}"]:not([transform])`)) {
      const g = document.createElementNS(svg.namespaceURI, "g");
      g.setAttribute("opacity", use.getAttribute("opacity") ?? "1");
      use.removeAttribute("opacity");
      use.replaceWith(g);
      g.append(document.createComment(`page ${e.fileId} ${use.getAttribute("width")} ${use.getAttribute("height")}`), use, document.createComment("/page"));
    }
  }
  post({ type: "pdf", paper: { svg: svg.outerHTML, width: svg.width.baseVal.value, height: svg.height.baseVal.value, pages } });
}

/** The colours of a dark board. On the screen Excalidraw turns them with a filter, invert(93%) hue-rotate(180deg); in a PDF a
 *  filter would make a picture of everything under it, so each colour is worked out here. */
function darken(svg) {
  const ink = document.createElement("canvas").getContext("2d"), known = new Map();
  const turned = (c) => {
    ink.fillStyle = c;
    const s = ink.fillStyle, rgba = s[0] === "#" ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) : s.match(/[\d.]+/g).map(Number);
    const [r, g, b] = rgba.map((v) => v / 255 * -.86 + .93), a = rgba[3] ?? 1;
    const out = [-.574 * r + 1.43 * g + .144 * b, .426 * r + .43 * g + .144 * b, .426 * r + 1.43 * g - .856 * b];
    return `rgba(${out.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(", ")}, ${a})`;
  };
  for (const name of ["fill", "stroke"]) {
    for (const el of svg.querySelectorAll(`[${name}]`)) {
      const c = el.getAttribute(name);
      if (c === "none" || c === "transparent" || /^(currentcolor|inherit)$/i.test(c) || !CSS.supports("color", c) || el.closest("mask")) continue;
      if (!known.has(c)) known.set(c, turned(c));
      el.setAttribute(name, known.get(c));
    }
  }
}

// ---------- the view ----------
// The view (scroll and zoom) is the user's. The agents' changes never move it, with one exception the user chooses: a
// click on an AI's oval in the panel's header makes the user follow that agent - the view goes to its last change,
// then to each next one (only as far as needed: no move when it is in view, a pan when it is partly in view, a zoom out
// only when it does not fit), and only that agent's board_view moves the view. Moving the view by hand ends following
// (the panel is told and drops the oval's ring), and so does a click on a reference in the chat, which is the user's own
// move (see "references"). With nobody followed, an agent's board_view moves the view. A move
// due while the user is drawing or typing on the board, or while the board is off the screen, waits until then.

/** The AIs' names by their ids, as the panel tells them ("members"). */
let names = {};
const nameOf = (agent) => names[agent] ?? agent;
const EDGE = { l: 24, r: 24, t: 72, b: 56 }; // screen px kept clear: the toolbar above, the zoom and undo buttons below
const GLIDE_MS = 450;
/** Each agent's last change on the board: its items' ids and where they were. */
const lastEdit = {};
/** What the running agent call changed (set by changedHere()). */
let area = null;
let followed = null;
/** The view as last set here: a scroll or zoom to anything else is the user's own. */
let viewSet = null;
let gliding = false, goal = null, glideFrame = 0, glideLate = 0, cacheHeld = false, later = null, laterTimer = 0;
let pressedAt = 0; // a pointer held down on the board: when it last moved (0: none)
for (const ev of ["pointerdown", "pointermove"]) window.addEventListener(ev, (e) => { pressedAt = e.buttons ? Date.now() : 0; }, true);
for (const ev of ["pointerup", "pointercancel"]) window.addEventListener(ev, () => { pressedAt = 0; }, true);
/** The user is drawing, dragging or typing on the board (a hold without a move for 10 s does not count). */
const busy = () => (pressedAt > 0 && Date.now() - pressedAt < 10000) || !!api?.getAppState().editingTextElement;
/** The Board is not on the screen (another tab, a hidden panel): its size is unknown, a move waits until it is back. */
const away = () => !innerWidth || !innerHeight;

/** The running agent call changed these elements (where they are now; removed ones where they were). */
function changedHere(els) {
  const list = els.filter(Boolean);
  if (list.length) area = { ids: list.map((e) => e.id), box: getCommonBounds(list) };
}
/** An agent's change is done: it is that agent's last one, and the view goes to it while the user follows the agent. */
function edited(agent, a) {
  lastEdit[agent] = a;
  if (followed === agent) moveTo(agent, () => aim(boxOf(a), "follow"));
}
/** Where a change's items are now (moved since, or gone: where they were). */
function boxOf(a) {
  const ids = new Set(a.ids), now = live().filter((e) => ids.has(e.id));
  return now.length ? getCommonBounds(now) : a.box;
}

/** The panel: the user follows this agent now (null: nobody). The view goes to its last change, if it made one. */
function follow(agent) {
  followed = typeof agent === "string" && agent ? agent : null;
  later = null;
  const last = followed && lastEdit[followed];
  if (last && api) moveTo(followed, () => aim(boxOf(last), "go"));
}

/** The view changed (Excalidraw tells every scroll and zoom): one not set here is the user's - it stops a glide, drops a
 *  move still waiting, and ends following. */
function viewChanged(sx, sy, zoom) {
  const v = viewSet;
  if (v && Math.abs(sx - v.x) < 0.01 && Math.abs(sy - v.y) < 0.01 && Math.abs(zoom.value - v.z) < 1e-6) return;
  viewSet = null;
  stopGlide();
  later = null;
  if (followed) { followed = null; post({ type: "unfollow" }); }
}

const clampZoom = (z) => Math.min(30, Math.max(0.03, z)); // as in vendor/excalidraw.js
/** The view as {x, y, z} (scrollX, scrollY, zoom) - during a glide, the one it ends at - and the screen's free part
 *  (without EDGE): w, h. */
function viewNow() {
  const st = api.getAppState();
  const v = gliding && goal ? goal : { x: st.scrollX, y: st.scrollY, z: st.zoom.value };
  return { ...v, w: Math.max(40, innerWidth - EDGE.l - EDGE.r), h: Math.max(40, innerHeight - EDGE.t - EDGE.b) };
}
/** The view with board point c in the middle of the free part at zoom z. */
function centred(c, z) {
  const { w, h } = viewNow();
  return { x: (EDGE.l + w / 2) / z - c[0], y: (EDGE.t + h / 2) / z - c[1], z };
}
/** The board point in the middle of the free part. */
function middle() {
  const { x, y, z, w, h } = viewNow();
  return [(EDGE.l + w / 2) / z - x, (EDGE.t + h / 2) / z - y];
}
/** The view that shows box [x1, y1, x2, y2], or null when the view can stay. "follow": no move when the box is in view,
 *  the least pan when it is partly in view, centred when it is out of view, zoomed out only when it does not fit, never
 *  zoomed in. "go": the same but centred, and a view zoomed out below 50% comes in to at most 100%. "fit": centred at the
 *  zoom that fits it, at most 100%. zoom: centred at that zoom. */
function aim(box, mode, zoom) {
  const { x, y, z, w, h } = viewNow();
  const [x1, y1, x2, y2] = box;
  const fit = clampZoom(Math.min(w / Math.max(1, x2 - x1), h / Math.max(1, y2 - y1)));
  const nz = zoom !== undefined ? clampZoom(zoom) : mode === "fit" ? Math.min(fit, 1)
    : fit < z ? fit : mode === "go" && z < 0.5 ? Math.min(fit, 1) : z;
  const v1 = EDGE.l / z - x, u1 = EDGE.t / z - y, v2 = v1 + w / z, u2 = u1 + h / z; // the free part in board px
  const inView = x1 >= v1 && y1 >= u1 && x2 <= v2 && y2 <= u2;
  if (zoom === undefined && mode !== "fit" && inView && nz === z) return null;
  if (mode === "follow" && nz === z && x2 > v1 && x1 < v2 && y2 > u1 && y1 < u2) { // partly in view: the least pan
    const dx = x1 < v1 ? v1 - x1 : x2 > v2 ? v2 - x2 : 0, dy = y1 < u1 ? u1 - y1 : y2 > u2 ? u2 - y2 : 0;
    return { x: x + dx, y: y + dy, z };
  }
  return centred([(x1 + x2) / 2, (y1 + y2) / 2], nz);
}
/** The view that lets a person read a picture made by board_explain or board_page: as wide as the screen's free part, at most 100%; one
 *  higher than that part is shown from its top. */
function reading([x1, y1, x2, y2]) {
  const { w, h } = viewNow(), z = clampZoom(Math.min(1, w / Math.max(1, x2 - x1)));
  const v = centred([(x1 + x2) / 2, (y1 + y2) / 2], z);
  return (y2 - y1) * z > h ? { ...v, y: EDGE.t / z - y1 } : v;
}

/** Moves the view for `agent` to what aimFn gives (worked out when it moves): now, or once the user lets go of the board;
 *  dropped when by then the user follows another agent or has moved the view. Returns the view it moves to now, "later",
 *  or null when the view stays. */
function moveTo(agent, aimFn) {
  clearInterval(laterTimer);
  laterTimer = 0;
  later = { agent, aimFn };
  const go = () => {
    const l = later;
    later = null;
    if (!l || (followed && followed !== l.agent)) return null;
    const to = l.aimFn();
    if (to) glide(to);
    return to;
  };
  if (!busy() && !away()) return go();
  laterTimer = setInterval(() => {
    if (busy() || away()) return;
    clearInterval(laterTimer);
    laterTimer = 0;
    go();
  }, 250);
  return "later";
}

/** A short smooth move to view `to` ({x, y, z}: scrollX, scrollY, zoom): the board point in the middle of the screen
 *  goes straight, the zoom changes evenly. A board that gets no frames (hidden) is put there at once a moment later. */
function glide(to) {
  stopGlide();
  const st = api.getAppState(), W = innerWidth / 2, H = innerHeight / 2, z0 = st.zoom.value, z1 = to.z;
  if (Math.abs(st.scrollX - to.x) < 0.5 && Math.abs(st.scrollY - to.y) < 0.5 && Math.abs(z0 - z1) < 1e-4) return;
  const c0 = [W / z0 - st.scrollX, H / z0 - st.scrollY], c1 = [W / z1 - to.x, H / z1 - to.y];
  const put = (v, hold) => {
    viewSet = v;
    api.updateScene({ appState: { scrollX: v.x, scrollY: v.y, zoom: { value: v.z }, shouldCacheIgnoreZoom: hold } });
  };
  const end = () => { stopGlide(); put({ ...to }, false); };
  let t0 = 0; // the first frame's time (a frame's time can be a little before the call that asked for it)
  const step = (now) => {
    t0 ||= now;
    const k = Math.min(1, Math.max(0, (now - t0) / GLIDE_MS)), e = 1 - (1 - k) ** 3;
    if (k >= 1) return end();
    const z = z0 * (z1 / z0) ** e, cx = c0[0] + (c1[0] - c0[0]) * e, cy = c0[1] + (c1[1] - c0[1]) * e;
    glideFrame = requestAnimationFrame(step);
    put({ x: W / z - cx, y: H / z - cy, z }, cacheHeld);
  };
  goal = to;
  gliding = true;
  cacheHeld = z0 !== z1; // elements are not redrawn for every zoom step on the way
  glideFrame = requestAnimationFrame(step);
  glideLate = setTimeout(end, GLIDE_MS + 600);
}
function stopGlide() {
  cancelAnimationFrame(glideFrame);
  clearTimeout(glideLate);
  glideFrame = glideLate = 0;
  gliding = false;
  if (cacheHeld) { cacheHeld = false; api.updateScene({ appState: { shouldCacheIgnoreZoom: false } }); }
}

/** board_view: an agent moves the user's view - to items, a point, a zoom, or the whole board. */
function view({ ids, x, y, zoom }, agent) {
  if (followed && followed !== agent) {
    return { text: `The view was not moved: the user is following ${nameOf(followed)}'s changes on the board (its name is ` +
      `selected), and only ${nameOf(followed)} moves the view meanwhile. Say in the chat what to look at instead.` };
  }
  const z = num(zoom), px = num(x), py = num(y);
  if (z !== undefined && !(z > 0)) return { text: "zoom must be above 0 (1 = 100%)." };
  const refs = (Array.isArray(ids) ? ids : ids != null ? [ids] : []).map((s) => String(s ?? "").trim()).filter(Boolean);
  let aimFn, what, note = "";
  if (refs.length) {
    const all = mapOf(live()), found = [], missing = [];
    for (const r of refs) { const e = resolve(all, r); if (e && !found.includes(e)) found.push(e); else if (!e) missing.push(r); }
    if (!found.length) return { text: `No item ${missing.map(quote).join(", ")} on the board (board_get lists them).` };
    const keep = new Set(found.map((e) => e.id));
    aimFn = () => {
      const els = live().filter((e) => keep.has(e.id));
      if (z === undefined && els.length === 1 && els[0].customData?.explain) return reading(getCommonBounds(els));
      return els.length ? aim(getCommonBounds(els), "go", z) : null;
    };
    what = found.map((e) => e.id).join(", ");
    if (missing.length) note = ` Not on the board: ${missing.join(", ")}.`;
  } else if (px !== undefined || py !== undefined) {
    aimFn = () => { const m = middle(); return centred([px ?? m[0], py ?? m[1]], clampZoom(z ?? viewNow().z)); };
    what = `the point ${r0(px ?? middle()[0])},${r0(py ?? middle()[1])}`;
  } else if (z !== undefined) {
    aimFn = () => centred(middle(), clampZoom(z));
    what = "the same place";
  } else {
    if (!live().length) return { text: "The board is empty: nothing to show." };
    aimFn = () => aim(getCommonBounds(live()), "fit");
    what = "the whole board";
  }
  const to = moveTo(agent, aimFn);
  const text = to === "later" ? (away() ? `The Board is not on the user's screen right now: the view goes to ${what} when it is.`
    : `The user is drawing on the board right now: the view goes to ${what} as soon as they let go.`)
    : !to ? `${what}: already in the user's view, it stays as it is.`
    : `The user's view now shows ${what} at zoom ${Math.round(to.z * 100)}%.`;
  return { text: text + note };
}

// ---------- references: the user points the chat at board items ----------
// The right-click menu's first item ("Reference in message", its label from Focus with init) puts a reference to what
// was clicked into the chat's input: the clicked item, or all of the selection when the click is on it (Excalidraw
// selects what is right-clicked); on an empty spot inside a frame, that frame. The panel writes the reference's text
// ([board: image «cat.png» #i7]); the agents look at those ids with board_shot or board_get. A click on a reference in
// the chat brings its items into view here (show).

let refLabel = "Reference in message", copyLabel = "Copy the selected text";
/** Where the last right-click was, in board px. */
let menuAt = null;
window.addEventListener("contextmenu", (e) => {
  if (!api) return;
  const p = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, api.getAppState());
  menuAt = [p.x, p.y];
}, true);
/** The innermost frame at board point p, or undefined. */
function frameAt(p) {
  if (!p) return undefined;
  return live().filter((f) => isFrame(f) && p[0] >= f.x && p[0] <= f.x + f.width && p[1] >= f.y && p[1] <= f.y + f.height)
    .sort((a, b) => a.width * a.height - b.width * b.height)[0];
}
/** Focus's items of the right-click menu (excalidraw.js asks, see the top): "element" - the selection (before it, the words
 *  selected on a picture), "canvas" - the frame under the click, if any. An action Excalidraw runs as its own; false: nothing for Excalidraw to change. */
window.focusMenu = (type) => {
  if (!api) return [];
  const item = (ids) => ({ name: "focusReference", focusLabel: refLabel, perform: (_els, st) => { refer(ids(st)); return false; } });
  if (type === "element") return [
    ...(words?.text() ? [{ name: "focusCopyWords", focusLabel: copyLabel, perform: () => { document.execCommand("copy"); return false; } }] : []),
    item((st) => Object.keys(st.selectedElementIds ?? {}).filter((id) => st.selectedElementIds[id]))];
  const f = frameAt(menuAt);
  return f ? [item(() => [f.id])] : [];
};

/** The right-click menu keeps only these of Excalidraw's items (excalidraw.js hands its lists here, see the top; the
 *  shortcuts all stay): a short menu of everyday moves, nothing that leaves the board or changes how it looks. */
const MENU_KEEP = {
  element: new Set(["focusCopyWords", "focusReference", "copy", "paste", "copyAsPng", "duplicateSelection", "deleteSelectedElements",
    "bringToFront", "sendToBack", "group", "ungroup", "toggleElementLock"]),
  canvas: new Set(["focusReference", "paste", "selectAll", "unlockAllElements"]), // the last one only when something is locked
};
window.focusMenuTrim = (list, type) => {
  const keep = MENU_KEEP[type] ?? MENU_KEEP.element, out = [];
  for (const x of list) {
    if (typeof x === "string") { if (out.length && typeof out.at(-1) !== "string") out.push(x); } // a separator, once
    else if (x && keep.has(x.name)) out.push(x);
  }
  if (typeof out.at(-1) === "string") out.pop();
  return out;
};

/** Tells the panel what to reference: each item's id, kind, text (its label, a frame's title, a picture's file name)
 *  and the title of the frame it is in. A label stands for its item; what a referenced frame holds goes with the frame.
 *  Frames first, then pictures, then the rest, each in the board's order. */
function refer(ids) {
  const scene = live(), all = mapOf(scene), want = new Set(ids), list = [];
  for (const x of scene) {
    if (!want.has(x.id)) continue;
    const e = x.containerId ? all.get(x.containerId) ?? x : x;
    if (!list.includes(e)) list.push(e);
  }
  const frames = new Set(list.filter(isFrame).map((f) => f.id));
  const rank = (e) => (isFrame(e) ? 0 : e.type === "image" ? 1 : 2);
  const items = list.filter((e) => !frames.has(e.frameId)).sort((a, b) => rank(a) - rank(b));
  if (!items.length) return;
  post({ type: "ref", items: items.map((e) => {
    const fr = e.frameId && all.get(e.frameId);
    return { id: e.id, kind: kindOf(e), text: textOf(e, all) || e.customData?.file || "", frame: fr ? textOf(fr, all) : "" };
  }) });
}

/** The panel's chat knows which items are on the board (a reference to removed ones says so). */
function postIds() {
  idsTimer = 0;
  if (!api) return;
  const all = live();
  post({ type: "ids", ids: all.filter((e) => !e.containerId).map((e) => e.id),
    pictures: all.reduce((s, e) => s + (e.type === "image" ? e.width * e.height : 0), 0) }); // how much of the board they cover: what it takes in memory
}

/** A reference clicked in the chat: the user's own move - following ends, the view goes to those items (as board_view
 *  does: only as far as needed) and they are selected, to be seen among the rest. */
async function show(ids) {
  await loaded;
  const all = mapOf(live()), keep = new Set();
  for (const r of Array.isArray(ids) ? ids : []) { const e = resolve(all, r); if (e) keep.add(e.id); }
  if (!keep.size) return;
  if (followed) { followed = null; post({ type: "unfollow" }); }
  moveTo(null, () => {
    const els = live().filter((e) => keep.has(e.id));
    if (!els.length) return null;
    api.updateScene({ appState: { selectedElementIds: Object.fromEntries(els.map((e) => [e.id, true])), selectedGroupIds: {} } });
    return aim(getCommonBounds(els), "go");
  });
}

const TOOLS = { get, add, link, update, remove, flow, explain, shot, view, batch, hand };
