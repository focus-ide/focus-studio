// What of an accepted picture a new one did not keep. A drawing that was made anew differs in every point, so points are not compared: small places are, by their outline, by how frayed the edge is,
// by colour and by how much fine drawing is in them; what changed everywhere alike is told once.

const H = 800, CELL = 20, KINDS = ["outline", "edge", "colour", "detail"], INK = { outline: "#d0202a", edge: "#b0179c", colour: "#1666d8", detail: "#a85a00" };
const lastOf = (p, n) => p.split(/[\\/]/).slice(-n).join("/"), middle = (l) => (l.length ? [...l].sort((a, b) => a - b)[l.length >> 1] : 0);

/** A line of numbers blurred both ways: the mean over 2r + 1 points a side. */
function mean(src, w, h, r) {
  const out = new Float32Array(w * h), row = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, s = 0, n = 0; x < w + r; x++) {
    if (x < w) { s += src[y * w + x]; n++; }
    if (x > 2 * r) { s -= src[y * w + x - 2 * r - 1]; n--; }
    if (x >= r) row[y * w + x - r] = s / n;
  }
  for (let x = 0; x < w; x++) for (let y = 0, s = 0, n = 0; y < h + r; y++) {
    if (y < h) { s += row[y * w + x]; n++; }
    if (y > 2 * r) { s -= row[(y - 2 * r - 1) * w + x]; n--; }
    if (y >= r) out[(y - r) * w + x] = s / n;
  }
  return out;
}
const linear = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }), bend = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
/** Lightness and the two colours of every point. */
function lab(d, n) {
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = linear[d[i * 4]], g = linear[d[i * 4 + 1]], b = linear[d[i * 4 + 2]], x = bend((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = bend(0.2126 * r + 0.7152 * g + 0.0722 * b), z = bend((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    L[i] = 116 * y - 16; A[i] = 500 * (x - y); B[i] = 200 * (y - z);
  }
  return { L, A, B };
}
/** The points of the outline, where the thing borders on what is not it. */
function rim(m, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (m[i] && !(m[i - 1] && m[i + 1] && m[i - w] && m[i + w])) out[i] = 1; }
  return out;
}
/** Flagged cells that touch, together: { x0, y0, x1, y1 (cells), n, sum }. */
function places(flags, cols, rows) {
  const seen = new Uint8Array(cols * rows), out = [];
  for (let s = 0; s < flags.length; s++) {
    if (!flags[s] || seen[s]) continue;
    const p = { x0: cols, y0: rows, x1: 0, y1: 0, n: 0, sum: 0 }, todo = [s];
    seen[s] = 1;
    while (todo.length) {
      const i = todo.pop(), x = i % cols, y = (i / cols) | 0;
      p.x0 = Math.min(p.x0, x); p.y0 = Math.min(p.y0, y); p.x1 = Math.max(p.x1, x + 1); p.y1 = Math.max(p.y1, y + 1); p.n++; p.sum += flags[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, j = Y * cols + X; if (X >= 0 && Y >= 0 && X < cols && Y < rows && flags[j] && !seen[j] && Math.sign(flags[j]) === Math.sign(flags[i])) { seen[j] = 1; todo.push(j); } }
    }
    out.push(p);
  }
  return out;
}

/** One accepted picture for all the new ones, or several: then each new one is held against that of its own name. With none there is nothing to hold them against. */
export async function run(job) {
  const { accepted = [], new: news } = job.files, name = (p) => lastOf(p, 1).replace(/\.[^.]*$/, "").toLowerCase();
  if (!accepted.length) return job.fact("none");
  if (accepted.length === 1) return against(job, accepted[0], news, 0);
  for (const [i, p] of news.entries()) { const was = accepted.find((a) => name(a) === name(p)); if (was) await against(job, was, [p], i); else job.fact("alone", undefined, undefined, { file: lastOf(p, 1) }); }
}
async function against(job, accepted, news, first) {
  const { set } = job, many = job.files.new.length > 1, ru = job.lang === "ru", common = (f) => import(job.io.url(`${job.lib}/${f}.js`)), { thingOn } = await common("thing"), { sheetOf } = await common("panels");
  if (set.asked.length % 2) throw new Error("asked is one or several places, each from and to by the height: [0.1, 0.45]");
  const read = async (path) => {
    const pic = await job.io.pixels(path), on = thingOn(pic), whole = new OffscreenCanvas(pic.width, pic.height);
    whole.getContext("2d").putImageData(pic, 0, 0);
    return { path, pic, on, whole, w: pic.width, h: pic.height, box: on?.box ?? [0, 0, pic.width, pic.height] };
  };
  // files of one name are told apart by their folders
  const given = [accepted, ...news], short = new Set(given.map((p) => lastOf(p, 1))).size === given.length ? 1 : 2, baseOf = (p) => lastOf(p, short);
  const was = await read(accepted), [bx0, by0, bx1, by1] = was.box, k = (H * 0.92) / (by1 - by0), W = Math.ceil((bx1 - bx0) * k + H * 0.08), n = W * H, ox = (W - (bx1 - bx0) * k) / 2 - bx0 * k, oy = (H - (by1 - by0) * k) / 2 - by0 * k;
  const maskOf = (p) => { const c = new OffscreenCanvas(p.w, p.h), g = c.getContext("2d"), d = g.createImageData(p.w, p.h); for (let i = 0; i < p.w * p.h; i++) { d.data[i * 4 + 3] = !p.on || p.on.mask[i] ? 255 : 0; } g.putImageData(d, 0, 0); return c; };
  /** A picture laid out so: s points for one of its own, moved by x, y. */
  const laid = (canvas, { s, x, y }, w = W, h = H, z = 1) => { const c = new OffscreenCanvas(w, h), g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.setTransform(s * z, 0, 0, s * z, x * z, y * z); g.drawImage(canvas, 0, 0); return c; };
  const bits = (canvas, at, w, h, z) => { const d = laid(canvas, at, w, h, z).getContext("2d").getImageData(0, 0, w ?? W, h ?? H).data, m = new Uint8Array(d.length / 4); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0; return m; };
  const layOf = (p, at) => { const m = bits(maskOf(p), at), c = laid(p.whole, at), { L, A, B } = lab(c.getContext("2d").getImageData(0, 0, W, H).data, n), fine = mean(L, W, H, 3), sharp = new Float32Array(n); for (let i = 0; i < n; i++) sharp[i] = (L[i] - fine[i]) ** 2; return { m, c, L, A, B, sharp, rim: rim(m, W, H) }; };
  const home = { s: k, x: ox, y: oy }, old = layOf(was, home), cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL), cells = cols * rows;
  const sums = (src, m) => { const out = new Float32Array(cells); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!m || m[i]) out[((y / CELL) | 0) * cols + ((x / CELL) | 0)] += src[i]; } return out; };
  const high = (y) => Math.min(1, Math.max(0, (H * 0.96 - y) / (H * 0.92))), cm = set.tall >= 100, reads = (v) => (set.tall ? `${Number((v * set.tall / (cm ? 10 : 1)).toPrecision(3)).toLocaleString(ru ? "ru" : "en")}` : `${Math.round(v * 100)}`), unit = set.tall ? (cm ? (ru ? " см" : " cm") : ru ? " мм" : " mm") : "%";
  if (!was.on) for (const id of ["outline", "edge"]) job.unchecked(id, "ground");

  for (const [index, path] of news.entries()) {
    const now = await read(path), file = baseOf(path), both = was.on && now.on;
    if (now.w === was.w && now.h === was.h && now.pic.data.every((v, i) => v === was.pic.data[i])) { job.fact("same", undefined, undefined, { file }); continue; }
    if (was.on && !now.on) for (const id of ["outline", "edge"]) job.unchecked(id, "ground");
    // the same place of the picture, or thing upon thing: whichever covers better, then a little to and fro
    const z = 0.25, w4 = Math.ceil(W * z), h4 = Math.ceil(H * z), small = bits(maskOf(was), home, w4, h4, z), theirs = maskOf(now), grey = lab(laid(was.whole, home, w4, h4, z).getContext("2d").getImageData(0, 0, w4, h4).data, w4 * h4).L;
    const fits = (at) => {
      const m = bits(theirs, at, w4, h4, z), L = lab(laid(now.whole, at, w4, h4, z).getContext("2d").getImageData(0, 0, w4, h4).data, w4 * h4).L;
      let one = 0, two = 0, off = 0;
      for (let i = 0; i < m.length; i++) { one += m[i] | small[i]; two += m[i] & small[i]; if (m[i] & small[i]) off += Math.abs(L[i] - grey[i]); }
      return two / Math.max(1, one) - off / Math.max(1, two) / 200;
    };
    const s1 = k * was.w / now.w, [nx0, ny0, nx1, ny1] = now.box, s2 = (H * 0.92) / (ny1 - ny0);
    let best = [{ s: s1, x: ox, y: oy }, { s: s2, x: (W - (nx1 - nx0) * s2) / 2 - nx0 * s2, y: (H - (ny1 - ny0) * s2) / 2 - ny0 * s2 }].map((at) => ({ at, f: fits(at) })).sort((a, b) => b.f - a.f)[0];
    for (const step of [8, 4]) for (let go = true, turns = 0; go && turns < 8; turns++) { go = false; for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) { const at = { ...best.at, x: best.at.x + dx, y: best.at.y + dy }, f = fits(at); if (f > best.f + 1e-4) { best = { at, f }; go = true; } } }
    const next = layOf(now, best.at), flags = Object.fromEntries(KINDS.map((id) => [id, new Float32Array(cells)]));

    const common2 = new Uint8Array(n); for (let i = 0; i < n; i++) common2[i] = old.m[i] & next.m[i];
    const ones = new Float32Array(n).fill(1), size = sums(ones, common2), of = (l, key) => sums(l[key], common2), a = { L: of(old, "L"), A: of(old, "A"), B: of(old, "B"), s: of(old, "sharp") }, b = { L: of(next, "L"), A: of(next, "A"), B: of(next, "B"), s: of(next, "sharp") };
    const good = [...size.keys()].filter((i) => size[i] > CELL * CELL * 0.4), d = (key, i) => (b[key][i] - a[key][i]) / size[i], all = ["L", "A", "B"].map((key) => middle(good.map((i) => d(key, i)))), rich = (i) => Math.sqrt((b.s[i] / size[i] + 0.6) / (a.s[i] / size[i] + 0.6)), usual = middle(good.map(rich)) || 1;
    if (job.on("colour")) for (const i of good) { const e = Math.hypot(d("L", i) - all[0], d("A", i) - all[1], d("B", i) - all[2]); if (e > job.of("colour").far) flags.colour[i] = e * (d("L", i) - all[0] < 0 ? -1 : 1); }
    if (job.on("detail")) for (const i of good) { const t = rich(i) / usual, most = job.of("detail").times; if (t > most || t < 1 / most) flags.detail[i] = Math.log(t); }
    if (both && job.on("outline")) {
      const r = Math.max(1, Math.round(job.of("outline").far / 100 * H * 0.92)), wide = (m) => mean(Float32Array.from(m), W, H, r), o = wide(old.m), t = wide(next.m), grown = new Float32Array(n), lost = new Float32Array(n);
      for (let i = 0; i < n; i++) { if (next.m[i] && o[i] < 1e-6) grown[i] = 1; else if (old.m[i] && t[i] < 1e-6) lost[i] = 1; }
      const g = sums(grown), l = sums(lost);
      for (let i = 0; i < cells; i++) if (Math.max(g[i], l[i]) > CELL * CELL * 0.04) flags.outline[i] = g[i] >= l[i] ? g[i] : -l[i];
    }
    if (both && job.on("edge")) {
      // how long the outline is round a place: a frayed edge is longer than a smooth one
      const near = (x) => { const s = sums(x), out = new Float32Array(cells); for (let y = 0; y < rows; y++) for (let X = 0; X < cols; X++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const Y = y + dy, Z = X + dx; if (Y >= 0 && Z >= 0 && Y < rows && Z < cols) out[y * cols + X] += s[Y * cols + Z]; } return out; };
      const o = near(old.rim), t = near(next.rim), most = job.of("edge").times;
      for (let i = 0; i < cells; i++) if (Math.max(o[i], t[i]) > CELL * 4 && !flags.outline[i]) { const q = t[i] / Math.max(1, o[i]); if (q > most || q < 1 / most) flags.edge[i] = Math.log(q); }
    }

    const found = KINDS.flatMap((id) => (job.on(id) ? places(flags[id], cols, rows).filter((p) => p.n >= (id === "outline" ? 1 : id === "edge" ? 3 : 2)).map((p) => ({ ...p, id, top: high(p.y0 * CELL), low: high(p.y1 * CELL), worth: p.n * (id === "outline" ? 2 : 1) * Math.min(3, Math.abs(p.sum / p.n) / (id === "colour" ? job.of("colour").far : id === "outline" ? CELL * 4 : Math.log(job.of(id).times))) })) : []));
    for (const p of found) { const c = (p.top + p.low) / 2; for (let i = 0; i < set.asked.length; i += 2) if (c >= set.asked[i] && c <= set.asked[i + 1]) p.asked = true; }
    const told = found.filter((p) => !p.asked).sort((x, y) => y.worth - x.worth), shown = told.slice(0, set.most).sort((x, y) => y.top - x.top), shot = many ? `kept-${first + index + 1}.jpg` : "kept.jpg";

    const zoom = set.size / H, framed = (canvas, at) => {
      const c = laid(canvas, at, Math.round(W * zoom), set.size, zoom), g = c.getContext("2d");
      g.resetTransform();
      g.lineWidth = 3; g.font = "700 24px 'Segoe UI', system-ui, sans-serif"; g.textBaseline = "middle"; g.textAlign = "center";
      shown.forEach((p, i) => {
        const x = p.x0 * CELL * zoom - 2, y = p.y0 * CELL * zoom - 2, w = Math.min(c.width - x - 2, (p.x1 - p.x0) * CELL * zoom + 4), h = (p.y1 - p.y0) * CELL * zoom + 4;
        g.strokeStyle = "rgba(255,255,255,.8)"; g.lineWidth = 6; g.strokeRect(x, y, w, h);
        g.strokeStyle = INK[p.id]; g.lineWidth = 3; g.strokeRect(x, y, w, h);
        const cx = Math.min(c.width - 16, Math.max(16, x + 2)), cy = Math.max(16, y + 2);
        g.fillStyle = INK[p.id]; g.beginPath(); g.arc(cx, cy, 15, 0, 7); g.fill();
        g.fillStyle = "#fff"; g.fillText(String(i + 1), cx, cy + 1);
      });
      return c;
    };
    const say = (key) => ({ accepted: ["accepted", "принято"], fresh: ["new", "новое"] })[key][ru ? 1 : 0];
    await job.image(shot, await job.io.jpeg(sheetOf([{ canvas: framed(was.whole, home), name: `${say("accepted")}: ${baseOf(was.path)}` }, { canvas: framed(now.whole, best.at), name: `${say("fresh")}: ${file}` }], { ground: "#bcc5d0" })));

    shown.forEach((p, i) => {
      const less = p.sum < 0, avg = Math.abs(p.sum / p.n), at = `${reads(p.low)}–${reads(p.top)}${unit}`;
      job.find(p.id, { say: `${p.id}.${less ? "less" : "more"}`, vars: { file, no: i + 1, at, by: p.id === "colour" ? avg.toFixed(0) : p.id === "outline" ? "" : (Math.exp(avg) * 1).toFixed(1).replace(".", ru ? "," : ".") }, ...(p.id === "colour" ? { measured: Math.round(avg * 10) / 10, limit: job.of("colour").far, unit: "ΔE" } : {}), where: { file: path, box: [p.x0, p.y0, p.x1, p.y1].map((v, j) => Math.round((v * CELL - (j % 2 ? best.at.y : best.at.x)) / best.at.s)) }, shot, key: `${p.id} ${less ? "less" : "more"} ${Math.round(p.low * 10)}` });
    });
    const drift = Math.hypot(...all);
    if (drift >= 3) job.fact(all[0] < -2 ? "all.darker" : all[0] > 2 ? "all.lighter" : "all.other", Math.round(drift * 10) / 10, "ΔE", { file });
    if (usual > 1.25 || usual < 0.8) job.fact(usual > 1 ? "all.sharper" : "all.softer", undefined, undefined, { file, by: (usual > 1 ? usual : 1 / usual).toFixed(1) });
    if (told.length > shown.length) job.fact("more", told.length - shown.length, undefined, { file });
    const inside = found.length - told.length;
    if (inside) job.fact("asked", inside, undefined, { file });
  }
}
