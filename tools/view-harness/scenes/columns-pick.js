// Scene for the Columns view: picks entries by clicks, types a search, hovers a row, opens a menu - as a user would.
// Query: scene=columns-pick&pick=marks:Risk;groups:Skins (first a click, then Ctrl+clicks; entries by their label)
//        &search=reveal  &tip=changes:1 (hover the n-th drawn row)  &menu=modules | * (column menu / "Columns" menu)

/** The entry's own label in a row (without the muted prefix / suffix). */
const label = (row) => [...(row.querySelector('.col-lbl')?.childNodes || [])].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();

export async function findRow(el, act, col, name) {
  const body = el.querySelector(`.col-col[data-c="${col}"] .col-body`);
  if (!body) throw new Error(`columns scene: no column "${col}"`);
  const want = name.trim().toLowerCase();
  for (let step = 0; step < 60; step++) {                          // the list draws only rows on screen: scroll until found
    const row = [...body.querySelectorAll('.col-row')].find((r) => label(r).toLowerCase() === want);
    if (row) return row;
    if (body.scrollTop + body.clientHeight >= body.scrollHeight - 1) break;
    body.scrollTop += Math.max(40, body.clientHeight * 0.8);
    await act.wait(60);
  }
  throw new Error(`columns scene: no "${name}" in ${col}`);
}

export async function pick(el, act, spec) {
  let first = true;
  for (const part of spec.split(';').map((s) => s.trim()).filter(Boolean)) {
    const i = part.indexOf(':');
    const row = await findRow(el, act, part.slice(0, i), part.slice(i + 1));
    act.click(row, first ? {} : { ctrlKey: true });
    first = false;
    await act.wait(80);
  }
}

export async function run({ el, q, act }) {
  if (q.get('search')) {
    const box = el.querySelector('.col-search');
    box.value = q.get('search');
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await act.wait(250);
  }
  if (q.get('pick')) await pick(el, act, q.get('pick'));
  if (q.get('tip')) {
    const [col, n] = q.get('tip').split(':');
    const rows = el.querySelectorAll(`.col-col[data-c="${col}"] .col-row`);
    const row = rows[Math.min(rows.length - 1, Number(n) || 0)];
    if (row) { act.hover(row); await act.wait(450); }
  }
  if (q.get('menu')) {
    const m = q.get('menu');
    act.click(m === '*' ? '.col-cols' : `.col-col[data-c="${m}"] .col-mb`);
    await act.wait(120);
  }
}
