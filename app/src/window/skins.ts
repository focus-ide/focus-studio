// Skins: app/skins/<id>/skin.json (name = string key, order, optional preview and texture files) + skin.css.
// A skin.css only sets variables (and a few decorative rules) under [data-skin="<id>"]; every page carries the skin of
// its tab's project, the window (tab bar, dialogs) carries the skin of the active tab.

import { t, lang } from "./i18n.js";

// User skins (<userData>/skins, id "user-<folder>") come after the built-ins with their CSS as text (cssText); main sends
// a new list when their files change, and initSkins is called again with it.

export interface SkinInfo {
  id: string; name: string | Record<string, string>; order: number; css: string; cssText?: string; preview?: string; user?: boolean;
  /** Dark words on light ground: what the skin does not set itself (the chat, the colours of code, the board) turns light. */
  light?: boolean;
  textures: { window?: string; panel?: string; pattern?: string };
}

export const DEFAULT_SKIN = "focus";
let skins: SkinInfo[] = [];
const cssEls = new Map<string, HTMLLinkElement | HTMLStyleElement>(); // skin id -> its stylesheet
let texEl: HTMLStyleElement | undefined, glassEl: HTMLStyleElement | undefined;
const sheet = (el: HTMLStyleElement | undefined, text: string) => {
  if (!el) { el = document.createElement("style"); document.head.appendChild(el); }
  el.textContent = text;
  return el;
};

/** Load every skin's CSS once (switching is then instant) and the texture variables of skins that have pictures.
 *  Called again with a new list: only the skins whose CSS changed are reloaded, removed ones are dropped. */
export function initSkins(list: SkinInfo[]): Promise<void> {
  const prev = new Map(skins.map((s) => [s.id, JSON.stringify(s)]));
  skins = list ?? [];
  for (const [id, el] of cssEls) {
    const s = skins.find((x) => x.id === id);
    const same = s && (s.cssText !== undefined ? el instanceof HTMLStyleElement && el.textContent === s.cssText
      : el instanceof HTMLLinkElement && el.getAttribute("href") === s.css);
    if (!same) { el.remove(); cssEls.delete(id); }
  }
  for (const [id, json] of prev) if (json !== JSON.stringify(skins.find((s) => s.id === id))) dropBackdrops(id);
  const loads = skins.filter((s) => !cssEls.has(s.id)).map((s) => new Promise<void>((resolve) => {
    if (s.cssText !== undefined) {
      const st = document.createElement("style");
      st.textContent = s.cssText;
      document.head.appendChild(st);
      cssEls.set(s.id, st);
      resolve();
      return;
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = s.css;
    link.onload = link.onerror = () => resolve();
    document.head.appendChild(link);
    cssEls.set(s.id, link);
  }));
  const tex = skins.map((s) => {
    const v: string[] = [];
    // A picture under the panels: darkened (--tex-shade) and blurred under the cards (--tex-blur) so text stays readable.
    // (The blurred copy under the cards is a still image made once - applyBackdrop below.)
    if (s.textures.window) v.push(`--tex-window: url("${s.textures.window}") center / cover no-repeat;`,
      "--tex-scrim: linear-gradient(var(--tex-shade), var(--tex-shade));");
    if (s.textures.panel) v.push(`--tex-panel: url("${s.textures.panel}") center / cover no-repeat;`);
    if (s.textures.pattern) v.push(`--tex-pattern: url("${s.textures.pattern}") repeat;`);
    return v.length ? `[data-skin="${s.id}"] { ${v.join(" ")} }` : "";
  }).filter(Boolean);
  texEl = sheet(texEl, tex.join("\n"));
  return Promise.all(loads).then(() => glassVars());
}

// ---------- backdrop: the blurred window picture under the cards, made once ----------
// backdrop-filter on the cards blurred the picture anew in every frame as soon as anything moved in the window (Claude's
// spinner, the running bar, the map): up to half of the GPU. The cards get the same blurred picture as a still image,
// fixed to the window like the page's own picture (app/static/styles/page.css: var(--card-backdrop) under each card).

const backdrops = new Map<string, Promise<string | undefined>>(); // "skin|WxH" -> blob URL
const loadImg = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
  const i = new Image();
  i.onload = () => ok(i);
  i.onerror = () => fail(new Error(`cannot load ${src}`));
  i.src = src;
});

/** The page's background (styles/page.css .page: picture center / cover, the shade over it, the pattern on top), blurred by
 *  the skin's --tex-blur. Drawn at a third of the size: blurred, it stretches back without a visible difference. */
