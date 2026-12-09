// The story on the change map: a synthetic sheet on this repo's own files (the cards load real text) with 5 chapters,
// links between code fragments, notes and overlapping fragments on one card. Use with sample=empty: the scene puts
// its own sheet. ?story=map (default) - the whole map; ?story=exp - the card with many braces expanded and scrolled so
// one brace is clamped at the window's top edge and two fragments above it are collapsed into a stack.
// ?story=note - a click on a note scrolls the code of its expanded card; ?story=review - the same on a review card.
const card = (id, file, at, add, why) => ({ id, kind: 'change', parent: 'm:' + file.slice(0, file.lastIndexOf('/')), file, line: at,
  label: file.split('/').pop(), why, fileState: 'modified', hunks: [].concat(at).map((a, i) => ({ at: a, add: [].concat(add)[i], del: '' })) });

const VIEW = 'views/change-map-3d/view-impl.js';
const SHEET = {
  title: 'Story', subtitle: 'scene',
  nodes: [
    ...['server', 'views/change-map-3d', 'tools/view-harness'].map((m) => ({ id: 'm:' + m, kind: 'module', label: m })),
    card('a', 'server/ChangeMap.cs', 15, 13, 'A card keeps its file, lines and hunks'),
    card('b', 'server/ChangeTools.cs', 18, 15, 'Claude annotates a change'),
    card('c', 'server/ChangeMapCards.cs', 18, 14, 'Code cards without a diff'),
    card('d', 'server/ChangeMapGroups.cs', 11, 12, 'Groups by meaning'),
    card('e', VIEW, [752, 1408, 2026], [26, 12, 30], 'Reads the story, lays chapters out, draws braces'),
    card('f', 'views/change-map-3d/view.js', 1, 10, 'Entry point'),
    card('g', 'tools/view-harness/harness.js', 73, 40, 'Mounts the view offscreen'),
    card('h', 'tools/view-harness/shot.js', 33, 28, 'Takes the picture'),
    card('i', 'server/ChangeMaps.cs', 11, 14, 'One map per tab'),
    card('j', 'server/IndexCache.cs', 12, 16, 'Cache folder of a project'),
    card('k', 'server/GhostCode.cs', 23, 12, 'Ghost cards answer'),
  ],
  edges: [{ from: 'a', to: 'e', kind: 'calls' }, { from: 'g', to: 'e', kind: 'calls' }, { from: 'k', to: 'c', kind: 'field' }],
  story: [
    { id: 's:1', step: 1, title: 'The sheet keeps a story', caption: 'Claude writes chapters, links and notes next to the cards; the server stores them with the sheet.', next: 'the view reads it', cards: ['a', 'b'] },
    { id: 's:2', step: 2, title: 'Cards and groups', caption: 'Code cards and groups stay as they were: a chapter only orders them.', next: 'chapters become clouds', cards: ['c', 'd'] },
    { id: 's:3', step: 3, title: 'The view draws the story', caption: 'Chapters are the top clouds in reading order; braces mark the lines a link or a note talks about.', next: 'checked offscreen', cards: ['e', 'f'] },
    { id: 's:4', step: 4, title: 'Offscreen check', caption: null, next: 'kept per tab', cards: ['g', 'h'] },
    { id: 's:5', step: 5, title: 'Kept between sessions', caption: 'One map per tab, its data next to the project cache.', next: null, cards: ['i', 'j'] },
  ],
  links: [
    { id: 'l1', from: { id: 'a', lines: [15, 22] }, to: { id: 'b', lines: [18, 26] }, label: 'annotated here' },
    { id: 'l2', from: { id: 'b', lines: [27, 32] }, to: { id: 'e', lines: [752, 777] }, label: 'read as the story' },
    { id: 'l3', from: { id: 'c', lines: [18, 31] }, to: { id: 'd', lines: [11, 22] }, label: 'cards join groups' },
    { id: 'l4', from: { id: 'd', lines: [21, 24] }, to: { id: 'e', lines: [1408, 1419] }, label: 'group titles size the cloud' },
    { id: 'l5', from: { id: 'e', lines: [2026, 2055] }, to: { id: 'f', lines: null }, label: 'exported' },
    { id: 'l6', from: { id: 'g', lines: [73, 90] }, to: { id: 'e', lines: [2030, 2040] }, label: 'renders the sheet' },
    { id: 'l7', from: { id: 'h', lines: [33, 45] }, to: { id: 'g', lines: [73, 80] }, label: 'waits for done' },
    { id: 'l8', from: { id: 'i', lines: [11, 20] }, to: { id: 'j', lines: [12, 18] }, label: 'stores under' },
  ],
  notes: [
    { id: 'n1', card: 'e', lines: [2034, 2045], text: 'Line numbers are the file\'s own: the same numbers the code rows show.' },
    { id: 'n2', card: 'e', lines: [760, 765], text: 'A card sits in one chapter at most.', kind: 'issue', mark: 'Issue' },
    { id: 'n3', card: 'a', lines: null, text: 'Nothing else changes in the card format.' },
  ],
};

