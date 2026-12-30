// The thing on a picture that stands on a see-through or an even ground: which points are it, and the box round them. A tool takes it from the folder of the common things:
//   const { thingOn } = await import(job.io.url(`${job.lib}/thing.js`));

/** pic: ImageData. Comes back: { mask (1: the thing), box: [x0, y0, x1, y1), clear }, or undefined when the ground is neither. far: so much the three colours together differ from the ground. */
export function thingOn({ data, width: w, height: h }, { far = 45 } = {}) {
  const mask = new Uint8Array(w * h), rim = [];
  for (let x = 0; x < w; x++) rim.push([x, 0], [x, h - 1]);
  for (let y = 1; y < h - 1; y++) rim.push([0, y], [w - 1, y]);
  const clear = rim.filter(([x, y]) => data[(y * w + x) * 4 + 3] < 16).length > rim.length / 2;
  if (clear) for (let i = 0; i < w * h; i++) mask[i] = data[i * 4 + 3] >= 16 ? 1 : 0;
  else {
    const middle = (l) => l.sort((a, b) => a - b)[l.length >> 1], usual = [0, 1, 2].map((c) => middle(rim.map(([x, y]) => data[(y * w + x) * 4 + c]))), k = Math.max(2, Math.round(w / 100));
    const off = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]), strip = (y, x0) => { const s = [0, 0, 0]; for (let x = x0; x < x0 + k; x++) for (let c = 0; c < 3; c++) s[c] += data[(y * w + x) * 4 + c] / k; return s; };
    let even = 0;
    for (let y = 0; y < h; y++) {
      // the ground may grow lighter from one end to the other; where the thing reaches one edge the other edge tells
      let a = strip(y, 0), b = strip(y, w - k);
      if (off(a, b) > far) { if (off(a, usual) < off(b, usual)) b = a; else a = b; }
      for (let x = 0; x < w; x++) {
        const i = y * w + x, t = x / Math.max(1, w - 1), d = Math.abs(data[i * 4] - a[0] - (b[0] - a[0]) * t) + Math.abs(data[i * 4 + 1] - a[1] - (b[1] - a[1]) * t) + Math.abs(data[i * 4 + 2] - a[2] - (b[2] - a[2]) * t);
        mask[i] = d > far ? 1 : 0;
      }
    }
    for (const [x, y] of rim) if (!mask[y * w + x] && off([data[(y * w + x) * 4], data[(y * w + x) * 4 + 1], data[(y * w + x) * 4 + 2]], usual) < far * 4) even++;
    if (even < rim.length * 0.8) return undefined;
  }
  const box = boxOf(mask, w, h);
  return box && { mask, box, clear };
}
/** The box round the points that are set, y0 to y1 only; lines with a speck or two do not count. */
export function boxOf(mask, w, h, [y0, y1] = [0, h]) {
  const rows = new Uint32Array(h), cols = new Uint32Array(w);
  for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { rows[y]++; cols[x]++; }
  const ends = (l, least) => [l.findIndex((n) => n >= least), l.length - [...l].reverse().findIndex((n) => n >= least)], [a, b] = ends(cols, Math.min(3, y1 - y0)), [c, d] = ends(rows, 3);
  return a < 0 || c < 0 ? undefined : [a, c, b, d];
}
