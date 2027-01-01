// The Result frame with several windows: pages or files side by side, or two of them under a curtain. The mouse, the wheel and the keys
// go to all of them at once, whichever window they are over, and all draw their frames by one clock (window.js): the same thing in five
// stages turns as one, two scenes are flown through together.
// A page may say exactly where its camera is: window.focusView = { get: () => state, set: (state) => {} }; then the others are put
// there instead of being given the same moves.

const list = await (await fetch("list.json")).json(), t = list.texts;
const root = document.getElementById("windows"), bar = document.getElementById("bar");
const GAP = 6, IDLE_MS = 15_000;

const wins = list.windows.map((w, i) => {
  const el = document.createElement("section"), frame = document.createElement("iframe"), tag = document.createElement("div"), big = document.createElement("button"), wait = document.createElement("div");
  el.className = "win";
  tag.className = "tag";
  const n = document.createElement("b");
  n.textContent = i + 1;
  tag.append(n, w.label);
  tag.title = w.label;
  big.className = "big";
  big.title = t.big;
  big.innerHTML = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 1H1v4M9 1h4v4M5 13H1V9M9 13h4V9"/></svg>';
  wait.className = "wait";
  wait.textContent = t.wait;
  frame.title = w.label;
  frame.allow = "autoplay; fullscreen; gamepad";
  el.append(frame, tag, big, wait);
  return { i, w, el, frame, wait, api: undefined, page: undefined, base: 0, ready: false };
});
const byPage = (page) => wins.find((x) => x.page === page);

// ---------- what the pages ask for ----------

let lead = wins[0], together = true;
window.focusWindows = {
  /** A page came up in its window (again, when it was loaded anew). */
  join(page, api) {
    const x = wins.find((o) => o.frame.contentWindow === page);
    if (!x) return;
    Object.assign(x, { page, api, base: api.now() - clock, ready: false });
    api.density(density);
    page.addEventListener("load", () => { x.ready = true; x.wait.classList.add("gone"); listen(x); });
  },
  leads: (page) => byPage(page) === lead || !together,
};

// ---------- one clock ----------

let clock = 0, last = performance.now(), moved = last, state = "";
function tick(now) {
  requestAnimationFrame(tick);
  const quiet = now - moved > IDLE_MS;
  if (quiet && now - last < 31) return; // nobody touches it: every other frame is enough
  clock += Math.min(100, now - last); // (a frame that was held up is not made up for)
  last = now;
  const order = [lead, ...shown().filter((x) => x !== lead)];
  for (const x of order) {
    if (!x.api || !shown().includes(x)) continue;
    if (x !== lead && together) follow(x);
    x.api.frame(x.base + clock);
    if (x === lead) { const v = viewOf(x); try { state = v ? JSON.stringify(v.get()) ?? "" : ""; } catch { state = ""; } }
  }
}
const viewOf = (x) => { const v = x.page?.focusView; return v && typeof v.get === "function" && typeof v.set === "function" ? v : undefined; };
function follow(x) {
  if (!state || x.at === state) return;
  const v = viewOf(x);
  if (!v) return;
  x.at = state;
  try { v.set(JSON.parse(state)); } catch (e) { console.error(e); }
}

// ---------- the same moves for all ----------

const MOUSE = ["pointerdown", "pointermove", "pointerup", "pointercancel", "mousedown", "mousemove", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "wheel"];
const KEYS = ["keydown", "keyup"];
const others = () => (together ? shown().filter((x) => x !== lead && x.ready) : []);

function listen(x) {
  const page = x.page, doc = page.document;
  for (const type of MOUSE) page.addEventListener(type, (e) => { if (e.isTrusted) { take(x); mouse(e); } }, { capture: true, passive: true });
  for (const type of KEYS) page.addEventListener(type, (e) => { if (e.isTrusted) { take(x); keys(e); } }, { capture: true });
  for (const type of ["input", "change"]) doc.addEventListener(type, (e) => { if (e.isTrusted && x === lead) field(e); }, true);
  doc.addEventListener("scroll", (e) => { if (x === lead) scrolled(e.target); }, { capture: true, passive: true });
  doc.addEventListener("pointerlockchange", (e) => { if (e.isTrusted && x === lead && !doc.pointerLockElement) for (const o of others()) o.api.unlock(); });
  page.addEventListener("blur", () => { if (x === lead) letGo(); });
}
/** The window under the hand leads. */
function take(x) {
  moved = performance.now();
  if (lead === x) return;
  letGo();
  lead = x;
  for (const o of wins) { o.el.classList.toggle("on", o === x); o.at = undefined; }
}

