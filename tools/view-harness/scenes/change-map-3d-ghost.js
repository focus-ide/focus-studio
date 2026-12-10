// Ghost cards of the change map: a small sheet of two C# cards (this repo's server files), expand one, click a method
// call in its code. The code questions are answered here (no server in the harness): ghost=card | bubble | menu | callers
// | back (the bubble's jump to the definition in the same card, then its "←").
// Use with sample=empty: the scene puts its own sheet.
const code = (name, args, body) => [`public int ${name}(${args})`, '{', ...body.map((l) => '    ' + l), '}'].join('\n');
const SHEET = {
  title: 'Ghost cards', subtitle: 'scene',
  nodes: [
    { id: 'm', kind: 'module', label: 'server' },
    { id: 'a', kind: 'change', parent: 'm', file: 'server/GhostCode.cs', line: 149, label: 'GhostCode.AtAsync', status: 'code', range: [149, 172], why: 'What a click on C# code points at' },
    { id: 'b', kind: 'change', parent: 'm', file: 'server/CodeIndex.cs', line: 125, label: 'CodeIndex.SolutionAsync', status: 'code', range: [125, 140], why: 'The current solution for code questions' },
  ],
  edges: [{ from: 'a', to: 'b', kind: 'calls' }],
};

export async function run({ el, view, q, act }) {
  let mode = q.get('ghost') || 'card';
  view.update(SHEET);
  await act.wait(200);
  act.dblclick({ x: 40, y: 400 });                        // fit the new sheet
  await act.wait(500);
  const card = el.querySelector('.lcm-card[data-id="a"]');
  act.click(card.querySelector('.lcm-ct'));
  await act.wait(800);
  const box = card.querySelector('.lcm-code'), bb = box.getBoundingClientRect();
  const fn = [...box.querySelectorAll('.lcm-r .tk-function')].find((s) => {
    const r = s.getBoundingClientRect();
    return r.top > bb.top + 40 && r.bottom < bb.bottom - 60 && r.left > bb.left + 60 && r.right < bb.left + bb.width * 0.6;
  });
  if (!fn) throw new Error('scene: no call in view');
  const row = fn.closest('.lcm-r'), line = +row.querySelector('.lcm-n').textContent;
  const def = (type, file, member, nameLine, typeKind = 'class') => ({
    type, typeKind, member, sig: `int ${member}(string text, bool strict)`, file, line: nameLine, endLine: nameLine + 7, nameLine,
    code: code(member, 'string text, bool strict', ['var tokens = Split(text);', 'if (tokens.Count == 0) return 0;', 'return strict ? Check(tokens) : tokens.Count;']), cut: false,
  });
  window.harnessCodeQuery = (what, args) => {
    if (mode === 'callers') {
      if (what === 'at') return { kind: 'decl', name: args.word };
      const skip = args.skip | 0, names = ['Exporter', 'LoginForm', 'ReportView', 'Importer', 'Scheduler', 'Watcher', 'Printer', 'Cache'];
      return { kind: 'callers', name: args.word, total: 39, skip, items: [0, 1, 2, 3].map((i) => ({
        type: names[(skip + i) % names.length], typeKind: 'class', member: 'Run', file: 'src/' + names[(skip + i) % names.length] + '.cs', line: 20 + i,
        lines: [{ n: 19 + i, text: 'if (ready)' }, { n: 20 + i, text: `    total += ${args.word}(input, true);` }], hl: { row: 1, from: 13, len: args.word.length },
      })) };
    }
    if (mode === 'bubble' || mode === 'back') return { kind: 'call', name: args.word, same: true, defs: [def('GhostCode', 'server/GhostCode.cs', args.word, Math.max(1, line - 6))] };
    if (mode === 'menu') return { kind: 'call', name: 'Save', same: false, poly: true, iface: 'IStore', ifaceKind: 'interface',
      defs: [def('FileStore', 'src/FileStore.cs', 'Save', 12), def('IndexStore', 'server/CodeIndex.cs', 'SolutionAsync', 125), def('CachedStore', 'src/CachedStore.cs', 'Save', 18), def('NullStore', 'src/NullStore.cs', 'Save', 9)] };
    return { kind: 'call', name: 'Parse', same: false, defs: [def('Parser', 'src/Parser.cs', 'Parse', 40)] };
  };
  // ghost=all: every answer in turn, each logged (what is on the ghost layer, how many lines), the last one stays
  const log = (m) => {
    const g = el.querySelector('.lcm-ghosts');
    console.log(`[scene] ${m}: ` + [...g.children].map((c) => `${c.className} ${c.offsetWidth}x${c.offsetHeight} ${c.style.transform}`).join(' | ') +
      ` · lines ${el.querySelectorAll('.lcm-glines path').length}`);
  };
  for (const m of q.get('ghost') === 'all' ? ['card', 'bubble', 'menu', 'callers'] : [mode]) {
    mode = m;
    act.key('Escape');
    act.click(fn);
    await act.wait(250);
    if (m === 'menu') { act.hover(el.querySelector('.lcm-gm .ro[data-i="1"]')); await act.wait(100); }
    if (m === 'callers') { log(m); act.click(el.querySelector('.lcm-gp')); await act.wait(250); }
    if (m === 'back') { act.click(el.querySelector('.lcm-gb')); await act.wait(900); console.log('[scene] back: ' + !!el.querySelector('.lcm-gback')); }
    log(m);
  }
  await act.wait(400);
}
