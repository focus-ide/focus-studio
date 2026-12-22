// View harness: mounts views/<id>/view.js with a sample graph, a skin and a fake studio (see views/VIEWS.md).
// Query: ?view=change-map-3d&sample=medium&skin=skin-9&update=1&lang=en. shot.js waits for window.harnessDone.
import { samples, changed } from './samples.js';

const q = new URLSearchParams(location.search);
const viewId = q.get('view') || 'change-map-3d';
const sampleName = q.get('sample') || 'medium';
const skin = q.get('skin') || '';
const lang = q.get('lang') || 'en';
const ROOT = new URL('../../', location.href); // repo root
const host = window.harnessHost; // preload of shot.js (node fs + git); absent in a plain browser

async function text(rel, rev) {
  if (host) return host.readFile(rel, rev); // rejects when the file is not there
  const r = await fetch(new URL(rel, ROOT));
  if (!r.ok) throw new Error(`${rel}: ${r.status}`);
  return r.text();
}

function loadCss(href) {
  return new Promise((res) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    l.onload = l.onerror = () => res();
    document.head.appendChild(l);
  });
}

// UI strings like the app's t(): {name} substitutions, plural forms "a|b|c" by vars.n.
let strings = {};
const rules = new Intl.PluralRules(lang);
function t(key, vars) {
  let s = strings[key] ?? key;
  if (s.includes('|') && vars && typeof vars.n === 'number') {
    const forms = s.split('|'), cat = rules.select(vars.n);
    const idx = forms.length >= 3 ? ({ one: 0, few: 1, many: 2, other: 2 })[cat] ?? 2 : cat === 'one' ? 0 : 1;
    s = forms[Math.min(idx, forms.length - 1)];
  }
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

// The variables the app hands to views that cannot inherit CSS (app/src/window/skins.ts THEME_COLORS / THEME_RAW).
const THEME = ['--bg', '--text', '--text-dim', '--text-mute', '--accent', '--accent-2', '--accent-text', '--view-bg-solid', '--view-text',
  '--view-title', '--view-sub', '--view-line', '--view-code-bg', '--card-bg', '--card-border', '--view-bg', '--view-head-bg', '--font-ui', '--font-mono'];

const log = (...a) => console.log('[studio]', ...a);
let viewState;
const studio = {
  select: (id) => log('select', id),
  open: (file, line) => log('open', file, line),
  ask: (s) => log('ask', s),
  readFile: (file, rev) => text(file, rev),
  async readBytes(file, rev) {
    if (!host) return { error: 'no host' };
    try { return { data: await host.readBytes(file, rev) }; } catch { return { missing: true }; }
  },
  theme() {
    const cs = getComputedStyle(document.getElementById('frame'));
    return Object.fromEntries(THEME.map((n) => [n, cs.getPropertyValue(n).trim()]));
  },
  t,
  // No server here: a scene may answer code questions (ghost cards) by setting window.harnessCodeQuery(what, args).
  codeQuery: (what, args) => (window.harnessCodeQuery ? Promise.resolve(window.harnessCodeQuery(what, args)) : Promise.resolve({ kind: 'none', reason: 'no server' })),
  viewState: () => viewState,
  saveViewState: (s) => { viewState = s; },
  // ?variant=<id>, else the first of view.json "variants" (read in main)
  variant: () => q.get('variant') || variants[0] || undefined,
};
let variants = [];

async function main() {
  if (skin) {
    document.documentElement.dataset.skin = skin;
    await loadCss(new URL(`app/skins/${skin}/skin.css`, ROOT).href);
  }
  try { strings = JSON.parse(await text(`app/i18n/${lang}.json`)); } catch (e) { console.error('i18n:', e.message); }
  // The view's own strings.json wins over app/i18n, English fills keys missing in the language (as in the app).
  try {
    const own = JSON.parse(await text(`views/${viewId}/strings.json`));
    strings = { ...strings, ...(own.en || {}), ...(own[lang] || {}) };
  } catch { /* no strings.json */ }
  try {
    const meta = JSON.parse(await text(`views/${viewId}/view.json`));
    variants = Array.isArray(meta.variants) ? meta.variants.map((x) => x.id) : [];
    if (variants.length) console.log(`[harness] variant ${studio.variant()} (of ${variants.join(', ')})`);
  } catch { /* no view.json */ }
  const make = samples[sampleName];
  if (!make) throw new Error(`no sample "${sampleName}" (have: ${Object.keys(samples).join(', ')})`);
  const graph = make();
  const mod = await import(new URL(`views/${viewId}/view.js`, ROOT).href);
  const t0 = performance.now();
  const inst = mod.render(document.getElementById('mount'), graph, studio);
  console.log(`[harness] render ${viewId} / ${sampleName}: ${(performance.now() - t0).toFixed(0)} ms, ${graph.nodes.filter((n) => n.kind === 'change').length} changes`);
  for (const m of ['update', 'destroy']) if (typeof inst?.[m] !== 'function') console.error(`[harness] the view has no ${m}()`);
  window.harnessView = inst;
  if (q.get('update')) {
    await new Promise((r) => setTimeout(r, 400));
    const t1 = performance.now();
    inst.update(changed(graph));
    console.log(`[harness] update: ${(performance.now() - t1).toFixed(0)} ms`);
  }
  // ?scene=<name>: tools/view-harness/scenes/<name>.js plays a state for the shot (clicks, hover, wheel as DOM
  // events through its helpers), so views carry no debug hooks. It gets the query for its own parameters.
  const scene = q.get('scene');
  if (scene) {
    await new Promise((r) => setTimeout(r, 150));
    const s = await import(new URL(`tools/view-harness/scenes/${scene}.js`, ROOT).href);
    await s.run({ el: document.getElementById('mount'), view: inst, graph, studio, q, act });
    console.log(`[harness] scene ${scene} played`);
  }
}

/** Mouse helpers for scenes: act.click(target), act.hover(target), act.wheel(target, dy), act.key(key, opts).
 *  target = an element, a CSS selector inside the mount, or {x, y} in client pixels. */
const act = {
  at(target) {
    if (target && typeof target.x === 'number') return { el: document.elementFromPoint(target.x, target.y), x: target.x, y: target.y };
    const el = typeof target === 'string' ? document.getElementById('mount').querySelector(target) : target;
    if (!el) throw new Error(`scene: nothing at ${target}`);
    const b = el.getBoundingClientRect();
    return { el, x: b.left + b.width / 2, y: b.top + b.height / 2 };
  },
  fire(type, target, extra = {}) {
    const { el, x, y } = act.at(target);
    const Ev = type.startsWith('pointer') ? PointerEvent : type === 'wheel' ? WheelEvent : MouseEvent;
    el.dispatchEvent(new Ev(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true, ...extra }));
    return el;
  },
  hover(target) { for (const t of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove']) act.fire(t, target); },
  click(target, extra = {}) {
    act.hover(target);
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) act.fire(t, target, { button: 0, ...extra });
  },
  dblclick(target) { act.click(target); act.click(target, { detail: 2 }); act.fire('dblclick', target, { detail: 2 }); },
  wheel(target, deltaY) { act.fire('wheel', target, { deltaY }); },
  key(key, opts = {}) { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...opts })); },
  wait(ms) { return new Promise((r) => setTimeout(r, ms)); },
};

main()
  .catch((e) => console.error('[harness] ' + (e && e.stack || e)))
  .finally(() => { window.harnessDone = true; });
