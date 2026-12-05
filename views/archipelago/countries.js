// Archipelago · variation «Countries»: a political map with no sea. Top groups are countries that fill the whole map
// (a power diagram of the islands' discs: the discs do not overlap, so every change stays inside its own country, at
// the same place as on the archipelago), nested groups are provinces (dashed borders), classes are districts
// (hairlines), changes are towns. Borders are computed on an update or a resize, never per frame; roads (links)
// show only for the hovered / selected town.
import { hash } from './layout.js';

/** Sutherland-Hodgman with edge labels: poly = [{x, y, e}] (e = label of the edge to the next vertex); keeps n.p <= c,
 *  the new edge along the cut gets label L. */
function clipL(poly, nx, ny, c, L) {
  const out = [];
  const n = poly.length;
  for (let k = 0; k < n; k++) {
    const A = poly[k], B = poly[(k + 1) % n];
    const da = nx * A.x + ny * A.y - c, db = nx * B.x + ny * B.y - c;
    const ina = da <= 0, inb = db <= 0;
    if (ina) out.push(A);
    if (ina !== inb) {
      const t = da / (da - db);
      out.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, e: ina ? L : A.e });
    }
  }
  return out;
}

/** Power cells of discs [{x, y, r}] inside the convex polygon base; edges cut by disc j get label(j). */
function powerCells(base, discs, label) {
  return discs.map((a, i) => {
    let poly = base;
    for (let j = 0; j < discs.length && poly.length >= 3; j++) {
      if (j === i) continue;
      const b = discs[j], nx = b.x - a.x, ny = b.y - a.y;
      if (nx * nx + ny * ny < 1e-9) continue;
      poly = clipL(poly, nx, ny, (b.x * b.x + b.y * b.y - a.x * a.x - a.y * a.y + a.r * a.r - b.r * b.r) / 2, label(j));
    }
    return poly;
  });
}

/** Points strictly between a and b along a gentle seeded wave (a hand-drawn border); the same seed = the same line. */
function wiggle(ax, ay, bx, by, seed, amp0) {
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy), out = [];
  if (len < 8) return out;
  const nx = -dy / len, ny = dx / len, amp = Math.min(amp0, len * 0.04);
  const n = Math.min(60, Math.max(3, Math.round(len / 4)));
  const f1 = 0.8 + (seed & 3) * 0.35 + len / 180, f2 = 2.5 + len / 26;
  const p1 = ((seed >>> 4) & 255) / 40.6, p2 = ((seed >>> 12) & 255) / 40.6;
  for (let k = 1; k < n; k++) {
    const t = k / n, o = amp * Math.sin(Math.PI * t) * (0.85 * Math.sin(6.2832 * f1 * t + p1) + 0.15 * Math.sin(6.2832 * f2 * t + p2));
    out.push(ax + dx * t + nx * o, ay + dy * t + ny * o);
  }
  return out;
}
/** Inner points of the shared edge A->B of `me` with `nb`, identical (reversed) when built from the other side. */
function edgePts(A, B, me, nb, amp) {
  const seed = hash(me < nb ? me + '|' + nb : nb + '|' + me);
  if (me < nb) return wiggle(A.x, A.y, B.x, B.y, seed, amp);
  const p = wiggle(B.x, B.y, A.x, A.y, seed, amp), r = [];
  for (let k = p.length - 2; k >= 0; k -= 2) r.push(p[k], p[k + 1]);
  return r;
}

