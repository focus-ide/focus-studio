// Pieces laid flat are put into the square of the texture (xatlas), as large as they all fit with the gap that was asked for. Which way a piece lies is settled before (stand.js), here at most floors are turned by a quarter.

/** Places are looked for on a grid of so many cells at most, whatever the size: finer ones win nothing and take many times as long. The gap is a whole number of cells, on a very large texture so a little wider than asked. */
const FINE = 1024;
/** Pieces that may be turned by a quarter (loose, of each mesh) are tried as they lie, all upright and all across: what comes out largest is taken. The rest as in placed(). */
export function pack(x, list, size, px, free = false) {
  const tried = new Map(), cell = Math.max(1, size / FINE);
  let best;
  for (const how of ["as it is", "upright", "across"]) {
    const turned = list.map((m) => { const on = new Set(), uvs = Float64Array.from(m.uvs); for (const [g, { all, wide }] of corners(m)) if ((free || m.loose?.has(g)) && how !== "as it is" && (how === "upright") !== wide[1] >= wide[0]) { on.add(g); for (const v of all) { uvs[v * 2] = -m.uvs[v * 2 + 1]; uvs[v * 2 + 1] = m.uvs[v * 2]; } } return { m: { ...m, uvs }, on }; }), name = turned.map(({ on }) => [...on].join()).join(";");
    if (tried.has(name)) continue;
    tried.set(name, true);
    best = placed(x, turned.map((t) => t.m), size / cell, px / cell, best?.room) ?? best;
  }
  return best;
}
/** x: xatlas; list: [{ uvs, ids, group, like? }]: flat corners in one scale, triangles, the piece of each triangle (0: none), corners that lie over another one: [mesh, corner]. Comes back { uvs: for each mesh its corners in 0..1,
 *  moves: for each mesh, by the piece, (u, v) to its new place, room: so many points of the texture a unit became }; undefined: it would not come out larger than beat, if that is given. */
function placed(x, list, size, px, beat) {
  const a = x.createAtlas(), inner = Math.floor(size - px), of = list.map(corners); // (half of the gap is left along the border: the square may be repeated)
  try {
    const wide = Math.max(...of.flatMap((m) => [...m.values()].map((p) => Math.max(...p.wide)))), unit = Math.sqrt(list.reduce((s, m) => s + areaOf(m), 0)) / size;
    if (!(wide > 0 && unit > 0) || wide === Infinity) throw new Error("no-pack");
    if (a.addUvMesh(spread(list, of, unit, 8 * size))) throw new Error("no-pack");
    a.computeCharts(); // (of pieces laid flat already it only sees which triangles are of one)
    const how = { resolution: inner, padding: Math.ceil(px / 2), bilinear: false, rotateCharts: false, rotateChartsToAxis: false }, fits = (scale, close) => { a.packCharts({ ...how, bruteForce: close, blockAlign: close, texelsPerUnit: scale }); return a.atlasCount === 1; };
    // a piece larger than the square would be made smaller without a word, so this is as far as the scale can go
    const most = ((inner - 4) * unit) / wide;
    // the largest scale at which one square is enough is not known beforehand: it is felt for in quick tries, pieces put down at random places, and then drawn close, every place tried for every piece
    let best = 0, over = Infinity, scale = Math.min(most, 0.8), close = false;
    if (beat) { best = beat * unit * 1.005; close = true; if (best > most || !fits(best, true)) return undefined; }
    for (let k = 0; !beat && k < 24 && best < most && !(over / best < 1.05); k++) {
      if (fits(scale, false)) best = scale; else over = scale;
      scale = Math.min(most, over === Infinity ? best * 1.2 : best ? Math.sqrt(best * over) : over / 1.5);
    }
    if (!best) throw new Error("no-pack");
    for (let step = 1.12; step > 1.005 && best < most;) {
      const next = Math.min(most, best * step);
      if (fits(next, true)) { best = next; close = true; } else step = Math.sqrt(step);
    }
    if (!fits(best, close)) throw new Error("no-pack");
    const room = best / unit, at = new Map();
    for (const { atlasIndex, xref, uv, chartIndex } of a.getMesh(0).vertices) if (atlasIndex === 0) at.set(xref, { chart: chartIndex, uv: uv.map((v) => v + px / 2) });
    let first = 0;
    const moves = list.map((m, i) => {
      const from = first;
      first += m.uvs.length / 2;
      return new Map([...of[i]].map(([g, { all, mid }]) => {
        const on = all.flatMap((v) => at.get(from + v) ?? []);
        if (new Set(on.map((o) => o.chart)).size !== 1) throw new Error("no-pack"); // (it has no place, or came apart)
        // xatlas draws small pieces out to whole points: here they keep their shape in the middle of the place they were given
        const place = span(on.map((o) => o.uv));
        return [g, (u, v) => [((u - mid[0]) * room + place.mid[0]) / size, ((v - mid[1]) * room + place.mid[1]) / size]];
      }));
    });
    const uvs = list.map((m, i) => { const out = new Float64Array(m.uvs.length); for (const [g, { all }] of of[i]) for (const v of all) out.set(moves[i].get(g)(m.uvs[v * 2], m.uvs[v * 2 + 1]), v * 2); return out; });
    // what lies over another piece stands one square further: a baker leaves it out there, and a texture that repeats looks the same
    list.forEach((m, i) => { for (const [v, [n, w]] of m.like ?? []) { uvs[i][v * 2] = uvs[n][w * 2] + 1; uvs[i][v * 2 + 1] = uvs[n][w * 2 + 1]; } });
    return { uvs, moves, room };
  } finally { a.destroy(); }
}
/** All pieces as one mesh for xatlas. (Several would not do: one that has as many corners as another it takes for the same.) A point of the texture is about one there, for it takes very small numbers for nothing, and the pieces
 *  stand apart in rows as wide as that: corners in one place it takes for one. */