async function buildBackdrop(s: SkinInfo, w: number, h: number): Promise<string | undefined> {
  const el = probe(s.id);
  const blur = parseFloat(getComputedStyle(el).getPropertyValue("--tex-blur")) || 10;
  const k = 1 / 3;
  const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k)), pad = Math.ceil(blur * k * 3);
  const [pic, pat] = await Promise.all([loadImg(s.textures.window!),
    s.textures.pattern ? loadImg(s.textures.pattern).catch(() => undefined) : Promise.resolve(undefined)]);
  const c = document.createElement("canvas");
  c.width = cw + 2 * pad; c.height = ch + 2 * pad;
  const x = c.getContext("2d")!;
  x.fillStyle = colorVar(el, "--bg");
  x.fillRect(0, 0, c.width, c.height);
  const cover = (W: number, H: number, ox: number, oy: number) => {
    const sc = Math.max(W / pic.naturalWidth, H / pic.naturalHeight), pw = pic.naturalWidth * sc, ph = pic.naturalHeight * sc;
    x.drawImage(pic, ox + (W - pw) / 2, oy + (H - ph) / 2, pw, ph);
  };
  cover(c.width, c.height, 0, 0); // the margin the blur reaches into: near enough
  cover(cw, ch, pad, pad);        // the page itself: exactly as CSS places it
  x.fillStyle = colorVar(el, "--tex-shade");
  x.fillRect(0, 0, c.width, c.height);
  if (pat) {
    const f = x.createPattern(pat, "repeat");
    if (f) { f.setTransform(new DOMMatrix([k, 0, 0, k, pad, pad])); x.fillStyle = f; x.fillRect(0, 0, c.width, c.height); }
  }
  const o = document.createElement("canvas");
  o.width = cw; o.height = ch;
  const ox = o.getContext("2d")!;
  ox.filter = `blur(${blur * k}px)`;
  ox.drawImage(c, -pad, -pad);
  const blob = await new Promise<Blob | null>((r) => o.toBlob(r));
  return blob ? URL.createObjectURL(blob) : undefined;
}

function backdropOf(s: SkinInfo, w: number, h: number): Promise<string | undefined> {
  const key = `${s.id}|${w}x${h}`;
  let p = backdrops.get(key);
  if (!p) {
    p = buildBackdrop(s, w, h).catch((e) => { console.error(e); return undefined; });
    backdrops.set(key, p);
    // keep the two newest sizes of a skin (the window was resized): older images are dropped
    const mine = [...backdrops.keys()].filter((k2) => k2.startsWith(`${s.id}|`));
    for (const old of mine.slice(0, -2)) { void backdrops.get(old)?.then((u) => u && URL.revokeObjectURL(u)); backdrops.delete(old); }
  }
  return p;
}

/** A skin changed on disk: its blurred pictures are made anew. */
function dropBackdrops(id: string) {
  for (const k of [...backdrops.keys()]) {
    if (!k.startsWith(`${id}|`)) continue;
    void backdrops.get(k)?.then((u) => u && URL.revokeObjectURL(u));
    backdrops.delete(k);
  }
}

/** Puts the blurred picture of the page's skin under its cards; skins without a picture: none. Two forms:
 *  --card-backdrop is the layer itself (a whole background), --card-backdrop-layer is ", <layer>" to end a list of
 *  layers - absent, the list keeps its plain fill color last, as CSS wants. Call when a page is made, changes skin,
 *  or the window is resized. */
export function applyBackdrop(page: HTMLElement, id: string) {
  const s = skins.find((x) => x.id === id);
  const r = page.getBoundingClientRect();
  const w = Math.round(r.width), h = Math.round(r.height);
  const clear = () => { page.style.removeProperty("--card-backdrop"); page.style.removeProperty("--card-backdrop-layer"); };
  if (!s?.textures.window || w < 2 || h < 2) { clear(); return; }
  void backdropOf(s, w, h).then((url) => {
    if (page.dataset.skin !== id) return; // the skin changed meanwhile
    if (!url) { clear(); return; }
    const layer = `url("${url}") ${Math.round(r.left)}px ${Math.round(r.top)}px / ${w}px ${h}px no-repeat fixed`;
    page.style.setProperty("--card-backdrop", layer);
    page.style.setProperty("--card-backdrop-layer", `, ${layer}`);
  });
}

// ---------- glass: the git cards and the map let the window picture through as much as the terminal does ----------

