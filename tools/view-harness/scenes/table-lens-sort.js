// Table lens: a click on a column header (col=lines by default) sorts by it; then the keyboard focus goes 4 rows down.
export async function run({ el, q, act }) {
  act.click(`.tl-col[data-k="${q.get('col') || 'lines'}"]`);
  await act.wait(200);
  el.querySelector('.tl-root').focus();
  for (let i = 0; i < 4; i++) act.key('ArrowDown');
  await act.wait(400);
}
