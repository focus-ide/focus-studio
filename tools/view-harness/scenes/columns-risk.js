// Scene for the Columns view: click the mark "Risk", then hover the second change (its tooltip).
import { findRow } from './columns-pick.js';

export async function run({ el, act }) {
  act.click(await findRow(el, act, 'marks', 'Risk'));
  await act.wait(120);
  const rows = el.querySelectorAll('.col-col[data-c="changes"] .col-row');
  if (rows[1]) { act.hover(rows[1]); await act.wait(450); }
}
