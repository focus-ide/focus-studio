// Sample "changes" graphs for the view harness (format: views/change-map-3d/FORMAT.md).
// Built from this repo's own files: real paths and line counts, so studio.readFile returns real text and hunks land on it.
// Deterministic (seeded): the same sample is the same graph on every run.

// [file, lines in the file, class/method label, why]
const REAL = [
  ['app/src/window/mapFrame.ts', 334, 'MapFrame.layoutSwitcher', 'The switcher keeps the main view and the last used ones as buttons, the rest go to a menu'],
  ['app/src/window/mapFrame.ts', 334, 'MapFrame.showView', 'Showing a view with the graph it already has does not call update: its state survives'],
  ['app/src/main/window/views.ts', 50, 'listViews', 'Change map first, then the other changes views by name'],
  ['app/src/window/filesPanel.ts', 669, 'FilesPanel.reveal', 'A click on a file asks the active view first, then opens the diff window'],
  ['app/src/main/git/git.ts', 731, 'rangeDiff', 'Hunks of a commit range come in the at/add/del format of the map'],
  ['app/src/window/skins.ts', 441, 'themeOf', 'Views in iframes get the resolved skin colors'],
  ['app/src/window/settings.ts', 198, 'generalPage', 'A row for the card limit of big maps'],
  ['app/src/window/chatPane.ts', 739, 'ChatPane.insert', 'The "?" of a card puts the question into the input, not sent'],
  ['app/src/main/projects/accounts.ts', 518, 'Accounts.switchTo', 'Switching the account keeps the tabs of the other one'],
  ['app/src/window/updateStrip.ts', 52, 'updateStrip', 'The strip shows the update state without a timer at rest'],
  ['app/src/window/youtube.ts', 417, 'MiniPlayer.frame', 'The mini-player frame lives in the git column'],
  ['app/src/window/projectsDialog.ts', 257, 'ProjectsDialog.open', 'Recent projects first'],
  ['app/src/window/repoDialogs.ts', 162, 'RepoDialogs.clone', 'Clone into the work folder from the settings'],
  ['app/src/main/core/updater.ts', 169, 'freshen', 'A newer version found after the download is fetched first'],
  ['app/src/preload.ts', 189, 'api.readBytes', 'File bytes for asset previews'],
  ['app/src/window/i18n.ts', 38, 't', 'Plural forms by vars.n'],
  ['app/src/window/loading.ts', 27, 'addLoader', 'The loading ring is turned by the compositor only'],
  ['app/src/main/window/ytGuard.ts', 28, 'guard', 'Only youtube.com frames are allowed'],
  ['app/static/styles/base.css', 140, '.views', 'Switcher buttons shrink with an ellipsis in a narrow panel'],
  ['views/change-map-3d/view-impl.js', 4014, 'render', 'update draws only the difference; unchanged cards keep their scroll'],
  ['views/change-map-3d/mesh-pair.js', 292, 'meshPair', 'FBX preview is loaded on the first mesh only'],
  ['views/canvas/sandbox.js', 543, 'draw', 'The canvas redraws only on new data'],
  ['views/canvas/canvas-view.js', 154, 'render', 'The iframe gets the skin through studio.theme()'],
  ['server/CodeIndex.cs', 1409, 'CodeIndex.Build', 'Index classes of partial files once'],
  ['server/ChangeMap.cs', 561, 'ChangeMap.Snapshot', 'Groups are part of the sheet and survive a restart'],
  ['server/ChangeMapCards.cs', 421, 'ChangeMapCards.Merge', 'Changes of one file make one card'],
  ['server/CsprojLoader.cs', 297, 'CsprojLoader.Load', 'Skip generated files'],
  ['server/WhereUsed.cs', 272, 'WhereUsed.Find', 'Scenes and prefabs that hold the script'],
  ['server/CodeTools.cs', 275, 'CodeTools.ShowCode', 'map_show_code puts a Code card with a range'],
  ['server/GitSync.cs', 461, 'GitSync.Poll', 'Poll git only when the folder changed'],
  ['server/ChangeMapGroups.cs', 237, 'ChangeMapGroups.Add', 'Nesting only area/namespace over gameobject/prefab/scene'],
  ['server/UiHub.cs', 245, 'UiHub.Broadcast', 'One message per sheet change'],
  ['server/ChangeTools.cs', 358, 'ChangeTools.Why', 'The why line of a change'],
  ['server/Program.cs', 169, 'Program.Main', 'Port from the command line'],
  ['server/LayerTools.cs', 229, 'LayerTools.Group', 'map_group by meaning'],
  ['server/IndexCache.cs', 103, 'IndexCache.Load', 'Cache the index between runs'],
  ['server/CanvasTools.cs', 85, 'CanvasTools.Show', 'Diagram for the canvas view'],
  ['server/ChangeMaps.cs', 98, 'ChangeMaps.Get', 'One sheet per tab'],
  ['server/GraphTools.cs', 58, 'GraphTools.Show', 'Explicit diagram switches the panel'],
  ['server/ThinCopy.cs', 62, 'ThinCopy.Create', 'Thin copy into the work folder'],
  ['app/scripts/i18n-check.js', 70, 'check', 'Both languages have the same keys'],
  ['app/scripts/set-exe-icon.ps1', 124, 'Set-ExeIcon', 'Icon of the packed exe'],
  ['tools/release.ps1', 83, 'Publish', 'Release notes from the changelog'],
  ['app/skins/skin-9/skin.css', 101, '[data-skin="skin-9"]', 'Cyan rims for the view cards'],
  ['app/skins/photo-jellyfish/skin.css', 102, '[data-skin="photo-jellyfish"]', 'Photo skin: colors picked from its picture'],
  ['app/skins/style-5/skin.css', 120, '[data-skin="style-5"]', 'Panel glass'],
];

