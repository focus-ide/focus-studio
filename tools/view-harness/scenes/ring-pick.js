// Scene for the Ring view's Sunburst and Icicle variations: zoom into a segment, select a change, hover a change.
// Query: scene=ring-pick&zoom=group:1 (type:index of a shown segment to click) &sel=3 &hover=5 (indexes of shown changes)
// &selid=4 (select the 5th change of the sheet through select(id)) &switch=icicle (then switch the variation in place,
// as the right-click menu does) &wheel=-800&wy=0.55 (then one wheel step of that deltaY at that height of the mount,
// a fraction, over the middle of its width)
const TAU = Math.PI * 2;

export async function run({ el, view, graph, q, act }) {
  if (q.get('selid')) {
    const ch = graph.nodes.filter((n) => n.kind === 'change')[Number(q.get('selid'))];
    if (ch) view.select(ch.id);
  }
  if (q.get('switch')) { view.variant(q.get('switch')); await act.wait(300); }
  const vis = (list) => [...list].filter((e) => e.style.display !== 'none' && e.getAttribute('d') !== '');
  // A point inside an annular sector path "M outer-start A r,r 0 f 1 outer-end ...", inset from its outer arc.
  const polar = (path, inset) => {
    const m = /^M(-?[\d.]+),(-?[\d.]+)A(-?[\d.]+),-?[\d.]+ 0 [01] 1 (-?[\d.]+),(-?[\d.]+)/.exec(path.getAttribute('d') || '');
    if (!m) return null;
    const [x0, y0, r, x1, y1] = m.slice(1).map(Number);
    const a0 = Math.atan2(x0, -y0);
    let a1 = Math.atan2(x1, -y1);
    if (a1 < a0) a1 += TAU;
    const a = (a0 + a1) / 2, rr = r - inset;
    const p = new DOMPoint(rr * Math.sin(a), -rr * Math.cos(a)).matrixTransform(path.getScreenCTM());
    return { x: p.x, y: p.y };
  };
  const sun = !!el.querySelector('.rgs-svg');
  const segment = (spec) => {
    const [type, i] = spec.split(':');
    if (!sun) return vis(el.querySelectorAll(`.rgi-t-${type}`))[+i] || null;
    const l = vis(el.querySelectorAll(`.rgs-seg.rgs-t-${type}`));
    return l[+i] ? polar(l[+i], 3) : null;
  };
  const leaf = (i) => {
    if (!sun) return vis(el.querySelectorAll('.rgi-leaf'))[i] || null;
    const l = vis(el.querySelectorAll('.rgs-band'));
    return l[i] ? polar(l[i], 1.5) : null;
  };
  if (q.get('zoom')) { const t = segment(q.get('zoom')); if (t) { act.click(t); await act.wait(900); } }
  if (q.get('wheel')) {
    const b = el.getBoundingClientRect();
    act.wheel({ x: b.left + b.width * 0.6, y: b.top + b.height * Number(q.get('wy') || 0.5) }, Number(q.get('wheel')));
    await act.wait(300);
  }
  if (q.get('sel')) { const t = leaf(Number(q.get('sel'))); if (t) { act.click(t); await act.wait(200); } }
  if (q.get('hover')) { const t = leaf(Number(q.get('hover'))); if (t) { act.hover(t); await act.wait(250); } }
}
