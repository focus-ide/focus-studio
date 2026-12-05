// Table lens: the cursor over the table at y (0..1 of the table height, default 0.45) - the lens opens there.
export async function run({ el, q, act }) {
  const b = el.querySelector('.tl-body').getBoundingClientRect();
  act.hover({ x: b.left + b.width * 0.4, y: b.top + b.height * parseFloat(q.get('y') || '0.45') });
  await act.wait(400);
}
