// Are the colours of a picture those of the palette? Small on purpose: the example to write other tools by.
const hex = ([r, g, b]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const rgb = (s) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(s.trim()); if (!m) throw new Error(`"${s}" is not a colour: "#1c2333"`); return m.slice(1).map((x) => parseInt(x, 16)); };
/** CIELAB: a distance in it is about what an eye sees. */
function lab([r, g, b]) {
  const [R, G, B] = [r, g, b].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The commonest colours, each with those near it. */
function commonest(counts, most) {
  const out = [];
  for (const [c, n] of [...counts].sort((a, b) => b[1] - a[1])) { const near = out.find((x) => apart(x.lab, lab(c)) < 8); if (near) near.n += n; else if (out.length < most) out.push({ c, n, lab: lab(c) }); }
  return out.sort((a, b) => b.n - a.n).map((x) => hex(x.c));
}

export async function run(job) {
  const colors = job.set.colors.map(rgb), labs = colors.map(lab);
  if (!colors.length) for (const id of ["foreign", "unused"]) job.unchecked(id, "no-palette");
  for (const [i, path] of job.files.picture.entries()) {
    const file = path.replace(/^.*[\\/]/, ""), { data, width, height } = await job.io.pixels(path), counts = new Map(), odd = new Map(), used = new Set(), known = new Map(), marked = new ImageData(width, height);
    let solid = 0, bad = 0;
    for (let k = 0; k < data.length; k += 4) {
      if (data[k + 3] < job.set.clear) continue;
      solid++;
      const c = [data[k], data[k + 1], data[k + 2]], key = (c[0] << 16) | (c[1] << 8) | c[2];
      counts.set(key, (counts.get(key) ?? 0) + 1);
      let far = known.get(key);
      if (far === undefined && colors.length) { const at = lab(c), all = labs.map((x) => apart(at, x)); far = Math.min(...all); known.set(key, far); if (far < 5) used.add(all.indexOf(far)); }
      const off = colors.length && far > job.of("foreign").far;
      if (off) { bad++; odd.set(key, (odd.get(key) ?? 0) + 1); }
      // what is wrong in red, the rest as a pale shadow of itself
      marked.data.set(off ? [255, 30, 30, 255] : [...c.map((v) => 160 + v * 0.3), 255], k);
    }
    const back = (m) => new Map([...m].map(([k, n]) => [[k >> 16, (k >> 8) & 255, k & 255], n]));
    job.fact("main", undefined, undefined, { file, colors: commonest(back(counts), 6) });
    if (!colors.length) continue;
    const share = solid ? (bad / solid) * 100 : 0, limit = job.of("foreign").share;
    if (job.on("foreign") && bad && share > limit) {
      const c = new OffscreenCanvas(width, height);
      c.getContext("2d").putImageData(marked, 0, 0);
      job.find("foreign", { vars: { file, colors: commonest(back(odd), 4) }, measured: share, limit, unit: "%", where: { file: path }, shot: await job.image(`marked-${i + 1}.png`, await job.io.png(c)) });
    }
    const idle = colors.filter((_c, k) => !used.has(k)).map(hex);
    if (idle.length) job.find("unused", { vars: { file, colors: idle }, n: idle.length });
  }
}
