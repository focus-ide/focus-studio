// Archipelago · variation «Relief»: a topographic map of the work. Every change raises a hill (higher and wider for
// more changed lines, from its hunks), so where the work is concentrated reads as mountains. Contour lines (marching
// squares on a modest grid, joined into smooth polylines), a soft hypsometric tint with a little hill shading (low =
// calm, high = warm), groups as faint dashed outlines with names, changes as peaks. Everything is computed once per
// update (or skin change), never per frame: a frame strokes ready paths and draws one small image.

/** Joined iso-lines of a grid field at `level`: [{ p: [gx, gy, ...] (grid coords), closed }]. Saddles by the centre. */
function isoLines(f, nx, ny, level, buf) {
  const E = nx * ny * 2;
  const { nb1, nb2, px, py, seen } = buf;
  nb1.fill(-1, 0, E); nb2.fill(-1, 0, E); seen.fill(0, 0, E);
  const link = (a, b) => {
    if (nb1[a] < 0) nb1[a] = b; else nb2[a] = b;
    if (nb1[b] < 0) nb1[b] = a; else nb2[b] = a;
  };
  const cut = (id, i0, j0, v0, i1, j1, v1) => { const t = (level - v0) / (v1 - v0); px[id] = i0 + (i1 - i0) * t; py[id] = j0 + (j1 - j0) * t; };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = f[j * nx + i], b = f[j * nx + i + 1], c = f[(j + 1) * nx + i + 1], d = f[(j + 1) * nx + i];
      const k = (a >= level ? 8 : 0) | (b >= level ? 4 : 0) | (c >= level ? 2 : 0) | (d >= level ? 1 : 0);
      if (k === 0 || k === 15) continue;
      const T = (j * nx + i) * 2, R = (j * nx + i + 1) * 2 + 1, B = ((j + 1) * nx + i) * 2, L = (j * nx + i) * 2 + 1;
      if ((a >= level) !== (b >= level)) cut(T, i, j, a, i + 1, j, b);
      if ((b >= level) !== (c >= level)) cut(R, i + 1, j, b, i + 1, j + 1, c);
      if ((d >= level) !== (c >= level)) cut(B, i, j + 1, d, i + 1, j + 1, c);
      if ((a >= level) !== (d >= level)) cut(L, i, j, a, i, j + 1, d);
      switch (k) {
        case 1: case 14: link(L, B); break;
        case 2: case 13: link(B, R); break;
        case 3: case 12: link(L, R); break;
        case 4: case 11: link(T, R); break;
        case 6: case 9: link(T, B); break;
        case 7: case 8: link(L, T); break;
        default: { // 5, 10: saddle
          const ctr = (a + b + c + d) / 4 >= level;
          if ((k === 5) === ctr) { link(L, T); link(B, R); } else { link(T, R); link(L, B); }
        }
      }
    }
  }
  const lines = [];
  const walk = (s) => {
    const out = [px[s], py[s]];
    seen[s] = 1;
    let at = s;
    for (;;) {
      const n1 = nb1[at], n2 = nb2[at];
      const nx_ = n1 >= 0 && !seen[n1] ? n1 : n2 >= 0 && !seen[n2] ? n2 : -1;
      if (nx_ < 0) return { p: out, closed: (n1 === s || n2 === s) && out.length > 4 };
      seen[nx_] = 1;
      out.push(px[nx_], py[nx_]);
      at = nx_;
    }
  };
  for (let e = 0; e < E; e++) if (nb1[e] >= 0 && nb2[e] < 0 && !seen[e]) lines.push(walk(e)); // open ends first
  for (let e = 0; e < E; e++) if (nb1[e] >= 0 && !seen[e]) lines.push(walk(e));
  return lines;
}
function bufFor(n) { return { nb1: new Int32Array(n), nb2: new Int32Array(n), px: new Float32Array(n), py: new Float32Array(n), seen: new Uint8Array(n) }; }

/** Smooth path through a polyline (quadratic curves via the midpoints), grid coords mapped to the world. */
function addSmooth(path, ln, x0, y0, step) {
  const p = ln.p, n = p.length / 2;
  if (n < 2) return;
  const X = (k) => x0 + p[k * 2] * step, Y = (k) => y0 + p[k * 2 + 1] * step;
  if (ln.closed && n >= 3) {
    path.moveTo((X(0) + X(1)) / 2, (Y(0) + Y(1)) / 2);
    for (let k = 1; k <= n; k++) { const a = k % n, b = (k + 1) % n; path.quadraticCurveTo(X(a), Y(a), (X(a) + X(b)) / 2, (Y(a) + Y(b)) / 2); }
    path.closePath();
  } else {
    path.moveTo(X(0), Y(0));
    for (let k = 1; k < n - 1; k++) path.quadraticCurveTo(X(k), Y(k), (X(k) + X(k + 1)) / 2, (Y(k) + Y(k + 1)) / 2);
    path.lineTo(X(n - 1), Y(n - 1));
  }
}