function pathOf(pts) {
  const p = new Path2D();
  p.moveTo(pts[0], pts[1]);
  for (let k = 2; k < pts.length; k += 2) p.lineTo(pts[k], pts[k + 1]);
  p.closePath();
  return p;
}
const flat = (poly) => { const a = []; for (const v of poly) a.push(v.x, v.y); return a; };
function area(poly) {
  let s = 0;
  for (let k = 0; k < poly.length; k++) { const A = poly[k], B = poly[(k + 1) % poly.length]; s += A.x * B.y - B.x * A.y; }
  return Math.abs(s) / 2;
}
function centroid(poly) {
  let x = 0, y = 0;
  for (const v of poly) { x += v.x; y += v.y; }
  return [x / poly.length, y / poly.length];
}
/** Horizontal extent [x0, x1] of a convex polygon at height y. */
function spanAt(poly, y) {
  let a = Infinity, b = -Infinity;
  for (let k = 0; k < poly.length; k++) {
    const A = poly[k], B = poly[(k + 1) % poly.length];
    if ((A.y <= y) !== (B.y <= y)) { const x = A.x + (B.x - A.x) * (y - A.y) / (B.y - A.y); a = Math.min(a, x); b = Math.max(b, x); }
  }
  return b > a ? [a, b] : null;
}
/** Point in a (non-convex) ring of flat points. */
function inside(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const yi = pts[i + 1], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < (pts[j] - pts[i]) * (y - yi) / (yj - yi) + pts[i]) c = !c;
  }
  return c;
}
/** A calm spot for a name: wide room to the sides, away from the towns, not far from the middle (sampled). */
function labelSpot(poly, avoid) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const v of poly) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
  const [cx, cy] = centroid(poly);
  const KX = 0.4; // horizontal distances count less: a name is wide, not tall
  let best = null;
  const N = 10;
  for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) {
    const x = x0 + (x1 - x0) * i / N, y = y0 + (y1 - y0) * j / N;
    const sp = spanAt(poly, y);
    if (!sp || x <= sp[0] || x >= sp[1]) continue;
    let dE = Infinity;
    for (let k = 0; k < poly.length; k++) {
      const A = poly[k], B = poly[(k + 1) % poly.length];
      const ax = A.x * KX, ay = A.y, bx = B.x * KX, by = B.y, px = x * KX;
      const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((px - ax) * vx + (y - ay) * vy) / l2));
      dE = Math.min(dE, Math.hypot(px - ax - vx * t, y - ay - vy * t));
    }
    let dT = Infinity;
    for (const p of avoid) dT = Math.min(dT, Math.hypot((p[0] - x) * 0.55, p[1] - y));
    const sc = Math.min(dE, dT * 1.1) - 0.05 * Math.hypot((x - cx) * KX, y - cy);
    if (!best || sc > best.s) best = { s: sc, x, y };
  }
  return best ? [best.x, best.y] : [cx, cy];
}
/** Two lines of a long name, cut at the space / slash nearest the middle. */
function split2(s) {
  let best = -1;
  for (let i = 1; i < s.length - 1; i++) if ((s[i] === ' ' || s[i] === '/' || s[i] === '-' || s[i] === '_' || s[i] === '.') && (best < 0 || Math.abs(i - s.length / 2) < Math.abs(best - s.length / 2))) best = i;
  if (best < 0) return null;
  const cut = s[best] === ' ' ? best : best + 1;
  return [s.slice(0, cut).trim(), s.slice(cut).trim()];
}