function spread(list, of, unit, row) {
  const uvs = [], indices = [], faceMaterialData = [];
  let x = 0, y = 0, high = 0, first = 0, pieces = 0;
  list.forEach((m, i) => {
    for (let k = 0; k < m.uvs.length; k++) uvs.push(0);
    for (const { all, mid, wide } of of[i].values()) {
      const grow = Math.max(1 / unit, 1 / Math.max(...wide)), [wx, wy] = wide.map((v) => v * grow + 2); // (a speck is shown as large as a point)
      if (x + wx > row) { x = 0; y += high; high = 0; }
      for (const v of all) { uvs[(first + v) * 2] = (m.uvs[v * 2] - mid[0]) * grow + x + wx / 2; uvs[(first + v) * 2 + 1] = (m.uvs[v * 2 + 1] - mid[1]) * grow + y + wy / 2; }
      x += wx; high = Math.max(high, wy);
    }
    m.group.forEach((g, f) => {
      if (!of[i].has(g)) return; // (triangles of no piece are left out)
      const [a, b, c] = m.ids.subarray(f * 3, f * 3 + 3), back = areaIn(m.uvs, a, b, c) < 0; // (one that lies on its back would be taken for a piece of its own)
      indices.push(first + a, first + (back ? c : b), first + (back ? b : c)); faceMaterialData.push(pieces + g);
    });
    first += m.uvs.length / 2; pieces += m.group.reduce((a, b) => Math.max(a, b), 0);
  });
  return { uvs: Float32Array.from(uvs), indices: Uint32Array.from(indices), faceMaterialData: Uint32Array.from(faceMaterialData) };
}
/** The pieces of a mesh that have an area: { all: their corners, mid, wide: their box }. */
function corners(m) {
  const of = new Map();
  m.group.forEach((g, f) => {
    if (!g) return;
    const three = m.ids.subarray(f * 3, f * 3 + 3), l = of.get(g) ?? { set: new Set(), area: 0 };
    for (const v of three) l.set.add(v);
    l.area += Math.abs(areaIn(m.uvs, ...three));
    of.set(g, l);
  });
  return new Map([...of].filter(([, l]) => l.area > 0).map(([g, l]) => { const all = [...l.set]; return [g, { all, ...span(all.map((v) => [m.uvs[v * 2], m.uvs[v * 2 + 1]])) }]; }));
}
function areaOf({ uvs, ids, group }) {
  let sum = 0;
  group.forEach((g, f) => { if (g) sum += Math.abs(areaIn(uvs, ids[f * 3], ids[f * 3 + 1], ids[f * 3 + 2])); });
  return sum;
}
/** The area of a flat triangle, less than nothing if it runs the other way round. */
const areaIn = (uvs, a, b, c) => ((uvs[b * 2] - uvs[a * 2]) * (uvs[c * 2 + 1] - uvs[a * 2 + 1]) - (uvs[b * 2 + 1] - uvs[a * 2 + 1]) * (uvs[c * 2] - uvs[a * 2])) / 2;
/** The box of points: { mid, wide }. */
function span(points) {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const p of points) for (const d of [0, 1]) { lo[d] = Math.min(lo[d], p[d]); hi[d] = Math.max(hi[d], p[d]); }
  return { mid: [0, 1].map((d) => (lo[d] + hi[d]) / 2), wide: [0, 1].map((d) => hi[d] - lo[d]) };
}