const bump = (f, nx, ny, x0, y0, step, x, y, R, h) => {
  const R2 = R * R;
  const i0 = Math.max(0, Math.floor((x - R - x0) / step)), i1 = Math.min(nx - 1, Math.ceil((x + R - x0) / step));
  const j0 = Math.max(0, Math.floor((y - R - y0) / step)), j1 = Math.min(ny - 1, Math.ceil((y + R - y0) / step));
  for (let j = j0; j <= j1; j++) {
    const dy = y0 + j * step - y, row = j * nx;
    for (let i = i0; i <= i1; i++) {
      const dx = x0 + i * step - x, d2 = dx * dx + dy * dy;
      if (d2 < R2) { const t = 1 - d2 / R2; f[row + i] += h * t * t; }
    }
  }
};

// hypsometric stops: [t, hue, sat, light, alpha] for dark and light skins (low = calm teal / green, high = warm)
const STOPS_DARK = [[0, 178, 34, 34, 0], [0.05, 175, 36, 36, 0.26], [0.3, 128, 30, 38, 0.38], [0.55, 50, 52, 44, 0.5], [0.8, 26, 66, 50, 0.62], [1, 10, 74, 58, 0.72]];
const STOPS_LIGHT = [[0, 165, 35, 82, 0], [0.06, 162, 34, 80, 0.4], [0.3, 100, 36, 76, 0.55], [0.55, 46, 62, 72, 0.66], [0.8, 26, 70, 64, 0.74], [1, 10, 68, 57, 0.8]];
function hslRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
function rampLUT(dark) {
  const S = dark ? STOPS_DARK : STOPS_LIGHT, lut = new Float32Array(256 * 4);
  for (let q = 0; q < 256; q++) {
    const t = q / 255;
    let k = 0;
    while (k < S.length - 2 && t > S[k + 1][0]) k++;
    const A = S[k], B = S[k + 1], u = Math.max(0, Math.min(1, (t - A[0]) / (B[0] - A[0])));
    const [r, g, b] = hslRgb(A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u, A[3] + (B[3] - A[3]) * u);
    lut[q * 4] = r; lut[q * 4 + 1] = g; lut[q * 4 + 2] = b; lut[q * 4 + 3] = A[4] + (B[4] - A[4]) * u;
  }
  return lut;
}
export const rampCss = (dark) => {
  const S = dark ? STOPS_DARK : STOPS_LIGHT;
  return 'linear-gradient(90deg,' + S.slice(1).map((s) => `hsla(${s[1]},${s[2]}%,${s[3]}%,${Math.min(1, s[4] + 0.25).toFixed(2)})`).join(',') + ')';
};