/** The last layer of a multi-layer background value (its base: under stars, glows and textures). */
function lastLayer(v: string): string {
  let depth = 0, start = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] === "(") depth++;
    else if (v[i] === ")") depth--;
    else if (v[i] === "," && depth === 0) start = i + 1;
  }
  return v.slice(start);
}

/** Mean alpha of the colors written in a background layer (1 when it names none). */
function layerAlpha(layer: string): number {
  const colors = layer.match(/rgba?\([^()]*\)|#[0-9a-f]{3,8}\b|\btransparent\b/gi) ?? [];
  return colors.length ? colors.reduce((s, c) => s + rgba(c)[3], 0) / colors.length : 1;
}

const clamp01 = (x: number) => +Math.min(1, Math.max(0, x)).toFixed(3);

/** How much more than the terminal the board lets through: its drawings are few and large. */
const BOARD_CLEARER = 1.27;

/** For skins with a window picture: opacities of the fills of the git cards (--glass-card), of the map card under the
 *  map (--glass-under) and of the map's own backdrop (--glass-view; views/change-map-3d), so that each lets the
 *  blurred picture through like the terminal (its --term-bg alpha). When the map backdrop alone is clearer than the
 *  terminal, part of the card fill stays under it. --glass-board is the board's own background (static/board/board.js). */
function glassVars() {
  const rules = skins.filter((s) => s.textures.window).map((s) => {
    const p = probe(s.id), cs = getComputedStyle(p);
    const term = rgba(colorVar(p, "--term-bg"))[3];
    const card = layerAlpha(lastLayer(cs.getPropertyValue("--card-fill")));
    const view = layerAlpha(lastLayer(cs.getPropertyValue("--view-bg")));
    if (!(card > 0) || !(view > 0)) return "";
    const under = (1 - (1 - term) / Math.max(1 - view, 1e-3)) / card;
    const board = 1 - (1 - term) * BOARD_CLEARER / Math.max(1 - clamp01(under) * card, 1e-3);
    return `[data-skin="${s.id}"] { --glass-board: ${clamp01(board)}; --glass-card: ${clamp01(term / card)}; --glass-under: ${clamp01(under)}; --glass-view: ${clamp01(term / view)}; }`;
  }).filter(Boolean);
  glassEl = sheet(glassEl, rules.join("\n"));
}

/** Puts a skin on an element: its variables, and what every light skin shares (styles/light.css). */
export function wear(el: HTMLElement, id: string) {
  el.dataset.skin = id;
  el.toggleAttribute("data-light", !!skins.find((s) => s.id === id)?.light);
}
export const skinList = () => skins;
export const resolveSkin = (id?: string) => (id && skins.some((s) => s.id === id) ? id : DEFAULT_SKIN);
/** Built-in names are i18n keys; a user skin's name is a plain string or { ru, en }. */
export function skinName(id: string): string {
  const n = skins.find((s) => s.id === id)?.name ?? id;
  if (typeof n === "string") return t(n);
  return n[lang()] ?? n.en ?? Object.values(n)[0] ?? id;
}

// ---------- reading skin values ----------

const probes = new Map<string, HTMLElement>();
function probe(id: string): HTMLElement {
  let p = probes.get(id);
  if (!p) {
    p = document.createElement("div");
    p.className = "skin-probe";
    wear(p, id);
    document.body.appendChild(p);
    probes.set(id, p);
  }
  return p;
}

const px = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
px.canvas.width = px.canvas.height = 1;
/** Any CSS color (incl. color-mix) -> [r, g, b, a 0..1]. */
export function rgba(css: string): [number, number, number, number] {
  px.clearRect(0, 0, 1, 1);
  px.fillStyle = "#000";
  px.fillStyle = css || "transparent";
  px.fillRect(0, 0, 1, 1);
  const d = px.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2], d[3] / 255];
}
const toCss = ([r, g, b, a]: number[]) => `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`;

/** A color variable as the element sees it, resolved to rgba() (xterm and the canvas need plain colors). */
function colorVar(el: Element, name: string): string {
  const tmp = document.createElement("i");
  tmp.style.cssText = `display:none;color:var(${name})`;
  el.appendChild(tmp);
  const c = getComputedStyle(tmp).color;
  tmp.remove();
  return toCss(rgba(c));
}

/** Accent of a skin (tab marker). */
export function skinAccent(id: string): string { return colorVar(probe(id), "--accent"); }

