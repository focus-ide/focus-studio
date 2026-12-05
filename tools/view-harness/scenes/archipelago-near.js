// Scene for the Archipelago view (any variation): flies to the change with the most links (reveal), zooms in at it
// and hovers it, as a user would: near-zoom labels (towns / peaks / lights), its roads or routes, the tooltip.
// Query: scene=archipelago-near&pick=0 (0 = the most linked change, 1 = the next) &steps=2 (wheel notches in)

export async function run({ el, view, graph, q, act }) {
  const deg = new Map();
  for (const e of graph.edges || []) for (const k of [e.from, e.to]) deg.set(String(k), (deg.get(String(k)) || 0) + 1);
  const ch = (graph.nodes || []).filter((n) => n.kind === 'change' && n.file);
  ch.sort((a, b) => (deg.get(String(b.id)) || 0) - (deg.get(String(a.id)) || 0));
  const c = ch[Number(q.get('pick') || 0)];
  if (!c) return;
  view.reveal(c.file);
  await act.wait(700);
  const cv = el.querySelector('.arch-cv');
  if (!cv) throw new Error('archipelago scene: no canvas');
  const b = cv.getBoundingClientRect();
  const p = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  const steps = Number(q.get('steps') || 2);
  for (let i = 0; i < steps; i++) { act.wheel(p, -120); await act.wait(40); }
  await act.wait(600);
  act.hover(p);
  await act.wait(250);
}
