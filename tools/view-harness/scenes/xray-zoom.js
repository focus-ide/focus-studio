// Scene for the X-ray view: wheel-zooms in at a point of the map and hovers it, as a user would.
// Query: scene=xray-zoom&at=0.2,0.3 (fractions of the map) &steps=8 (wheel notches in) &hover=0.25,0.4 (optional)

export async function run({ el, q, act }) {
  const cv = el.querySelector('.xr-cv');
  if (!cv) throw new Error('xray scene: no canvas');
  const b = cv.getBoundingClientRect();
  const pt = (s) => { const [fx, fy] = s.split(',').map(Number); return { x: b.left + b.width * fx, y: b.top + b.height * fy }; };
  const p = pt(q.get('at') || '0.2,0.3');
  const steps = Number(q.get('steps') || 8);
  act.hover(p);
  for (let i = 0; i < steps; i++) {
    act.fire('wheel', cv, { clientX: p.x, clientY: p.y, deltaY: -120 });
    await act.wait(30);
  }
  await act.wait(120);
  if (q.get('hover')) { act.hover(pt(q.get('hover'))); await act.wait(200); }
}
