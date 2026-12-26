// Speed check of the change map on a big review sheet: 54 code edits in 12 modules (this repo's own files, so the
// cards load real text) + 22 assets (two piles and singles), every card on the map (card limit raised), the skin's
// window picture under the map. The scene only builds the state; window.perf runs the steps and counts the frames:
//   perf.frames(ms)  - requestAnimationFrame intervals for ms;
//   perf.expand(i)   - click the title of the i-th code card on screen, then frames for 2 s;
//   perf.zoom(dy, n) - n wheel ticks of dy at the middle of the map (40 ms apart), then frames for 2 s;
//   perf.empty()     - click an empty spot (the expanded card shrinks back), then frames for 2 s.
// A CDP driver (tracing) calls these through Runtime.evaluate; ?limit=<n> sets the card limit.

const MODULES = {
  'app/src/window': ['chatPane', 'filesPanel', 'frames', 'mapFrame', 'members', 'settings', 'skins', 'tabPage', 'tabs', 'updateStrip', 'youtube'],
  server: ['ChangeMap', 'ChangeMapCards', 'ChangeMapGroups', 'ChangeTools', 'CodeIndex', 'CodeTools', 'CsprojLoader', 'GhostCode', 'GitSync', 'WhereUsed'],
  'views/change-map-3d': ['view-impl', 'view'],
  'views/shared': ['field', 'model-view'],
  'views/canvas': ['canvas-view', 'sandbox', 'view'],
  'views/ring': ['common', 'icicle', 'layout', 'sunburst', 'view'],
  'views/columns': ['model', 'style', 'view'],
  'views/table-lens': ['data', 'view'],
  'views/archipelago': ['countries', 'layout', 'relief', 'view'],
  'views/metro': ['layout', 'view'],
  'views/fabric': ['fabric-layout', 'view'],
  'views/xray': ['view'],
  'views/ripples': ['view'],
};
const extOf = (dir) => (dir === 'app/src/window' ? 'ts' : dir === 'server' ? 'cs' : 'js');

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function sheet() {
  const r = rng(5), nodes = [], edges = [], changes = [];
  for (const [dir, files] of Object.entries(MODULES)) {
    const m = 'm:' + dir;
    nodes.push({ id: m, kind: 'module', label: dir });
    for (const f of files) {
      const file = `${dir}/${f}.${extOf(dir)}`, k = 'k:' + file;
      nodes.push({ id: k, kind: 'class', label: f, parent: m, file, line: 1 });
      const hunks = [];
      let at = 3 + Math.floor(r() * 30);
      for (let i = 0, n = 1 + Math.floor(r() * 3); i < n; i++) {
        hunks.push({ at, add: 1 + Math.floor(r() * 6), del: r() < 0.6 ? '    old line ' + i + ';\n    another old line;' : '' });
        at += 20 + Math.floor(r() * 60);
      }
      const c = { id: 'c:' + file, kind: 'change', label: f + '.Run', parent: k, file, line: hunks[0].at, why: 'Imports and the setup block reworked', hunks, fileState: 'modified' };
      nodes.push(c);
      changes.push(c);
    }
  }
  // assets: 12 pictures of one folder and 6 of another make two piles, 4 more stand alone
  const asset = (file) => nodes.push({ id: 'c:' + file, kind: 'change', label: file.split('/').pop(), parent: null, file, binary: true, hunks: [], fileState: 'modified' });
  for (let i = 0; i < 12; i++) asset(`art/ui/icon-${i}.png`);
  for (let i = 0; i < 6; i++) asset(`art/bg/back-${i}.jpg`);
  for (const f of ['art/sound/click.wav', 'art/models/crate.fbx', 'art/fonts/title.ttf', 'data/levels.json.bin']) asset(f);
  for (let i = 0; i < 30; i++) {
    const a = changes[Math.floor(r() * changes.length)], b = changes[Math.floor(r() * changes.length)];
    if (a !== b) edges.push({ from: a.id, to: b.id, kind: ['calls', 'field', 'event', 'inspector'][i % 4] });
  }
  return { title: 'Review', subtitle: 'speed check', nodes, edges, marks: [] };
}

export async function run({ el, view, studio, q, act }) {
  const frame = document.getElementById('frame');
  const skin = document.documentElement.dataset.skin;
  if (skin) frame.style.background = `url(../../app/skins/${skin}/bg.jpg) center / cover no-repeat, var(--bg)`;
  view.destroy();
  studio.mapCardLimit = +q.get('limit') || 100;
  window.harnessView = globalThis.FocusChangeMap3D.render(el, sheet(), studio);
  await act.wait(1500);                                   // first cards load their code

  const stage = el.querySelector('.lcm-stage');
  const frames = (ms) => new Promise((res) => {
    const ts = [], t0 = performance.now();
    const f = (t) => { ts.push(t); if (t - t0 < ms) requestAnimationFrame(f); else res(stats(ts)); };
    requestAnimationFrame(f);
  });
  const stats = (ts) => {
    const iv = ts.slice(1).map((t, i) => t - ts[i]);
    const s = iv.slice().sort((a, b) => a - b);
    return { frames: iv.length, mean: +(iv.reduce((a, b) => a + b, 0) / (iv.length || 1)).toFixed(1), p90: +(s[Math.floor(s.length * 0.9)] || 0).toFixed(1), max: +(s[s.length - 1] || 0).toFixed(1) };
  };
  const onScreen = () => {
    const sb = stage.getBoundingClientRect();
    return [...el.querySelectorAll('.lcm-card')].filter((c) => {
      const b = c.getBoundingClientRect();
      return c.style.display !== 'none' && b.left > sb.left + 40 && b.right < sb.right - 260 && b.top > sb.top + 80 && b.bottom < sb.bottom - 40;
    });
  };
  window.perf = {
    frames,
    cards: () => onScreen().length,
    async expand(i = 0) {
      const list = onScreen(), c = list[Math.min(i, list.length - 1)];
      if (!c) return { error: 'no card on screen' };
      act.click(c.querySelector('.lcm-ct'));
      return { card: c.dataset.id, ...(await frames(2000)) };
    },
    async zoom(dy = -120, n = 6) {
      const b = stage.getBoundingClientRect(), at = { x: b.left + b.width * 0.45, y: b.top + b.height * 0.5 };
      const done = frames(2000);
      for (let i = 0; i < n; i++) { act.wheel(at, dy); await act.wait(40); }
      return done;
    },
    async empty() {
      const b = stage.getBoundingClientRect();
      act.click({ x: b.left + 8, y: b.bottom - 8 });
      return frames(2000);
    },
  };
}