const ANSI = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
/** Terminal colors of the skin the element wears. The background is the card's color with zero alpha: the card shows
 *  through, while xterm's minimum contrast is still measured against the right color. A skin may set the ANSI palette
 *  (--term-red, --term-bright-red, ...), e.g. a light skin. */
export function terminalTheme(el: Element) {
  const [r, g, b] = rgba(colorVar(el, "--term-bg"));
  const theme: Record<string, string> = {
    background: `rgba(${r}, ${g}, ${b}, 0)`, foreground: colorVar(el, "--term-fg"), cursor: colorVar(el, "--term-cursor"),
    cursorAccent: `rgb(${r}, ${g}, ${b})`, selectionBackground: colorVar(el, "--term-sel"),
  };
  const cs = getComputedStyle(el);
  for (const n of ANSI) {
    for (const [key, v] of [[n, `--term-${n}`], ["bright" + n[0].toUpperCase() + n.slice(1), `--term-bright-${n}`]]) {
      if (cs.getPropertyValue(v).trim()) theme[key] = colorVar(el, v);
    }
  }
  return theme;
}

/** Variables handed to views that cannot inherit them (the canvas iframe). Colors are resolved; the rest as written. */
const THEME_COLORS = ["--bg", "--text", "--text-dim", "--text-mute", "--accent", "--accent-2", "--accent-text", "--view-bg-solid", "--view-text",
  "--view-title", "--view-sub", "--view-line", "--view-code-bg", "--card-bg", "--card-border"];
const THEME_RAW = ["--view-bg", "--view-head-bg", "--font-ui", "--font-mono"];
export function themeOf(el: Element): Record<string, string> {
  const cs = getComputedStyle(el);
  const out: Record<string, string> = {};
  for (const n of THEME_COLORS) out[n] = colorVar(el, n);
  for (const n of THEME_RAW) out[n] = cs.getPropertyValue(n).trim();
  return out;
}

// ---------- preview and chooser ----------

/** Small preview: the skin's picture (its preview, else its own window background in miniature) with a strip of its
 *  main colors along the bottom edge — the primary button, the accent, the accent text, the active card. */
export function skinSwatch(id: string): HTMLElement {
  const s = skins.find((x) => x.id === id);
  const w = document.createElement("span");
  w.className = "skin-sw";
  wear(w, id);
  if (s?.preview) {
    const img = document.createElement("img");
    img.src = s.preview;
    img.alt = "";
    w.appendChild(img);
  } else {
    const art = document.createElement("i");
    art.className = "sw-art";
    w.appendChild(art);
  }
  const bar = document.createElement("span");
  bar.className = "sw-bar";
  for (let k = 1; k <= 4; k++) { const c = document.createElement("i"); c.className = `sw-c${k}`; bar.appendChild(c); }
  w.appendChild(bar);
  return w;
}

let menuEl: HTMLElement | undefined;
function closeMenu() { menuEl?.remove(); menuEl = undefined; document.querySelector(".skin-btn.open")?.classList.remove("open"); }

/** Drop-down with previews; "" = the default skin. */
export function skinPicker(current: string | undefined, onPick: (id: string) => void): HTMLElement {
  let value = resolveSkin(current);
  const btn = document.createElement("button");
  btn.className = "skin-btn";
  btn.title = t("skin.choose");
  const draw = () => {
    const name = document.createElement("span");
    name.textContent = skinName(value);
    btn.replaceChildren(skinSwatch(value), name);
  };
  draw();
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const was = btn.classList.contains("open");
    closeMenu();
    if (was) return;
    btn.classList.add("open");
    const menu = buildMenu(value, (id) => { value = id; draw(); onPick(id); });
    // Under the button, kept inside the window.
    const r = btn.getBoundingClientRect(), mh = menu.offsetHeight, mw = menu.offsetWidth;
    menu.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw)) + "px";
    menu.style.top = (r.bottom + 4 + mh > window.innerHeight - 8 ? Math.max(8, r.top - 4 - mh) : r.bottom + 4) + "px";
  });
  return btn;
}

/** The skins as tiles in three columns, the name above the picture (shown at once; the caller places it). Picking the
 *  current one only closes it. */
