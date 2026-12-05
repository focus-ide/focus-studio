// Table lens: two rows pinned by clicks (at 15% and 80% of the table), then the cursor rests at 50%.
export async function run({ el, act }) {
  const body = el.querySelector('.tl-body');
  const at = (f) => { const b = body.getBoundingClientRect(); return { x: b.left + b.width * 0.4, y: b.top + b.height * f }; };
  for (const f of [0.15, 0.8]) {
    act.click(at(f));
    await act.wait(350);
  }
  act.hover(at(0.5));
  await act.wait(400);
}
