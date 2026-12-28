// The islands a layout has are kept, only their places change.
import { cover, inside, join, shape, stray, unpair } from "../uv/layout.js";

/** S: the triangles of the old layout, corners: the number of the corner of each (of all parts, one after another). Comes back: what pack() takes, and back(what pack gave): the new places by corner and piece.
 *  Islands that lie exactly over each other (a mirrored half, a stacked copy) stay so. Undefined: islands go beyond the texture to repeat it, they cannot be moved. */
export function islands(S, corners, same = 90) {
  const label = join(S, true), F = shape(S, 1024, 1024), sheet = Int32Array.from(label, (l, t) => l * 2 + (F.side[t] > 0 ? 1 : 0));
  if (inside(S, label).size) return undefined;
  const C = cover(S, label, F.side, new Set(), 1024, 1024), lead = new Map(), head = (s) => { while (lead.has(s)) s = lead.get(s); return s; };
  for (const [key, n] of C.pairs) { const [a, b] = unpair(key); if (n >= (same / 100) * Math.max(C.area[a], C.area[b]) && head(a) !== head(b)) lead.set(head(b), head(a)); }
  const own = new Map(), uvs = [], ids = [], group = [], names = new Map();
  for (let t = 0; t < S.n; t++) {
    if (lead.has(sheet[t]) || !F.side[t]) continue;
    if (!names.has(sheet[t])) names.set(sheet[t], names.size + 1);
    group.push(names.get(sheet[t]));
    for (let k = 0; k < 3; k++) {
      const key = `${sheet[t]};${S.U[t * 6 + k * 2]};${S.U[t * 6 + k * 2 + 1]}`;
      if (!own.has(key)) { own.set(key, uvs.length / 2); uvs.push(S.U[t * 6 + k * 2], S.U[t * 6 + k * 2 + 1]); }
      ids.push(own.get(key));
    }
  }
  const list = [{ uvs: Float32Array.from(uvs), ids: Uint32Array.from(ids), group: Uint32Array.from(group) }];
  const back = ([{ moves }]) => {
    const how = new Map([...names].map(([s, n]) => [s, moves.get(n)]));
    const at = new Map(), used = [], out = [], tris = new Uint32Array(S.n * 3);
    for (let t = 0; t < S.n; t++) {
      let s = head(sheet[t]);
      if (!how.has(s)) s = head(sheet[t] ^ 1); // (a triangle without an area goes with its island)
      const move = how.get(s) ?? ((u, v) => [u, v]);
      for (let k = 0; k < 3; k++) {
        const c = corners[t * 3 + k], key = `${c};${s}`;
        if (!at.has(key)) { at.set(key, used.length); used.push(c); out.push(...move(S.U[t * 6 + k * 2], S.U[t * 6 + k * 2 + 1])); }
        tris[t * 3 + k] = at.get(key);
      }
    }
    return { used, uvs: out, ids: tris };
  };
  return { list, back, taken: C.owner.reduce((s, o) => s + (o >= 0), 0) / 1024 / 1024 * 100 };
}