function buildMenu(value: string, onPick: (id: string) => void): HTMLElement {
  const menu = document.createElement("div");
  menu.className = "skin-menu";
  const api = (window as any).focusApi;
  void api?.skinsRescan?.(); // a user skin edited meanwhile comes with a new list (main: skins-changed)
  let userLine = false;
  for (const s of skins) {
    if (s.user && !userLine) { // a line across the grid above the user's own skins
      userLine = true;
      const sep = document.createElement("div");
      sep.className = "skin-menu-sep";
      menu.appendChild(sep);
    }
    const it = document.createElement("button");
    it.className = "skin-tile";
    if (s.id === value) it.classList.add("on");
    const name = document.createElement("span");
    name.textContent = skinName(s.id);
    it.title = name.textContent;
    it.append(name, skinSwatch(s.id));
    it.addEventListener("click", (ev) => {
      ev.stopPropagation();
      closeMenu();
      if (s.id !== value) onPick(s.id);
    });
    menu.appendChild(it);
  }
  // The user's own skins live in a folder of their own (SKINS.md next to the built-in skins tells how to make one).
  const open = document.createElement("button");
  open.className = "skin-folder";
  open.textContent = t("skin.openFolder");
  open.title = t("skin.openFolderTip");
  open.addEventListener("click", (ev) => { ev.stopPropagation(); closeMenu(); void api?.skinsOpenFolder?.(); });
  menu.appendChild(open);
  menu.addEventListener("mousedown", (ev) => ev.stopPropagation());
  document.body.appendChild(menu);
  menuEl = menu;
  return menu;
}

/** The same list at a point (right click on a tab: the skin of its project). */
export function skinMenuAt(x: number, y: number, current: string | undefined, title: string, onPick: (id: string) => void) {
  closeMenu();
  const menu = buildMenu(resolveSkin(current), onPick);
  const head = document.createElement("div");
  head.className = "skin-menu-title";
  head.textContent = title;
  menu.prepend(head);
  const mh = menu.offsetHeight, mw = menu.offsetWidth;
  menu.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, x)) + "px";
  menu.style.top = Math.max(8, Math.min(window.innerHeight - mh - 8, y)) + "px";
}
document.addEventListener("mousedown", () => closeMenu());
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menuEl) { e.stopPropagation(); closeMenu(); } }, true);

/** Settings -> Projects tells the open tabs when a project's skin changes. */
let onChanged: ((tabSkins: Record<string, string>) => void) | undefined;
export function onTabSkins(cb: (tabSkins: Record<string, string>) => void) { onChanged = cb; }
export function tabSkinsChanged(map: Record<string, string>) { onChanged?.(map); }

// ---------- contrast self-check (--screenshot) ----------

const lum = ([r, g, b]: number[]) => {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
/** Background under an element: its own and its ancestors' backgrounds composed; a gradient counts as the average of its
 *  colors, pictures are ignored. */
function backOf(el: Element): number[] {
  const chain: string[][] = [];
  for (let e: Element | null = el; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    const layers = [cs.backgroundColor];
    // Each gradient layer (bottom one first) as the mean of its stops.
    const grads = cs.backgroundImage.split(/,\s*(?=(?:repeating-)?(?:linear|radial|conic)-gradient|url\()/).reverse();
    for (const g of grads) {
      if (!/^(?:repeating-)?linear-gradient\(/.test(g.trim())) continue; // radial ones are glows and rivets, not fills
      const stops = (g.match(/(?:rgba?|color)\([^()]*\)/g) ?? []).map(rgba);
      if (!stops.length) continue;
      const a = stops.reduce((x, c) => x + c[3], 0) / stops.length;
      const m = [0, 1, 2].map((i) => (a ? stops.reduce((x, c) => x + c[i] * c[3], 0) / stops.length / a : 0));
      layers.push(`rgba(${m[0]}, ${m[1]}, ${m[2]}, ${a})`);
    }
    chain.push(layers);
  }
  px.clearRect(0, 0, 1, 1);
  px.fillStyle = "#000";
  px.fillRect(0, 0, 1, 1);
  for (const layers of chain.reverse()) for (const c of layers) { px.fillStyle = c; px.fillRect(0, 0, 1, 1); }
  return Array.from(px.getImageData(0, 0, 1, 1).data.slice(0, 3));
}
export function contrastReport(root: ParentNode, items: [string, string][]): string {
  const out: string[] = [];
  for (const [label, sel] of items) {
    const el = root.querySelector(sel);
    if (!el) continue;
    const back = backOf(el);
    const [r, g, b, a] = rgba(getComputedStyle(el).color);
    const fg = [r * a + back[0] * (1 - a), g * a + back[1] * (1 - a), b * a + back[2] * (1 - a)];
    const l1 = lum(fg), l2 = lum(back);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    out.push(`${label} ${ratio.toFixed(1)}${ratio < 4.5 ? "!" : ""}`);
  }
  return out.join(", ");
}