export async function run({ el, view, q, act }) {
  if (q.get('story') === 'review') return review({ el, view, act });
  view.update(SHEET);
  await act.wait(250);
  act.click('.lcm-fit');                                  // fit the new sheet
  await act.wait(900);                                    // the cards load their code, braces settle
  if (q.get('story') === 'note') return noteClick(el, act);
  if (q.get('story') !== 'exp') return;
  const c = el.querySelector('.lcm-card[data-id="e"]');
  act.click(c.querySelector('.lcm-ct'));
  await act.wait(900);
  // scroll so that 2026..2055 is cut by the top edge and 752.. and 1408.. are above it (collapsed, stacked)
  const box = c.querySelector('.lcm-code');               // no deleted rows: row of line L is L - 1, 19 px each
  box.scrollTop = (2026 - 1 + 8) * 19;
  await act.wait(400);
}

// ?story=note - the card with the note n1 expanded and scrolled to its top; a click on the note scrolls its code to
// the note's lines (2034..2045): the page console tells where the code window stands before and after.
async function noteClick(el, act) {
  const c = el.querySelector('.lcm-card[data-id="e"]');
  act.click(c.querySelector('.lcm-ct'));
  await act.wait(900);
  const box = c.querySelector('.lcm-code');
  box.scrollTop = 0;
  await act.wait(400);
  const sn = [...el.querySelectorAll('.lcm-sn')].find((e) => e.textContent.startsWith('Line numbers'));
  console.log(`[note] before: scrollTop=${box.scrollTop}, note ${sn ? 'found' : 'missing'}`);
  act.click(sn);
  await act.wait(1500);
  console.log(`[note] after: scrollTop=${box.scrollTop}, rows of 2034..2045 start at ${(2034 - 1) * 19}`);
}

// ?story=review - close to a review card: one file with several changed members joined into one card, read at a
// revision, with deleted rows above the note; the card is expanded and selected, its code stands where it opened,
// the note's lines (323..328) are below the window; a click on the note must bring them into the window.
const RF = 'views/change-map-3d/view-impl.js', REV = 'HEAD';
const member = (id, label, at, add, del) => ({ id, kind: 'change', parent: 'c:View', file: RF, line: at, label, rev: REV, status: 'past',
  fileState: 'modified', hunks: [{ at, add, del: Array.from({ length: del }, (_, i) => `// removed ${i}`) }] });
const REVIEW = {
  title: 'Review', subtitle: 'scene',
  nodes: [
    { id: 'm:views', kind: 'module', label: 'views' }, { id: 'c:View', kind: 'class', label: 'View', parent: 'm:views' },
    member('r1', 'view.js', 2, 3, 2), member('r2', 'View.Start', 40, 4, 3), member('r3', 'View.Draw', 120, 2, 1),
    { id: 'o', kind: 'change', parent: 'm:views', file: 'server/ChangeMap.cs', line: 10, label: 'ChangeMap.cs', fileState: 'modified', hunks: [{ at: 10, add: 3, del: '' }] },
  ],
  edges: [{ from: 'r2', to: 'o', kind: 'calls' }],
  links: [{ id: 'l1', from: { id: 'r3', lines: [120, 124] }, to: { id: 'o', lines: [10, 12] }, label: 'calls' }],
  notes: [
    { id: 'n1', card: 'r3', lines: [323, 328], text: 'Far below the window.' },
    { id: 'n2', card: 'r2', lines: [40, 42], text: 'Near the top.' },
  ],
};
async function review({ el, view, act }) {
  view.update(REVIEW);
  await act.wait(250);
  act.click('.lcm-fit');
  await act.wait(900);
  const c = el.querySelector('.lcm-card[data-id="r1"]');
  act.click(c.querySelector('.lcm-ct'));                  // selected and expanded before the note is clicked
  await act.wait(1200);
  const box = c.querySelector('.lcm-code'), sn = [...el.querySelectorAll('.lcm-sn')].find((e) => e.textContent.startsWith('Far'));
  console.log(`[note] title=${c.querySelector('.lcm-ct').textContent} before: scrollTop=${box.scrollTop} note ${sn ? 'found' : 'missing'}`);
  act.click(sn);
  await act.wait(1500);
  const r = box._v && box._v.r, i = r ? r.nums.indexOf(323) : -1;
  console.log(`[note] after: scrollTop=${box.scrollTop}, row of 323 is ${i} (top ${i * 19}), window ${box.clientHeight}`);
}