const down = new Map(); // keys held now: code -> the event
/** Keys held when the hand goes away are let go everywhere, or a flight would never end. */
function letGo() {
  for (const e of down.values()) for (const o of others()) key(o, "keyup", e);
  down.clear();
}
function keys(e) {
  if (e.type === "keydown") down.set(e.code, e); else down.delete(e.code);
  for (const o of others()) if (!viewOf(o)) key(o, e.type, e);
}
function key(o, type, e) {
  const { key: k, code, location, ctrlKey, shiftKey, altKey, metaKey, repeat, keyCode } = e, doc = o.page.document;
  const c = new o.page.KeyboardEvent(type, { key: k, code, location, ctrlKey, shiftKey, altKey, metaKey, repeat, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true });
  (doc.activeElement ?? doc.body ?? doc).dispatchEvent(c);
}

function mouse(e) {
  for (const o of others()) {
    // one that is told where its camera is needs the presses of the page's own buttons only
    if (viewOf(o) && !/click/.test(e.type)) continue;
    const page = o.page, doc = page.document, held = e.pointerId !== undefined ? o.api.held.get(e.pointerId) : [...o.api.held.values()][0];
    const to = held ?? (e.buttons || /up$/.test(e.type) ? o.pressed : undefined) ?? doc.elementFromPoint(e.clientX, e.clientY) ?? doc.documentElement;
    if (/down$/.test(e.type)) o.pressed = to; else if (/up$|cancel$/.test(e.type)) setTimeout(() => { o.pressed = undefined; });
    const C = page[e.constructor.name] ?? page.MouseEvent, init = { bubbles: e.bubbles, cancelable: true, composed: true, view: page, detail: e.detail };
    for (const k of ["screenX", "screenY", "clientX", "clientY", "ctrlKey", "shiftKey", "altKey", "metaKey", "button", "buttons", "movementX", "movementY", "pointerId", "width", "height", "pressure",
      "tiltX", "tiltY", "twist", "pointerType", "isPrimary", "deltaX", "deltaY", "deltaZ", "deltaMode"]) if (e[k] !== undefined) init[k] = e[k];
    to.dispatchEvent(new C(e.type, init));
  }
}

/** The place of an element in its page, to find the same one in another. */
function wayTo(el) {
  const way = [];
  for (let at = el; at?.parentElement; at = at.parentElement) way.unshift([at.tagName, [...at.parentElement.children].indexOf(at)]);
  return way;
}
function same(o, way) {
  let at = o.page.document.documentElement;
  for (const [tag, i] of way) { at = at?.children[i]; if (at?.tagName !== tag) return undefined; }
  return at;
}
function field(e) {
  const way = wayTo(e.target);
  for (const o of others()) {
    const el = same(o, way);
    if (!el) continue;
    if ("checked" in el) el.checked = e.target.checked;
    if ("value" in el && el.type !== "file") el.value = e.target.value;
    el.dispatchEvent(new o.page.Event(e.type, { bubbles: true }));
  }
}
function scrolled(target) {
  const whole = target.nodeType === 9, from = whole ? target.scrollingElement : target, way = whole ? undefined : wayTo(from);
  if (!from) return;
  const part = (v, all, seen) => (all > seen ? v / (all - seen) : 0);
  const x = part(from.scrollLeft, from.scrollWidth, from.clientWidth), y = part(from.scrollTop, from.scrollHeight, from.clientHeight);
  for (const o of others()) {
    const el = whole ? o.page.document.scrollingElement : same(o, way);
    if (!el) continue;
    // of one height: the same place; of another: the same share of the way
    el.scrollLeft = el.scrollWidth === from.scrollWidth ? from.scrollLeft : x * (el.scrollWidth - el.clientWidth);
    el.scrollTop = el.scrollHeight === from.scrollHeight ? from.scrollTop : y * (el.scrollHeight - el.clientHeight);
  }
}

// ---------- how they stand ----------

let on = new Set(wins.map((x) => x.i)), mode = "side", whole = -1, cut = 0.5, pair = [0, Math.min(1, wins.length - 1)], density = 1;
const shown = () => (whole >= 0 ? [wins[whole]] : mode === "cut" ? pair.map((i) => wins[i]) : wins.filter((x) => on.has(x.i)));
const cutEl = document.createElement("div");
cutEl.id = "cut";

