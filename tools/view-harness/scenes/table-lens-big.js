// Table lens with 2000 rows: update() with every change repeated x times (default 8), then the cursor at 35%.
export async function run({ el, view, graph, q, act }) {
  const n = Math.max(2, Math.min(20, parseInt(q.get('x') || '8', 10)));
  const g = { ...graph, nodes: [...graph.nodes], edges: [...(graph.edges || [])] };
  for (let i = 1; i < n; i++) {
    for (const d of graph.nodes) if (d.kind === 'change') g.nodes.push({ ...d, id: d.id + '~' + i });
    for (const e of graph.edges || []) g.edges.push({ ...e, from: e.from + '~' + i, to: e.to + '~' + i });
  }
  view.update(g);
  await act.wait(100);
  const b = el.querySelector('.tl-body').getBoundingClientRect();
  act.hover({ x: b.left + b.width * 0.4, y: b.top + b.height * 0.35 });
  await act.wait(400);
}
