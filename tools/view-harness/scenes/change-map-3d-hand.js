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
  /** Press at the target, go by (dx, dy) in a few moves, stand still for `still` ms, release; midway(ev) - in the middle of the way. */
  const pull = async (target, dx, dy, { button = 0, still = 150, moves = 8, midway } = {}) => {
    const { el: t, x, y } = act.at(target);
    const ev = (type, k, more) => t.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 1, isPrimary: true,
      button: type === 'pointermove' ? -1 : button, buttons: type === 'pointerup' ? 0 : button === 1 ? 4 : 1, clientX: x + dx * k, clientY: y + dy * k, ...more }));
    ev('pointerdown', 0);
    for (let i = 1; i <= moves; i++) { await act.wait(16); ev('pointermove', i / moves); if (midway && i === moves >> 1) await midway(ev); }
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
  // what a hand does by mistake
  const at = () => place(card) + ' | ' + camera();
  await step('wheel while moving', async () => { await pull(middle, 100, 60, { button: 1, midway: async () => { act.wheel({ x: 500, y: 300 }, -120); await act.wait(400); } }); });
  await step('a second finger while a card is dragged', async () => {
    await pull(card, 40, 30, { midway: (ev) => { for (const t of ['pointerdown', 'pointermove', 'pointerup']) ev(t, 6, { pointerId: 2, isPrimary: false }); } });
    return at;
  });
  await step('a card dragged and cancelled', async () => { await pull(card, 90, -70, { midway: (ev) => ev('pointercancel', 0.5) }); return at; });
  await step('released where the map cannot hear it, the mouse is back', async () => {
    const { el: t, x, y } = act.at(card);
    act.fire('pointerdown', { x, y }, { button: 0, buttons: 1 });
    for (let i = 1; i < 6; i++) { await act.wait(16); t.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, buttons: 0, clientX: x + i * 20, clientY: y })); }
    return () => at() + ' held: ' + el.querySelectorAll('.held').length;
  });
  await step('fit again', () => act.dblclick(stage));
  await step('card opened', () => act.click(card.querySelector('.lcm-ct') || card), 1500);
  await step('closed', () => act.click({ x: 8, y: 790 }), 1200);
}