/** So many columns that the windows come out largest and nearest to a screen's shape. */
function columns(n, w, h) {
  let best = 1, most = 0;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c), cw = (w - GAP * (c - 1)) / c, ch = (h - GAP * (r - 1)) / r, size = Math.min(cw / 1.2, ch) * (n % c ? 0.97 : 1);
    if (size > most) { most = size; best = c; }
  }
  return best;
}
function place() {
  const W = root.clientWidth, H = root.clientHeight, now = shown(), c = mode === "cut" && whole < 0 ? 1 : columns(now.length, W, H), rows = mode === "cut" && whole < 0 ? 1 : Math.ceil(now.length / c);
  const w = Math.floor((W - GAP * (c - 1)) / c), h = Math.floor((H - GAP * (rows - 1)) / rows), curtain = mode === "cut" && whole < 0;
  for (const x of wins) {
    const k = now.indexOf(x);
    x.el.hidden = k < 0;
    x.el.style.display = k < 0 ? "none" : "";
    if (k < 0) continue;
    const row = Math.floor(k / c), inRow = row === rows - 1 ? now.length - row * c : c; // (a short last row stands in the middle)
    const at = curtain ? [0, 0] : [Math.round((W - inRow * (w + GAP) + GAP) / 2) + (k % c) * (w + GAP), row * (h + GAP)];
    Object.assign(x.el.style, { left: `${at[0]}px`, top: `${at[1]}px`, width: `${curtain ? W : w}px`, height: `${curtain ? H : h}px`, zIndex: curtain ? String(k + 1) : "" });
    x.el.classList.toggle("over", curtain && k === 1);
    x.el.classList.toggle("under", curtain && k === 0);
  }
  cutEl.style.display = curtain ? "" : "none";
  slide();
  if (!now.includes(lead)) lead = now[0];
  draw();
}
function slide() {
  const x = Math.round(cut * root.clientWidth);
  cutEl.style.left = `${x}px`;
  root.style.setProperty("--x", `${x}px`);
}
cutEl.addEventListener("pointerdown", (e) => { cutEl.setPointerCapture(e.pointerId); moved = performance.now(); });
cutEl.addEventListener("pointermove", (e) => {
  if (!cutEl.hasPointerCapture(e.pointerId)) return;
  moved = performance.now();
  cut = Math.min(1, Math.max(0, (e.clientX - root.getBoundingClientRect().left) / root.clientWidth));
  slide();
});

const btn = (text, tip, is, fn) => { const b = document.createElement("button"); b.textContent = text; if (tip) b.title = tip; b.classList.toggle("on", !!is); b.addEventListener("click", () => { fn(); place(); lead.page?.focus(); }); return b; }; // (the keys go on to the windows)
const group = (...l) => { const g = document.createElement("div"); g.className = "group"; g.append(...l); return g; };
const space = () => { const s = document.createElement("span"); s.className = "sp"; return s; };
function draw() {
  if (wins.length < 2) { bar.style.display = "none"; return; }
  bar.replaceChildren(
    group(btn(t.side, t.sideTip, mode === "side", () => { mode = "side"; whole = -1; }), btn(t.cut, t.cutTip, mode === "cut", () => { mode = "cut"; whole = -1; })),
    group(...wins.map((x) => btn(root.clientWidth < 700 ? `${x.i + 1}` : `${x.i + 1} · ${x.w.label}`, x.w.label, whole < 0 ? shown().includes(x) : whole === x.i, () => {
      if (whole >= 0) { whole = whole === x.i ? -1 : x.i; return; }
      if (mode === "cut") { if (!pair.includes(x.i)) pair = [pair[1], x.i].sort((a, b) => a - b); return; }
      if (on.has(x.i) && on.size > 1) on.delete(x.i); else on.add(x.i);
    }))),
    space(),
    btn(t.together, t.togetherTip, together, () => { together = !together; if (!together) letGo(); }),
    btn(`${t.sharp} ${Math.round(density * 100)}%`, t.sharpTip, density < 1, () => { density = density === 1 ? 0.75 : density === 0.75 ? 0.5 : 1; for (const x of wins) x.api?.density(density); }),
  );
}
for (const x of wins) x.el.querySelector(".big").addEventListener("click", () => { whole = whole === x.i ? -1 : x.i; place(); });

root.append(...wins.map((x) => x.el), cutEl);
new ResizeObserver(place).observe(root);
place();
wins.forEach((x, i) => setTimeout(() => { x.frame.src = x.w.src; }, i * 150)); // (several heavy scenes do not begin in one moment)
for (const x of wins) x.frame.addEventListener("load", () => { if (!x.api || x.api && !x.ready) { x.wait.classList.add("gone"); } }); // a page of another address: shown, not led
requestAnimationFrame(tick);