export function makeRelief(api) {
  let R = null;
  const clamp = api.clamp, hsla = api.hsla;

  function heightOf(c) {
    const n = c.n, L = Math.max(1, c.lines || (n.status === 'code' ? 1 : 2));
    let h = 0.55 + Math.log2(1 + L) * 0.45;
    if (n.status === 'past') h *= 0.55; else if (n.status === 'code') h *= 0.45; else if (n.status === 'proposed') h *= 0.7;
    return { h, R: 30 + 6 * Math.log2(1 + L), Rs: 12 + 2 * Math.log2(1 + L) };
  }

  function build() {
    const m = api.model;
    R = null;
    if (!m || !m.changes.size) return;
    const hills = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const RG = 140; // the regional swell: dense parts of the map grow into one upland with valleys between
    for (const c of m.changes.values()) {
      const { h, R: r, Rs } = heightOf(c);
      hills.push({ x: c.x, y: c.y, r, rs: Rs, h });
      x0 = Math.min(x0, c.x - RG); x1 = Math.max(x1, c.x + RG); y0 = Math.min(y0, c.y - RG); y1 = Math.max(y1, c.y + RG);
    }
    for (const I of m.islands) for (const cl of I.clusters.values()) for (const p of cl.plots.values()) {
      const r = p.r * 2.2 + 12;
      x0 = Math.min(x0, p.x - r); x1 = Math.max(x1, p.x + r); y0 = Math.min(y0, p.y - r); y1 = Math.max(y1, p.y + r);
    }
    const step = Math.max(1.4, Math.sqrt(((x1 - x0) * (y1 - y0)) / 60000));
    x0 -= step * 2; y0 -= step * 2; x1 += step * 2; y1 += step * 2;
    const nx = Math.ceil((x1 - x0) / step) + 1, ny = Math.ceil((y1 - y0) / step) + 1;
    const f = new Float32Array(nx * ny);
    // per change: a low wide swell, a broad hill and a sharp summit: uplands and massifs where the work piles up,
    // a peak for each change
    for (const b of hills) {
      bump(f, nx, ny, x0, y0, step, b.x, b.y, RG, b.h * 0.06);
      bump(f, nx, ny, x0, y0, step, b.x, b.y, b.r, b.h * 0.6);
      bump(f, nx, ny, x0, y0, step, b.x, b.y, b.rs, b.h * 0.55);
    }
    let E = 0;
    for (let k = 0; k < f.length; k++) if (f[k] > E) E = f[k];
    // contours: a fixed interval (stable between updates) unless the mountains get too high for it
    let dz = 0.5;
    if (E / dz > 12) dz = E / 12;
    const buf = bufFor(nx * ny * 2);
    const levels = [];
    for (let k = 1; k * dz < E - 0.01; k++) {
      const path = new Path2D();
      for (const ln of isoLines(f, nx, ny, k * dz, buf)) addSmooth(path, ln, x0, y0, step);
      levels.push({ path, k, t: (k * dz) / Math.max(E, 2.5) });
    }
    // group outlines: a metaball field of each island's plots, its iso-line dashed
    const regions = [], tops = new Map();
    for (const I of m.islands) {
      let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
      const blobs = [];
      for (const cl of I.clusters.values()) for (const p of cl.plots.values()) {
        const r = p.r * 2.2 + 8;
        blobs.push({ x: p.x, y: p.y, r });
        a0 = Math.min(a0, p.x - r); a1 = Math.max(a1, p.x + r); b0 = Math.min(b0, p.y - r); b1 = Math.max(b1, p.y + r);
      }
      const st = Math.max(step * 0.8, Math.sqrt(((a1 - a0) * (b1 - b0)) / 9000));
      a0 -= st * 2; b0 -= st * 2;
      const gx = Math.ceil((a1 - a0) / st) + 3, gy = Math.ceil((b1 - b0) / st) + 3;
      const g = new Float32Array(gx * gy);
      for (const b of blobs) bump(g, gx, gy, a0, b0, st, b.x, b.y, b.r, 1);
      const path = new Path2D();
      for (const ln of isoLines(g, gx, gy, 0.3, bufFor(gx * gy * 2))) addSmooth(path, ln, a0, b0, st);
      let rtop = Infinity;
      for (const b of blobs) rtop = Math.min(rtop, b.y - b.r * 0.7);
      regions.push({ I, path });
      tops.set(I.id, rtop);
    }
    R = { f, nx, ny, x0, y0, step, E, levels, regions, tops, img: null, imgDark: null };
    tint();
  }

  /** The tint image: one pixel per grid point, coloured by height, lit from the upper left. */
  function tint() {
    if (!R) return;
    const dark = api.theme.dark;
    const { f, nx, ny, step, E } = R;
    const cv = R.img || document.createElement('canvas');
    cv.width = nx; cv.height = ny;
    const g = cv.getContext('2d');
    const im = g.createImageData(nx, ny), d = im.data;
    const lut = rampLUT(dark), top = Math.max(E, 2.5);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i, v = f[k];
        if (v <= 0.002) continue;
        const q = Math.min(255, Math.round((v / top) * 255)) * 4;
        const gx = (f[Math.min(nx - 1, i + 1) + j * nx] - f[Math.max(0, i - 1) + j * nx]) / (2 * step);
        const gy = (f[i + Math.min(ny - 1, j + 1) * nx] - f[i + Math.max(0, j - 1) * nx]) / (2 * step);
        const sh = 1 + clamp((gx + gy) * 0.7071 * 3.2, -1, 1) * (dark ? 0.34 : 0.2);
        const fade = Math.min(1, v / 0.12);
        d[k * 4] = Math.min(255, lut[q] * sh); d[k * 4 + 1] = Math.min(255, lut[q + 1] * sh); d[k * 4 + 2] = Math.min(255, lut[q + 2] * sh);
        d[k * 4 + 3] = Math.round(lut[q + 3] * fade * 255);
      }
    }
    g.putImageData(im, 0, 0);
    R.img = cv;
    R.imgDark = dark;
  }

  function draw(now, hot) {
    if (!R) build();
    if (!R) return;
    if (R.imgDark !== api.theme.dark) tint();
    const ctx = api.ctx, th = api.theme, cam = api.cam, s = cam.s, px = 1 / s, dk = th.dark, m = api.model;
    const hv = api.hover;
    const hotIsl = hv ? (hv.type === 'i' ? hv.id : m.changes.get(hv.id)?.island) : null;
    api.graticule(dk ? 0.3 : 0.6);
    api.worldTf();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(R.img, R.x0 - R.step / 2, R.y0 - R.step / 2, R.nx * R.step, R.ny * R.step);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const L of R.levels) {
      const idx = L.k % 4 === 0;
      const t = clamp(L.t, 0, 1);
      ctx.lineWidth = (idx ? 1.15 : 0.7) * px;
      ctx.strokeStyle = dk ? hsla(34 - t * 20, 55, 78, (idx ? 0.34 : 0.17) + t * 0.22) : hsla(26 - t * 12, 45, 28, (idx ? 0.42 : 0.24) + t * 0.2);
      ctx.stroke(L.path);
    }
    // groups: faint dashed outlines
    ctx.setLineDash([5 * px, 4 * px]);
    for (const g of R.regions) {
      const I = g.I, on = I.id === hotIsl, islet = I.kind === 'islet';
      ctx.lineWidth = (on ? 1.5 : 1.05) * px;
      ctx.strokeStyle = dk ? hsla(I.hue, islet ? 12 : 50, 78, on ? 0.75 : islet ? 0.28 : 0.45) : hsla(I.hue, islet ? 12 : 45, 32, on ? 0.8 : islet ? 0.3 : 0.5);
      ctx.stroke(g.path);
    }
    ctx.setLineDash([]);
    api.drawRoutes(now, hot, { onlyHot: true, casing: dk ? 'rgba(10,12,22,0.5)' : 'rgba(255,255,255,0.85)' });
    api.screenTf();
    peaks(now);
    labels(hot, hotIsl);
  }

  function peaks(now) {
    const ctx = api.ctx, th = api.theme, cam = api.cam, s = cam.s, W = api.W, H = api.H, r0 = api.coreR();
    const list = [], hits = [];
    for (const c of api.model.changes.values()) {
      const [wx, wy, al] = api.posOf(c, now);
      const sx = wx * s + cam.x, sy = wy * s + cam.y;
      if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
      list.push([c, sx, sy, al]);
      hits.push({ id: c.id, sx, sy, c });
    }
    api.setHits(hits);
    const edge = th.dark ? 'rgba(6,8,16,0.8)' : 'rgba(255,255,255,0.95)';
    for (const [c, sx, sy, al] of list) {
      ctx.globalAlpha = al * (c.n.status === 'past' ? 0.55 : 1);
      const r = r0 * clamp(0.85 + 0.08 * Math.log2(1 + (c.lines || 0)), 0.85, 1.4);
      const h = r * 2, w = r * 1.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy - h * 0.62); ctx.lineTo(sx + w, sy + h * 0.38); ctx.lineTo(sx - w, sy + h * 0.38); ctx.closePath();
      ctx.lineJoin = 'round';
      if (c.state === 'deleted') {
        ctx.setLineDash([2, 1.6]); ctx.lineWidth = 1.2; ctx.strokeStyle = c.col; ctx.stroke(); ctx.setLineDash([]);
      } else {
        ctx.lineWidth = 2.2; ctx.strokeStyle = edge; ctx.stroke();
        ctx.fillStyle = c.col; ctx.fill();
      }
      if (c.n.status === 'proposed') {
        ctx.setLineDash([2, 2]); ctx.lineWidth = 1; ctx.strokeStyle = c.col;
        ctx.beginPath(); ctx.arc(sx, sy, r + 5, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    ctx.globalAlpha = 1;
    api.drawAnimMarks(r0, now);
    api.drawRings(r0 + 2);
  }

  function labels(hot, hotIsl) {
    const ctx = api.ctx, th = api.theme, cam = api.cam, s = cam.s, F = th.font, W = api.W, dk = th.dark, m = api.model;
    const free = api.boxer(), halo = api.haloCol();
    const z = Math.sqrt(clamp(s, 0.05, 4));
    ctx.lineJoin = 'round';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    // group names above their outlines: spaced capitals, faint (folders without a group: plain)
    for (const I of m.islands) {
      const islet = I.kind === 'islet';
      const fs = clamp((islet ? 9 : 10) + (islet ? 2.5 : 3.5) * z, islet ? 9.5 : 10.5, islet ? 12.5 : 16);
      let x = I.cx * s + cam.x;
      const y = (R.tops.get(I.id) ?? I.top) * s + cam.y - 7;
      const on = I.id === hotIsl;
      const name = islet ? I.label : I.label.toUpperCase();
      ctx.font = `${islet ? 500 : 650} ${fs}px ${F}`;
      ctx.letterSpacing = islet ? '0px' : (fs * 0.12).toFixed(1) + 'px';
      const txt = api.fit(name, ctx.font, Math.min(W - 16, Math.max(150, (I.x1 - I.x0) * s + 110)));
      const w = ctx.measureText(txt).width;
      x = clamp(x, w / 2 + 8, W - w / 2 - 8); // a narrow panel: the name stays inside it
      const cnt = api.T('arch.changes', { n: I.count });
      if (!free(x - w / 2 - 4, y - fs - 2, x + w / 2 + 4, y + 14) && !on) { ctx.letterSpacing = '0px'; continue; }
      api.haloText(txt, x, y, on ? th.title : dk ? hsla(I.hue, islet ? 14 : 40, 84, islet ? 0.75 : 0.9) : hsla(I.hue, islet ? 14 : 40, 24, islet ? 0.75 : 0.9), halo, 3.5);
      ctx.letterSpacing = '0px';
      ctx.font = `500 ${clamp(fs * 0.66, 9, 10.5)}px ${F}`;
      api.haloText(cnt, x, y + 12.5, th.sub, halo, 3);
    }
    // nested groups at closer zoom: italic, over their part of the range
    for (const I of m.islands) for (const cl of I.clusters.values()) {
      if (!cl.region || I.clusters.size < 2 || cl.r * s < 46) continue;
      let top = Infinity;
      for (const p of cl.plots.values()) top = Math.min(top, p.y - p.r * 1.05);
      const fs = clamp(9 + 2 * z, 9.5, 12.5);
      const x = cl.x * s + cam.x, y = top * s + cam.y - 3;
      ctx.font = `italic 600 ${fs}px ${F}`;
      const txt = api.fit(cl.label, ctx.font, Math.max(80, cl.r * s * 1.8));
      const w = ctx.measureText(txt).width;
      if (!free(x - w / 2, y - fs, x + w / 2, y + 3)) continue;
      api.haloText(txt, x, y, dk ? hsla(cl.hue, 55, 80, 0.9) : hsla(cl.hue, 50, 30, 0.9), halo, 3);
    }
    if (s * 11 >= 25) api.cardLabels(hot, free, 8);
  }

  return {
    build,
    draw,
    bounds() {
      const m = api.model;
      if (!m || !m.islands.length) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const I of m.islands) { x0 = Math.min(x0, I.x - I.r); x1 = Math.max(x1, I.x + I.r); y0 = Math.min(y0, I.y - I.r); y1 = Math.max(y1, I.y + I.r); }
      return { x0: x0 - 14, y0: y0 - 14, x1: x1 + 14, y1: y1 + 14 }; // the hills reach a little past the islands
    },
    region(wx, wy) {
      const m = api.model;
      for (const I of m.islands) {
        if (Math.hypot(wx - I.x, wy - I.y) > I.r + 30) continue;
        for (const cl of I.clusters.values()) for (const p of cl.plots.values()) if (Math.hypot(wx - p.x, wy - p.y) < p.r * 1.35) return I.id;
      }
      return null;
    },
    legend() {
      const T = api.T, esc = api.esc, dk = api.theme.dark;
      const height = `<div class="arch-row"><i>${esc(T('arch.height'))}</i><span class="arch-k">${esc(T('arch.height.low'))}<span class="arch-ramp" style="background:${rampCss(dk)}"></span>${esc(T('arch.height.high'))}</span></div>`;
      const sw = `<svg width="22" height="8"><path d="M1 4H21" stroke="currentColor" stroke-width="1.2" stroke-dasharray="4 3"/></svg>`;
      const groups = `<div class="arch-row"><span class="arch-k">${sw}${esc(T('arch.group'))}</span></div>`;
      return [height, api.legendStates('arch.peaks', 'peak'), api.legendMarks(), groups, api.legendRoutes('arch.roads'), api.legendHint('arch.hint.relief')];
    },
  };
}
