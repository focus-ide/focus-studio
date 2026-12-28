// Pieces laid flat are put into the square of the texture (xatlas), as large as they all fit with the gap that was asked for.

/** So long it goes on trying to put them closer, in milliseconds. */
const PATIENCE = 8000;

/** x: xatlas; list: [{ uvs, ids, group }]: flat corners in metres, triangles, the piece of each triangle (0: none). Comes back for each: uvs - the same corners in 0..1, moves - by the piece, how it was moved. */
export function pack(x, list, size, px) {
  const a = x.createAtlas(), room = size - px, began = Date.now(); // (half of the gap is left along the border: the square may be repeated)
  try {
    for (const m of list) if (a.addUvMesh({ uvs: m.uvs, indices: m.ids, faceMaterialData: m.group })) throw new Error("no-pack");
    a.computeCharts(); // (of pieces laid flat already it only sees which triangles are of one)
    const how = { resolution: room, padding: Math.ceil(px / 2), bilinear: false }, fits = (scale, bruteForce) => { a.packCharts({ ...how, bruteForce, blockAlign: bruteForce, texelsPerUnit: scale }); return a.atlasCount === 1; };
    // the largest scale at which one square is enough is not known beforehand: quick tries at random places find it roughly
    a.packCharts(how);
    let best = 0, over = Infinity, scale = a.texelsPerUnit, close = false;
    for (let k = 0; k < 20 && scale > 0 && !(over / best < 1.02); k++) {
      if (fits(scale, false)) best = scale; else over = scale;
      scale = over === Infinity ? best * 1.2 : best ? Math.sqrt(best * over) : over / 1.2;
    }
    if (!best) throw new Error("no-pack");
    // then every place is tried for every piece, while there is time for it
    for (let step = 1.12, took = 0; step > 1.005;) {
      const t = Date.now();
      if (t - began + took > PATIENCE) break;
      if (fits(best * step, true)) { best *= step; close = true; } else step = Math.sqrt(step);
      took = Date.now() - t;
    }
    fits(best, close);
    return list.map((m, i) => {
      const now = new Float32Array(m.uvs.length), uvs = new Float32Array(m.uvs.length), of = new Map(), moves = new Map();
      for (const v of a.getMesh(i).vertices) if (v.atlasIndex >= 0) { now[v.xref * 2] = (v.uv[0] + px / 2) / size; now[v.xref * 2 + 1] = (v.uv[1] + px / 2) / size; }
      m.ids.forEach((v, k) => { const g = m.group[(k / 3) | 0]; if (g) (of.get(g) ?? of.set(g, new Set()).get(g)).add(v); });
      for (const [g, corners] of of) {
        const move = moved(m.uvs, now, [...corners]);
        moves.set(g, move);
        for (const v of corners) [uvs[v * 2], uvs[v * 2 + 1]] = move(m.uvs[v * 2], m.uvs[v * 2 + 1]);
      }
      return { uvs, moves };
    });
  } finally { a.destroy(); }
}

const boxOf = (points) => { const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (const p of points) for (const d of [0, 1]) { lo[d] = Math.min(lo[d], p[d]); hi[d] = Math.max(hi[d], p[d]); } return { mid: [0, 1].map((d) => (lo[d] + hi[d]) / 2), wide: [0, 1].map((d) => hi[d] - lo[d]) }; };
/** How a piece was turned, scaled, moved and maybe mirrored. xatlas draws small pieces out to whole points: they keep their shape here, within the place they were given. */
function moved(was, now, list) {
  const mean = (a) => [0, 1].map((d) => list.reduce((s, i) => s + a[i * 2 + d], 0) / list.length), [p, q] = [mean(was), mean(now)];
  const tries = [1, -1].map((flip) => {
    let a = 0, b = 0, all = 0;
    for (const i of list) { const x = was[i * 2] - p[0], y = (was[i * 2 + 1] - p[1]) * flip, u = now[i * 2] - q[0], v = now[i * 2 + 1] - q[1]; a += x * u + y * v; b += x * v - y * u; all += x * x + y * y; }
    a /= all || 1; b /= all || 1;
    const move = (u, v) => { const x = u - p[0], y = (v - p[1]) * flip; return [a * x - b * y + q[0], b * x + a * y + q[1]]; };
    return { move, off: list.reduce((s, i) => { const [u, v] = move(was[i * 2], was[i * 2 + 1]); return s + (u - now[i * 2]) ** 2 + (v - now[i * 2 + 1]) ** 2; }, 0) };
  });
  const { move } = tries[0].off <= tries[1].off ? tries[0] : tries[1], own = boxOf(list.map((i) => move(was[i * 2], was[i * 2 + 1]))), place = boxOf(list.map((i) => [now[i * 2], now[i * 2 + 1]]));
  const less = Math.min(1, ...[0, 1].map((d) => (own.wide[d] > 0 ? place.wide[d] / own.wide[d] : 1)));
  return (u, v) => { const at = move(u, v); return [0, 1].map((d) => (at[d] - own.mid[d]) * less + place.mid[d]); };
}
