// Pictures side by side on one sheet, each with its number and its name: one speaks of them by the number. A tool takes it from the folder of the common things:
//   const { sheetOf } = await import(job.io.url(`${job.lib}/panels.js`));

export const GROUNDS = { light: "#bcc5d0", dark: "#30363f", white: "#ffffff" };

/** panels: [{ canvas, name }]. They stand in rows, none wider than width; title: a line above all of them. from: the number of the first. */
export function sheetOf(panels, { width = 2400, title = "", ground = GROUNDS.light, from = 1 } = {}) {
  const gap = 10, bar = 46, font = "600 26px 'Segoe UI', system-ui, sans-serif", probe = new OffscreenCanvas(1, 1).getContext("2d"), rows = [];
  probe.font = font;
  const all = panels.map((p, i) => {
    let text = `${from + i}. ${p.name}`;
    const room = Math.max(p.canvas.width, Math.min(440, Math.ceil(probe.measureText(text).width) + 20));
    while (probe.measureText(text).width > room - 16 && text.length > 6) text = `${text.replace(/…$/, "").slice(0, -1)}…`;
    return { ...p, text, w: room };
  });
  for (const p of all) {
    const last = rows.at(-1);
    if (last && last.w + gap + p.w <= width) { last.list.push(p); last.w += gap + p.w; } else rows.push({ list: [p], w: p.w });
  }
  const head = title ? 52 : 0, high = (r) => bar + Math.max(...r.list.map((p) => p.canvas.height)), out = new OffscreenCanvas(Math.max(...rows.map((r) => r.w), title ? 600 : 0), head + rows.reduce((n, r) => n + high(r), 0) + gap * (rows.length - 1)), g = out.getContext("2d");
  g.fillStyle = "#14181e";
  g.fillRect(0, 0, out.width, out.height);
  g.textBaseline = "middle";
  g.fillStyle = "#e8eef7";
  g.font = font;
  if (title) g.fillText(title, 10, head / 2, out.width - 20);
  let y = head;
  for (const r of rows) {
    let x = 0;
    for (const p of r.list) {
      g.fillStyle = "#e8eef7";
      g.fillText(p.text, x + 8, y + bar / 2);
      g.fillStyle = ground;
      g.fillRect(x, y + bar, p.w, high(r) - bar);
      g.drawImage(p.canvas, x + Math.round((p.w - p.canvas.width) / 2), y + bar + Math.round((high(r) - bar - p.canvas.height) / 2));
      x += p.w + gap;
    }
    y += high(r) + gap;
  }
  return out;
}
/** What is drawn on a see-through canvas, without the empty strips left and right of it. */
export function trimmed(canvas, pad = 0.04) {
  const { width: w, height: h } = canvas, d = canvas.getContext("2d").getImageData(0, 0, w, h).data, cols = new Uint32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 16) cols[x]++;
  const a = cols.findIndex((n) => n > 0), b = w - [...cols].reverse().findIndex((n) => n > 0), p = Math.round(h * pad), x0 = Math.max(0, a - p), x1 = Math.min(w, b + p);
  if (a < 0 || x1 - x0 >= w) return canvas;
  const out = new OffscreenCanvas(x1 - x0, h);
  out.getContext("2d").drawImage(canvas, -x0, 0);
  return out;
}
/** A line of numbers for a length: 1, 2, 5, 10, 20 ... */
export const stepFor = (span, parts) => { const raw = span / parts, p = 10 ** Math.floor(Math.log10(raw)), n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