export function makeCountries(api) {
  let G = null;
  let aspect = 0;
  const clamp = api.clamp, hsla = api.hsla;

  function build() {
    const m = api.model;
    G = null;
    if (!m || !m.islands.length) return;
    // the map's frame: everything with a margin, widened to the panel's proportions so the countries fill it
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const I of m.islands) { x0 = Math.min(x0, I.x - I.r); x1 = Math.max(x1, I.x + I.r); y0 = Math.min(y0, I.y - I.r); y1 = Math.max(y1, I.y + I.r); }
    const mg = 14 + 0.04 * Math.max(x1 - x0, y1 - y0);
    x0 -= mg; y0 -= mg; x1 += mg; y1 += mg;
    const A = api.fitArea();
    aspect = A.w / A.h;
    let w = x1 - x0, h = y1 - y0;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (w / h < aspect) w = h * aspect; else h = w / aspect;
    const F = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
    const base = [{ x: F.x0, y: F.y0, e: null }, { x: F.x1, y: F.y0, e: null }, { x: F.x1, y: F.y1, e: null }, { x: F.x0, y: F.y1, e: null }];
    const isl = m.islands;
    const cells = powerCells(base, isl.map((I) => ({ x: I.x, y: I.y, r: I.r })), (j) => 'c' + j);
    const borders = new Path2D();
    const plotCell = new Map();
    const countries = [];
    isl.forEach((I, i) => {
      const poly = cells[i];
      if (!poly || poly.length < 3) return;
      const nbOf = (e) => (e && e[0] === 'c' ? isl[+e.slice(1)].id : null);
      const pts = [];
      for (let k = 0; k < poly.length; k++) {
        const P = poly[k], Q = poly[(k + 1) % poly.length], nb = nbOf(P.e);
        pts.push(P.x, P.y);
        if (nb == null) continue;
        const e = edgePts(P, Q, I.id, nb, 5.5);
        for (const v of e) pts.push(v);
        if (I.id < nb) { borders.moveTo(P.x, P.y); for (let q = 0; q < e.length; q += 2) borders.lineTo(e[q], e[q + 1]); borders.lineTo(Q.x, Q.y); }
      }
      const towns = [];
      for (const cl of I.clusters.values()) for (const p of cl.plots.values()) for (const id of p.changes) { const c = m.changes.get(id); towns.push([c.x, c.y]); }
      const spot = labelSpot(poly, towns);
      // provinces (the island's clusters: its core and nested groups) and districts (classes)
      const cls = [...I.clusters.values()];
      const pcells = cls.length > 1 ? powerCells(poly, cls.map((c) => ({ x: c.x, y: c.y, r: c.r })), (j) => 'p' + j) : [poly];
      const provs = [], pb = new Path2D(), db = new Path2D();
      cls.forEach((cl, k) => {
        const pp = pcells[k];
        if (!pp || pp.length < 3) return;
        for (let q = 0; q < pp.length; q++) {
          const P = pp[q], Q = pp[(q + 1) % pp.length];
          if (!P.e || P.e[0] !== 'p' || +P.e.slice(1) < k) continue;
          const e = edgePts(P, Q, cl.key, cls[+P.e.slice(1)].key, 3.5);
          pb.moveTo(P.x, P.y); for (let t = 0; t < e.length; t += 2) pb.lineTo(e[t], e[t + 1]); pb.lineTo(Q.x, Q.y);
        }
        const ptown = [];
        for (const p of cl.plots.values()) for (const id of p.changes) { const c = m.changes.get(id); ptown.push([c.x, c.y]); }
        if (cls.length > 1 && cl.region) provs.push({ cl, poly: pp, path: pathOf(flat(pp)), area: area(pp), spot: labelSpot(pp, ptown.concat([spot, spot])) });
        // districts live around their towns: the province cut down to a 16-gon about the cluster
        let local = pp;
        const RR = cl.r + 10;
        for (let q = 0; q < 16 && local.length >= 3; q++) {
          const a = (q / 16) * Math.PI * 2, nx = Math.cos(a), ny = Math.sin(a);
          local = clipL(local, nx, ny, nx * cl.x + ny * cl.y + RR, null);
        }
        if (local.length < 3) local = pp;
        const plots = [...cl.plots.values()];
        if (plots.length < 2) { plotCell.set(plots[0].key, pathOf(flat(local))); return; }
        const dcells = powerCells(local, plots.map((p) => ({ x: p.x, y: p.y, r: p.r })), (j) => 'd' + j);
        dcells.forEach((dp, q) => {
          if (!dp || dp.length < 3) return;
          plotCell.set(plots[q].key, pathOf(flat(dp)));
          for (let t = 0; t < dp.length; t++) {
            const P = dp[t], Q = dp[(t + 1) % dp.length];
            if (P.e && P.e[0] === 'd' && +P.e.slice(1) > q) { db.moveTo(P.x, P.y); db.lineTo(Q.x, Q.y); }
          }
        });
      });
      countries.push({ I, poly, pts, path: pathOf(pts), spot, area: area(poly), provs, pb, db });
    });
    G = { F, countries, borders, plotCell };
  }

  // ---------- colours ----------
  // folders without a group get muted hues of their own (a gray patchwork reads as one blob)
  const hueOf = (I) => (I.kind === 'islet' ? (hash(I.id) % 12) * 30 + 15 : I.hue);
  function fillOf(I, on) {
    const dk = api.theme.dark, islet = I.kind === 'islet';
    if (islet) return dk ? hsla(hueOf(I), 13, 16.5 + (on ? 3 : 0), 0.82) : hsla(hueOf(I), 24, 90.5 - (on ? 3 : 0), 0.9);
    return dk ? hsla(I.hue, 30, 19 + (on ? 3.5 : 0), 0.84) : hsla(I.hue, 52, 87 - (on ? 3.5 : 0), 0.92);
  }

  function draw(now, hot) {
    if (!G) build();
    if (!G) return;
    const ctx = api.ctx, th = api.theme, cam = api.cam, s = cam.s, px = 1 / s, dk = th.dark, m = api.model;
    const hv = api.hover;
    const hotIsl = hv ? (hv.type === 'i' ? hv.id : m.changes.get(hv.id)?.island) : null;
    // the district of the hovered / selected town is lit softly
    const lit = [hv && hv.type === 'c' ? m.changes.get(hv.id) : null, api.selected ? m.changes.get(api.selected) : null].filter(Boolean);
    api.worldTf();
    const F = G.F;
    for (const C of G.countries) {
      const I = C.I;
      ctx.fillStyle = fillOf(I, I.id === hotIsl);
      ctx.fill(C.path);
      ctx.save();
      ctx.clip(C.path);
      for (const P of C.provs) {
        ctx.fillStyle = dk ? hsla(P.cl.hue, 34, 27, 0.32) : hsla(P.cl.hue, 50, 76, 0.38);
        ctx.fill(P.path);
      }
      for (const c of lit) {
        const cell = c.island === I.id ? G.plotCell.get(c.plot) : null;
        if (cell) { ctx.fillStyle = dk ? hsla(I.hue, 40, 60, 0.1) : hsla(I.hue, 50, 40, 0.07); ctx.fill(cell); }
      }
      // a ribbon of the country's colour along its border, inside (old political maps)
      ctx.lineWidth = 9 * px;
      ctx.strokeStyle = I.kind === 'islet' ? (dk ? hsla(hueOf(I), 25, 60, 0.08) : hsla(hueOf(I), 30, 45, 0.1)) : dk ? hsla(I.hue, 55, 58, 0.2) : hsla(I.hue, 60, 52, 0.24);
      ctx.stroke(C.path);
      ctx.restore();
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (s > 0.7) { // districts: only closer in, at the far view they are a web
      ctx.lineWidth = 0.7 * px;
      const a = clamp((s - 0.7) / 0.5, 0, 1);
      ctx.strokeStyle = dk ? `rgba(220,228,255,${(0.14 * a).toFixed(3)})` : `rgba(40,40,60,${(0.16 * a).toFixed(3)})`;
      for (const C of G.countries) ctx.stroke(C.db);
    }
    ctx.setLineDash([5 * px, 3.5 * px]);
    ctx.lineWidth = 1 * px;
    for (const C of G.countries) { ctx.strokeStyle = dk ? hsla(C.I.hue, 35, 80, 0.5) : hsla(C.I.hue, 40, 28, 0.5); ctx.stroke(C.pb); }
    ctx.setLineDash([]);
    ctx.lineWidth = 3.2 * px;
    ctx.strokeStyle = dk ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.7)';
    ctx.stroke(G.borders);
    ctx.lineWidth = 1.25 * px;
    ctx.strokeStyle = dk ? 'rgba(226,232,255,0.6)' : 'rgba(64,56,48,0.62)';
    ctx.stroke(G.borders);
    // the coast of the whole map: a thin double frame
    ctx.lineWidth = 1.3 * px;
    ctx.strokeStyle = dk ? 'rgba(210,220,255,0.55)' : 'rgba(60,60,80,0.6)';
    ctx.strokeRect(F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0);
    ctx.lineWidth = 0.6 * px;
    const o = 4 * px;
    ctx.strokeRect(F.x0 - o, F.y0 - o, F.x1 - F.x0 + 2 * o, F.y1 - F.y0 + 2 * o);
    // roads: only those of the hovered / selected town
    api.drawRoutes(now, hot, { onlyHot: true, casing: dk ? 'rgba(10,12,22,0.55)' : 'rgba(255,255,255,0.85)' });
    api.screenTf();
    towns(now, hot);
    labels(hot, hotIsl);
  }

  function towns(now, hot) {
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
    const edge = th.dark ? 'rgba(6,8,16,0.85)' : 'rgba(255,255,255,0.95)', ring = th.dark ? 'rgba(235,240,255,0.42)' : 'rgba(30,30,45,0.5)';
    for (const [c, sx, sy, al] of list) {
      ctx.globalAlpha = al * (c.n.status === 'past' ? 0.55 : 1);
      const r = r0 * clamp(0.8 + 0.09 * Math.log2(1 + (c.lines || 0)), 0.8, 1.4);
      if (c.state === 'deleted') { api.ruin(sx, sy, r, c.col); continue; }
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = c.col; ctx.fill();
      ctx.lineWidth = 1.1; ctx.strokeStyle = edge; ctx.stroke();
      ctx.beginPath(); ctx.arc(sx, sy, r + 1.7, 0, Math.PI * 2);
      ctx.lineWidth = 0.8; ctx.strokeStyle = ring; ctx.stroke();
      if (c.n.status === 'proposed') {
        ctx.setLineDash([2, 2]); ctx.lineWidth = 1; ctx.strokeStyle = c.col;
        ctx.beginPath(); ctx.arc(sx, sy, r + 4, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    ctx.globalAlpha = 1;
    api.drawAnimMarks(r0, now);
    api.drawRings(r0 + 1);
  }

  function labels(hot, hotIsl) {
    const ctx = api.ctx, th = api.theme, cam = api.cam, s = cam.s, F = th.font, W = api.W, H = api.H, dk = th.dark;
    const free = api.boxer(), halo = api.haloCol();
    const z = Math.sqrt(clamp(s, 0.05, 4));
    ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // country names: large, calm, spaced capitals (folders without a group: plain, smaller)
    for (const C of G.countries) {
      const I = C.I, islet = I.kind === 'islet';
      const x = C.spot[0] * s + cam.x, y = C.spot[1] * s + cam.y;
      if (x < -300 || x > W + 300 || y < -60 || y > H + 60) continue;
      const areaS = C.area * s * s;
      const sp = spanAt(C.poly, C.spot[1]);
      // the row of the cell at the name's height, kept inside the panel too
      let rx0 = sp ? sp[0] * s + cam.x : x - 100, rx1 = sp ? sp[1] * s + cam.x : x + 100;
      rx0 = Math.max(rx0, 6); rx1 = Math.min(rx1, W - 6);
      const maxW = Math.max(30, Math.min(x - rx0, rx1 - x) * 2 * 0.92 - 6);
      const name = islet ? I.label : I.label.toUpperCase();
      const minF = islet ? 9.5 : 10.5;
      let fs = islet ? clamp(Math.sqrt(areaS) * 0.05, 9.5, 14) : clamp(Math.sqrt(areaS) * 0.066, 11, 24);
      const ls = islet ? 0 : 0.13;
      const setF = (f) => { ctx.font = `${islet ? 500 : 650} ${f}px ${F}`; ctx.letterSpacing = (ls * f).toFixed(1) + 'px'; };
      const wOf = (t, f) => { setF(f); return ctx.measureText(t).width; };
      while (fs > minF && wOf(name, fs) > maxW) fs -= 0.5;
      let lines = [name];
      if (wOf(name, fs) > maxW) {
        const two = split2(name);
        if (two && Math.max(wOf(two[0], fs), wOf(two[1], fs)) <= maxW) lines = two;
        else {
          let lo = 0, hi = name.length;
          while (lo < hi) { const k = (lo + hi + 1) >> 1; if (wOf(name.slice(0, k) + '…', fs) <= maxW) lo = k; else hi = k - 1; }
          lines = [name.slice(0, Math.max(1, lo)).trimEnd() + '…'];
        }
      }
      const lh = fs * 1.15, bh = lines.length * lh;
      let wMax = 0;
      for (const t of lines) wMax = Math.max(wMax, wOf(t, fs));
      const typeTxt = islet ? '' : [I.type, I.note].filter(Boolean).join(' · ');
      const sub = areaS > 9000 && wMax < maxW * 0.95 && (lines.length === 1 || areaS > 30000);
      const top = y - bh / 2 - (sub && typeTxt ? 13 : 0), bot = y + bh / 2 + (sub ? 13 : 0);
      const on = I.id === hotIsl;
      if (!free(x - wMax / 2 - 4, top - 2, x + wMax / 2 + 4, bot + 2) && !on) { ctx.letterSpacing = '0px'; continue; }
      const col = on ? th.title : dk ? hsla(hueOf(I), islet ? 14 : 32, 84, 0.93) : hsla(hueOf(I), islet ? 18 : 38, 24, 0.92);
      setF(fs);
      lines.forEach((t, k) => api.haloText(t, x, y - bh / 2 + lh * (k + 0.5), col, halo, 3));
      ctx.letterSpacing = '0px';
      if (sub) {
        if (typeTxt && areaS > 22000) {
          ctx.font = `600 ${clamp(fs * 0.42, 8, 9.5)}px ${F}`;
          ctx.letterSpacing = '1.4px';
          const tt = api.fit(typeTxt.toUpperCase(), ctx.font, Math.max(40, maxW));
          api.haloText(tt, x, y - bh / 2 - 8, dk ? hsla(I.hue, 45, 72, 0.85) : hsla(I.hue, 45, 34, 0.9), halo, 3);
          ctx.letterSpacing = '0px';
        }
        ctx.font = `500 ${clamp(fs * 0.46, 9, 10.5)}px ${F}`;
        api.haloText(api.T('arch.changes', { n: I.count }), x, y + bh / 2 + 8, th.sub, halo, 3);
      }
    }
    // province names (nested groups)
    for (const C of G.countries) for (const P of C.provs) {
      if (P.area * s * s < 4500) continue;
      const x = P.spot[0] * s + cam.x, y = P.spot[1] * s + cam.y;
      if (x < -150 || x > W + 150 || y < -30 || y > H + 30) continue;
      const fs = clamp(9 + 2 * z, 9.5, 13);
      ctx.font = `italic 600 ${fs}px ${F}`;
      const sp = spanAt(P.poly, P.spot[1]);
      const txt = api.fit(P.cl.label, ctx.font, Math.max(50, sp ? (sp[1] - sp[0]) * s * 0.85 : 150));
      const w = ctx.measureText(txt).width;
      if (!free(x - w / 2 - 2, y - fs / 2 - 2, x + w / 2 + 2, y + fs / 2 + 2)) continue;
      api.haloText(txt, x, y, dk ? hsla(P.cl.hue, 50, 80, 0.92) : hsla(P.cl.hue, 45, 30, 0.92), halo, 3);
    }
    // towns' names at near zoom: before the districts, they matter more there
    if (s * 11 >= 25) api.cardLabels(hot, free, 7);
    // district names (classes), above their towns, where room is left (a one-town district is named by its town)
    if (s >= 0.75) {
      const fsP = clamp(8.5 + 1.6 * z, 9, 11.5);
      const near = s * 11 >= 25;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'center';
      for (const C of G.countries) for (const cl of C.I.clusters.values()) for (const p of cl.plots.values()) {
        if (near && p.changes.length < 2) continue;
        if (p.r * s < 24) continue;
        const x = p.x * s + cam.x, y = (p.y - p.r * 0.86) * s + cam.y;
        if (x < -100 || x > W + 100 || y < -20 || y > H + 20) continue;
        ctx.font = `500 ${fsP}px ${F}`;
        const txt = api.fit(p.label, ctx.font, Math.max(50, p.r * s * 1.7));
        const w = ctx.measureText(txt).width;
        if (!free(x - w / 2 - 2, y - fsP, x + w / 2 + 2, y + 3)) continue;
        api.haloText(txt, x, y, dk ? hsla(cl.hue, 22, 80, 0.8) : hsla(cl.hue, 28, 30, 0.85), halo, 3);
      }
    }
    ctx.textBaseline = 'alphabetic';
  }

  return {
    build,
    resized() { const A = api.fitArea(); if (Math.abs(A.w / A.h - aspect) > 0.01) build(); },
    draw,
    bounds() { return G ? { ...G.F } : null; },
    region(wx, wy) {
      if (!G) return null;
      for (const C of G.countries) if (inside(C.pts, wx, wy)) return C.I.id;
      return null;
    },
    legend() {
      const T = api.T, esc = api.esc;
      const sw = (dash) => `<svg width="22" height="8"><path d="M1 4H21" stroke="currentColor" stroke-width="1.3" ${dash ? 'stroke-dasharray="4 3"' : ''}/></svg>`;
      const borders = `<div class="arch-row"><i>${esc(T('arch.borders'))}</i><span class="arch-k">${sw(false)}${esc(T('arch.b.country'))}</span><span class="arch-k">${sw(true)}${esc(T('arch.b.province'))}</span></div>`;
      return [api.legendStates('arch.towns', 'town'), api.legendMarks(), borders, api.legendRoutes('arch.roads'), api.legendHint('arch.hint.countries')];
    },
  };
}