// Plausible names for the large sample beyond the real files (readFile fails for them: views fall back to snippet).
const FOLDERS = ['app/src/panels', 'app/src/dialogs', 'server/Tools', 'server/Index', 'server/Git', 'views/shared', 'app/src/net', 'server/Export'];
const WORDS = ['Branch', 'Commit', 'Sheet', 'Card', 'Group', 'Hunk', 'Layer', 'Port', 'Skin', 'Tab', 'Diff', 'Index', 'Scene', 'Prefab', 'Token', 'Cache', 'Queue', 'Watch'];
const KINDS = ['Panel', 'Tools', 'Store', 'Loader', 'View', 'Sync', 'Map', 'Hub'];
const WHY = ['Keep the state when the tab is hidden', 'Do not redraw at rest', 'One message per change instead of three',
  'Read the file only when the card is visible', 'Handle an empty sheet', 'Paths compared without case and slashes',
  'Retry once after a timeout', 'Skip generated files', 'Group by folder when Claude gave no groups', 'Show the deleted text'];

const MARKS = [
  { name: 'UI', color: '#5aa9ff', title: 'interface' },
  { name: 'GPU', color: '#36d97f', title: 'rendering' },
  { name: 'Risk', color: '#ff7a45', title: 'needs a look' },
];

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const ext = (f) => (f.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
const dir = (f) => f.slice(0, f.lastIndexOf('/')) || '.';
const base = (f) => f.slice(f.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');

function delLines(r, e) {
  const n = 1 + Math.floor(r() * 3);
  const out = [];
  for (let i = 0; i < n; i++) out.push(e === 'cs' ? `        var old${i} = Legacy.Read(path);` : e === 'css' ? `  --old-${i}: #333;` : `    const old${i} = legacy(${i});`);
  return out.join('\n');
}

function hunksFor(r, lines, e) {
  const n = 1 + Math.floor(r() * 3), out = [];
  let at = 5 + Math.floor(r() * Math.max(1, (lines - 40) / n));
  for (let i = 0; i < n && at < lines - 10; i++) {
    const add = Math.floor(r() * 7) + (r() < 0.2 ? 0 : 1);
    out.push({ at, add, del: r() < 0.5 ? delLines(r, e) : '' });
    at += add + 15 + Math.floor(r() * Math.max(10, (lines - at) / (n - i)));
  }
  return out.length ? out : [{ at: 1, add: Math.min(3, lines), del: '' }];
}

/** Builds a sheet: modules (folders) > classes > changes, plus groups, edges and marks. */
function build({ seed, count, groups: wantGroups, extras }) {
  const r = rng(seed);
  const nodes = [], edges = [], changes = [];
  const mods = new Map(), classes = new Map();
  const mod = (f) => {
    const d = dir(f);
    if (!mods.has(d)) { mods.set(d, 'm:' + d); nodes.push({ id: 'm:' + d, kind: 'module', label: d }); }
    return mods.get(d);
  };
  const cls = (f) => {
    if (!classes.has(f)) { const id = 'k:' + f; classes.set(f, id); nodes.push({ id, kind: 'class', label: base(f), parent: mod(f), file: f, line: 1 }); }
    return classes.get(f);
  };
  const add = (file, lines, label, why, more = {}) => {
    const id = 'c:' + file + (changes.some((c) => c.file === file) ? '#' + changes.length : '');
    const hunks = more.hunks || hunksFor(r, lines, ext(file));
    const n = { id, kind: 'change', label, parent: cls(file), file, line: hunks[0]?.at || 1, why, hunks, ...more };
    if (r() < 0.35) n.marks = [MARKS[Math.floor(r() * MARKS.length)].name];
    nodes.push(n);
    changes.push(n);
    return n;
  };

  // Real files first, then plausible ones (new files with a snippet) until the count is reached.
  for (const [file, lines, label, why] of REAL) {
    if (changes.length >= count) break;
    add(file, lines, label, why, { fileState: 'modified' });
  }
  for (let i = 0; changes.length < count; i++) {
    const folder = FOLDERS[i % FOLDERS.length], name = WORDS[(i * 7) % WORDS.length] + KINDS[(i * 3) % KINDS.length] + (i >= 64 ? i : '');
    const e = folder.startsWith('server') ? 'cs' : 'ts';
    const file = `${folder}/${name}.${e}`;
    const text = e === 'cs' ? [`public sealed class ${name}`, '{', `    public void Run() => Log.Info("${name}");`, '}'] : [`export class ${name} {`, `  run() { log("${name}"); }`, '}'];
    add(file, text.length, `${name}.Run`, WHY[i % WHY.length], {
      fileState: i % 5 === 0 ? 'added' : 'untracked', hunks: [{ at: 1, add: text.length, del: '' }],
      snippet: text.map((t, k) => ({ n: k + 1, op: '+', text: t })),
    });
  }
  if (extras) extras(add, changes, nodes);

  // Groups: the first ones nested (area/namespace over gameobject), the rest flat; members by folder.
  const byDir = new Map();
  for (const c of changes) { const d = dir(c.file); if (!byDir.has(d)) byDir.set(d, []); byDir.get(d).push(c.id); }
  const dirs = [...byDir.keys()];
  const G = [];
  if (wantGroups >= 1) G.push({ id: 'g:app', kind: 'group', type: 'area', label: 'Desktop app', note: 'Electron', children: [] });
  if (wantGroups >= 2) G.push({ id: 'g:switcher', kind: 'group', type: 'gameobject', label: 'View switcher', parent: 'g:app', children: (byDir.get('app/src/window') || []).slice(0, 6) });
  if (wantGroups >= 3) G.push({ id: 'g:skins', kind: 'group', type: 'prefab', label: 'Skins', parent: 'g:app', children: changes.filter((c) => c.file.includes('/skins/') || c.file.endsWith('.css')).map((c) => c.id) });
  if (wantGroups >= 4) G.push({ id: 'g:srv', kind: 'group', type: 'namespace', label: 'Focus.Server', children: [] });
  if (wantGroups >= 5) G.push({ id: 'g:map', kind: 'group', type: 'gameobject', label: 'ChangeMap', parent: 'g:srv', children: changes.filter((c) => /ChangeMap|ChangeTools|LayerTools/.test(c.file)).map((c) => c.id) });
  if (wantGroups >= 6) G.push({ id: 'g:views', kind: 'group', type: 'area', label: 'Views', color: '#b98cff', children: (byDir.get('views/change-map-3d') || []).concat(byDir.get('views/canvas') || []) });
  for (let i = 6; i < wantGroups && i - 6 < dirs.length; i++) {
    const d = dirs[(i * 5) % dirs.length];
    G.push({ id: 'g:auto' + i, kind: 'group', type: 'scene', label: d.split('/').pop(), note: 'by folder', children: byDir.get(d).slice(0, 12) });
  }
  for (const g of G) if (g.children.length || G.some((x) => x.parent === g.id)) nodes.push(g);

  // Edges of every kind between neighbouring changes.
  const kinds = ['calls', 'field', 'event', 'inspector'];
  const ne = Math.min(changes.length - 1, Math.round(changes.length * 0.6));
  for (let i = 0; i < ne; i++) {
    const a = changes[Math.floor(r() * changes.length)], b = changes[Math.floor(r() * changes.length)];
    if (a === b || a.file === b.file) continue;
    const e = { from: a.id, to: b.id, kind: kinds[i % 4] };
    if (e.kind === 'field' || e.kind === 'event') e.via = e.kind === 'field' ? 'studio' : 'onReveal';
    if (i % 9 === 0) e.label = 'reads the sheet';
    edges.push(e);
  }
  return { nodes, edges, marks: MARKS };
}

/** Extra cards of the medium sample: every file state, an asset, Code / Proposed / Past badges, git sections. */
function mediumExtras(add, changes) {
  add('app/static/jump.png', 1, 'jump.png', 'New jump icon for the tab bar', { fileState: 'modified', binary: true, hunks: [] });
  add('app/src/window/legacyViews.ts', 1, 'legacyViews', 'The old view list is gone: listViews reads view.json', {
    fileState: 'deleted', baseRev: 'HEAD', hunks: [{ at: 1, add: 0, del: 'export const VIEWS = ["change-map", "canvas"];\nexport function viewUrl(id: string) {\n  return `views/${id}/view.js`;\n}' }],
  });
  add('tools/view-harness/harness.js', 144, 'mount', 'Offscreen check of a view with a sample graph', { fileState: 'added', hunks: [{ at: 1, add: 40, del: '' }] });
  add('server/CodeIndex.cs', 1409, 'CodeIndex.Resolve', 'Where the class is declared', { status: 'code', range: [120, 160], hunks: [] });
  add('app/src/main/git/git.ts', 731, 'readFileBytes', 'Proposed: stream big files instead of reading them whole', {
    status: 'proposed', hunks: [],
    snippet: [{ n: 40, op: '-', text: '  const buf = fs.readFileSync(p);' }, { n: 40, op: '+', text: '  const buf = await readCapped(p, LIMIT);' }],
  });
  add('app/src/main/core/updater.ts', 169, 'checkNow', 'Check on demand from the strip', { status: 'past', rev: 'HEAD~1', hunks: [{ at: 20, add: 4, del: '' }] });
  const c = changes.find((x) => x.file === 'app/src/window/filesPanel.ts');
  if (c) c.diffs = { unstaged: { hunks: [{ at: 60, add: 3, del: '' }] }, staged: { hunks: [{ at: 120, add: 2, del: '    old();' }], rev: ':' }, branch: { hunks: c.hunks } };
}

export const samples = {
  empty: () => ({ title: 'Empty sheet', nodes: [], edges: [], marks: [] }),
  small: () => ({ title: 'Switcher for many views', subtitle: 'small sample', ...build({ seed: 7, count: 6, groups: 2 }) }),
  medium: () => ({ title: 'Views platform', subtitle: 'medium sample', ...build({ seed: 11, count: 34, groups: 7, extras: mediumExtras }) }),
  large: () => ({ title: 'Big refactor', subtitle: 'large sample', ...build({ seed: 23, count: 250, groups: 12 }) }),
};

/** The same sheet a moment later: one card gone, one new, a why and hunks changed (for --update). */
export function changed(g) {
  const out = JSON.parse(JSON.stringify(g));
  const ch = out.nodes.filter((n) => n.kind === 'change');
  if (ch.length) {
    const gone = ch[ch.length - 1].id;
    out.nodes = out.nodes.filter((n) => n.id !== gone);
    out.edges = out.edges.filter((e) => e.from !== gone && e.to !== gone);
    for (const n of out.nodes) if (n.children) n.children = n.children.filter((id) => id !== gone);
    ch[0].why += ' (updated)';
    ch[0].hunks = [...(ch[0].hunks || []), { at: Math.max(1, (ch[0].hunks?.[0]?.at || 1) + 30), add: 2, del: '' }];
  }
  if (!out.nodes.some((n) => n.id === 'm:app/src/window')) out.nodes.push({ id: 'm:app/src/window', kind: 'module', label: 'app/src/window' });
  if (!out.nodes.some((n) => n.id === 'k:app/src/window/loading.ts'))
    out.nodes.push({ id: 'k:app/src/window/loading.ts', kind: 'class', label: 'loading', parent: 'm:app/src/window', file: 'app/src/window/loading.ts', line: 1 });
  // an id no sample uses: the card is new to the view
  out.nodes.push({ id: 'c:app/src/window/loading.ts#update', kind: 'change', label: 'hideLoader', parent: 'k:app/src/window/loading.ts', file: 'app/src/window/loading.ts', line: 10,
    why: 'A new card that arrived with update()', fileState: 'modified', hunks: [{ at: 10, add: 3, del: '' }], marks: ['UI'] });
  if (ch[1]) out.edges.push({ from: 'c:app/src/window/loading.ts#update', to: ch[1].id, kind: 'calls' });
  return out;
}
