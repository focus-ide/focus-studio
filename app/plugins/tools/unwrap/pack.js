// Pieces laid flat are put into the square of the texture (xatlas), as large as they all fit with the gap that was asked for.
import { box, onto } from "./plane.js";

/** x: xatlas; list: [{ uvs, ids, group, like? }]: flat corners in metres, triangles, the piece of each triangle (0: none), corners that take the place of another one: [mesh, corner]. Comes back for each: uvs - the same corners in 0..1, moves - by the piece, how it was moved. */
export function pack(x, list, size, px) {
  const a = x.createAtlas(), room = size - px, of = list.map(corners); // (half of the gap is left along the border: the square may be repeated)
  try {
    for (const m of list) { // (triangles of no piece are left out)
      const on = [...m.group.keys()].filter((f) => m.group[f]);
      if (a.addUvMesh({ uvs: m.uvs, indices: Uint32Array.from(on.flatMap((f) => [m.ids[f * 3], m.ids[f * 3 + 1], m.ids[f * 3 + 2]])), faceMaterialData: Uint32Array.from(on, (f) => m.group[f]) })) throw new Error("no-pack");
    }
    a.computeCharts(); // (of pieces laid flat already it only sees which triangles are of one)
    // a piece larger than the square would be made smaller without a word, so this is as far as the scale can go
    const most = (room - 4) / Math.max(...list.flatMap((m, i) => [...of[i].values()].map((l) => box([...l].flatMap((v) => [m.uvs[v * 2], m.uvs[v * 2 + 1]])).long)));
    if (!(most > 0) || most === Infinity) throw new Error("no-pack");
    const how = { resolution: room, padding: Math.ceil(px / 2), bilinear: false }, fits = (scale, close) => { a.packCharts({ ...how, bruteForce: close, blockAlign: close, texelsPerUnit: scale }); return a.atlasCount === 1; };
    // the largest scale at which one square is enough is not known beforehand: quick tries at random places find it roughly
    a.packCharts(how);
    let best = 0, over = Infinity, scale = Math.min(most, a.texelsPerUnit || most), close = false;
    for (let k = 0; k < 24 && best < most && !(over / best < 1.02); k++) {
      if (fits(scale, false)) best = scale; else over = scale;
      scale = Math.min(most, over === Infinity ? best * 1.2 : best ? Math.sqrt(best * over) : over / 1.2);
    }
    if (!best) throw new Error("no-pack");
    // then every place is tried for every piece
    for (let step = 1.12; step > 1.005 && best < most;) {
      const next = Math.min(most, best * step);
      if (fits(next, true)) { best = next; close = true; } else step = Math.sqrt(step);
    }
    fits(best, close);
    const got = list.map((m, i) => {
      const now = new Float32Array(m.uvs.length), uvs = new Float32Array(m.uvs.length), moves = new Map();
      for (const v of a.getMesh(i).vertices) if (v.atlasIndex >= 0) { now[v.xref * 2] = (v.uv[0] + px / 2) / size; now[v.xref * 2 + 1] = (v.uv[1] + px / 2) / size; }
      for (const [g, l] of of[i]) {
        const move = moved(m.uvs, now, [...l]);
        moves.set(g, move);
        for (const v of l) [uvs[v * 2], uvs[v * 2 + 1]] = move(m.uvs[v * 2], m.uvs[v * 2 + 1]);
      }
      return { uvs, moves };
    });
    list.forEach((m, i) => { for (const [v, [n, w]] of m.like ?? []) { got[i].uvs[v * 2] = got[n].uvs[w * 2]; got[i].uvs[v * 2 + 1] = got[n].uvs[w * 2 + 1]; } });
    return got;
  } finally { a.destroy(); }
}
/** The corners of each piece. */
function corners(m) {
  const of = new Map();
  m.ids.forEach((v, k) => { const g = m.group[(k / 3) | 0]; if (!g) return; const l = of.get(g); if (l) l.add(v); else of.set(g, new Set([v])); });
  return of;
}

const span = (points) => { const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (const p of points) for (const d of [0, 1]) { lo[d] = Math.min(lo[d], p[d]); hi[d] = Math.max(hi[d], p[d]); } return { mid: [0, 1].map((d) => (lo[d] + hi[d]) / 2), wide: [0, 1].map((d) => hi[d] - lo[d]) }; };
/** How a piece was turned, scaled, moved and maybe mirrored. xatlas draws small pieces out to whole points: here they keep their shape within the place they were given. */
function moved(was, now, list) {
  const { move } = onto(list.map((v) => [was[v * 2], was[v * 2 + 1], now[v * 2], now[v * 2 + 1]]), { scaled: true, mirrored: true }), own = span(list.map((v) => move(was[v * 2], was[v * 2 + 1]))), place = span(list.map((v) => [now[v * 2], now[v * 2 + 1]]));
  const less = Math.min(1, ...[0, 1].map((d) => (own.wide[d] > 0 ? place.wide[d] / own.wide[d] : 1)));
  return (u, v) => { const at = move(u, v); return [0, 1].map((d) => (at[d] - own.mid[d]) * less + place.mid[d]); };
}
