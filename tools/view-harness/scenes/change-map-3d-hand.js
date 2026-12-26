// The change map moved by hand: wheel, move, throw, pull past the edge, drag a card and a cloud, open a card, fit.
// Prints where the camera (or the dragged thing) came to rest after each, to compare before and after a change.
// step=<n> stops after that many steps, for a shot of that state.
export async function run({ el, q, act }) {
  const stage = el.querySelector('.lcm-stage'), last = +(q.get('step') || 99);
  const place = (t) => t.style.transform.replace(/[a-z()]+/g, ' ').trim();
  const camera = () => place(el.querySelector('.lcm-world'));
  let n = 0;
  const step = async (what, f, ms = 900) => {
    if (n >= last) return;
    n++;
    const get = (await f()) || camera;
    await act.wait(ms);
    console.log(`[hand] ${what}: ${get()}`);
  };
  /** Press at a, go to b in a few moves, stand still for `still` ms, release. */
  const pull = async (target, dx, dy, { button = 0, still = 150, moves = 8 } = {}) => {
    const { el: t, x, y } = act.at(target);
    const ev = (type, k) => t.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 1, isPrimary: true,
      button: type === 'pointermove' ? -1 : button, clientX: x + dx * k, clientY: y + dy * k }));
    ev('pointerdown', 0);
    for (let i = 1; i <= moves; i++) { await act.wait(16); ev('pointermove', i / moves); }
    const held = camera();
    if (still) await act.wait(still);
    ev('pointerup', 1);
    return held;
  };
  const middle = { x: 600, y: 400 };
  await act.wait(600);
  await step('start', () => {}, 0);
  await step('wheel in', () => act.wheel({ x: 420, y: 300 }, -400));
  await step('wheel out', () => act.wheel({ x: 800, y: 500 }, 250));
  await step('moved', async () => { await pull(middle, -140, 90, { button: 1 }); });
  await step('thrown', async () => { await pull(middle, 120, -60, { button: 1, still: 0 }); }, 1500);
  await step('pulled past the edge and back', async () => { console.log('[hand] at the edge: ' + await pull(middle, 2600, 1400, { button: 1 })); }, 1500);
  await step('fit', () => act.dblclick(el.querySelector('.lcm-fit') || stage));
  const card = el.querySelector('.lcm-card[data-id], .lcm-items [data-id]');
  await step('card dragged', async () => { await pull(card, 60, 45); return () => place(card) + ' | ' + camera(); });
  await step('cloud dragged', async () => {
    const t = [...el.querySelectorAll('.lcm-lh')].find((x) => x.offsetWidth);
    if (t) await pull(t, -50, 40);
    return () => [...el.querySelectorAll('.lcm-items [data-id]')].slice(0, 12).map(place).join(' | ');
  });
  await step('card opened', () => act.click(card.querySelector('.lcm-ct') || card), 1500);
  await step('closed', () => act.click({ x: 8, y: 790 }), 1200);
}
