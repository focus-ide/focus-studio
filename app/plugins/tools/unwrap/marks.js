// What somebody said of single edges, in a file of its own beside the model: these are to be cut, those are not. Blender keeps such marks, a .glb does not: the format has no place for what belongs to an edge.
import { CUT, KEEP, next } from "./surface.js";
import { namesOf } from "./scene.js";

/** Two places are one when they are no further apart than this share of the size of the mesh. */
const NEAR = 1e-4;
const wrong = (why) => Object.assign(new Error(`marks: ${why}`), { asked: true });

/** text: { "<name of a mesh or of a node that shows it>": { "cut": [x, y, z, x, y, z, …], "keep": […] } }: both ends of each edge in the numbers of the file, as they stand in the mesh itself. from: for each mesh the one it was made from
 *  (scene.js, apart). Comes back { of: for each primitive what is said of the edge that begins at each corner of its triangles, or nothing, cut, keep: so many edges, lost: so many that are no edge of the mesh }. */
export function marks(text, { doc, parts }, from) {
  let all;
  try { all = JSON.parse(text); } catch { throw wrong("the file is no JSON"); }
  if (!all || typeof all !== "object" || Array.isArray(all)) throw wrong("it is { \"<mesh>\": { \"cut\": [x, y, z, x, y, z, …], \"keep\": […] } }");
  const names = doc.meshes.map((_m, i) => namesOf(doc, i, from[i])), of = parts.map(() => undefined), count = { cut: 0, keep: 0, lost: 0 };
  for (const [name, said] of Object.entries(all)) {
    const meshes = names.flatMap((l, i) => (l.includes(name) ? [i] : []));
    if (!meshes.length) throw wrong(`there is no "${name}"; there are ${[...new Set(names.flat())].slice(0, 20).map((x) => `"${x}"`).join(", ")}`);
    for (const key of Object.keys(said ?? {})) if (!["cut", "keep"].includes(key)) throw wrong(`"${name}" has "${key}"; it may have cut and keep`);
    const edges = [["keep", KEEP], ["cut", CUT]].flatMap(([key, sort]) => {
      const l = [said?.[key] ?? []].flat(Infinity);
      if (l.length % 6 || !l.every(Number.isFinite)) throw wrong(`"${name}", ${key}: six numbers for each edge, both its ends`);
      return Array.from({ length: l.length / 6 }, (_v, i) => ({ key, sort, ends: l.slice(i * 6, i * 6 + 6) }));
    }), found = new Set();
    for (const mesh of meshes) {
      const mine = parts.flatMap((p, i) => (p.mesh === mesh && !p.other ? [i] : [])), at = placesOf(mine.map((i) => parts[i].positions)), pairs = new Map();
      edges.forEach(({ ends }, i) => { const [a, b] = [at.find(ends.slice(0, 3)), at.find(ends.slice(3))]; if (a < 0 || b < 0) return; if (a === b) { found.add(i); return; } const key = a < b ? `${a};${b}` : `${b};${a}`; pairs.set(key, [...(pairs.get(key) ?? []), i]); });
      mine.forEach((i, n) => {
        const { indices } = parts[i];
        for (let k = 0; k < indices.length; k++) {
          const [a, b] = [at.id[n][indices[k]], at.id[n][indices[next(k)]]], e = pairs.get(a < b ? `${a};${b}` : `${b};${a}`);
          if (e === undefined) continue;
          (of[i] ??= new Uint8Array(indices.length))[k] = edges[e.at(-1)].sort; // (Blender has an edge twice where its normals part; of cut and keep on one edge cut counts)
          for (const one of e) found.add(one);
        }
      });
    }
    edges.forEach(({ key }, i) => { count[found.has(i) ? key : "lost"]++; });
  }
  if (count.lost && !count.cut && !count.keep) throw wrong(`not one of these ${count.lost} is an edge of the model: they are numbers of the file, metres with Y up (of a place in Blender x, z, -y), as they stand in the mesh before its node moves it`);
  return { of, ...count };
}

/** The places of a mesh by number: id: for each list of positions that of each corner, find([x, y, z]): that of the nearest one, -1: there is none so near. */
function placesOf(lists) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const l of lists) for (let k = 0; k < l.length; k++) { lo[k % 3] = Math.min(lo[k % 3], l[k]); hi[k % 3] = Math.max(hi[k % 3], l[k]); }
  const near = Math.hypot(...hi.map((v, c) => v - lo[c])) * NEAR || 1e-9, cells = new Map(), all = [], cell = (p) => p.map((v) => Math.floor(v / near));
  const find = (p, most = near) => {
    const [x, y, z] = cell(p);
    let best = -1, least = most;
    for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++) for (let k = z - 1; k <= z + 1; k++) for (const n of cells.get(`${i};${j};${k}`) ?? []) { const d = Math.hypot(...all[n].map((v, c) => v - p[c])); if (d <= least) { least = d; best = n; } }
    return best;
  };
  // (corners of the mesh are one place only when they are one but for rounding: a fine mesh has edges shorter than what is near enough for a mark)
  const id = lists.map((l) => Uint32Array.from({ length: l.length / 3 }, (_v, v) => {
    const p = [l[v * 3], l[v * 3 + 1], l[v * 3 + 2]], was = find(p, near * 1e-3);
    if (was >= 0) return was;
    const key = cell(p).join(";"), n = all.push(p) - 1;
    if (cells.has(key)) cells.get(key).push(n); else cells.set(key, [n]);
    return n;
  }));
  return { id, find };
}
