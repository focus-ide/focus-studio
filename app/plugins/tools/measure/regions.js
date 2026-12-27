// Parts of a model that the answers are told by. Given: regions [{ name, material, node, piece, box, below, above, side }], all conditions
// of one region together, a triangle goes to the first region it fits by its centre. Not given: by mesh, or by material when there is one mesh.
import { ranked } from "./scene.js";

const KEYS = new Set(["name", "material", "node", "piece", "box", "below", "above", "side"]);
const SIDES = ["left", "right", "front", "back"];

/** { of: region of each triangle, names, rest: the number of the region of what fits none (or -1) }. front: "+Z" or "-Z", where the model looks. */
export function regionsOf(m, defs = [], front = "+Z", welded) {
  const nt = m.T.length / 3, of = new Int32Array(nt);
  if (!defs.length) {
    const byMesh = new Set(m.meshes.map((x) => x.name)).size > 1, names = [];
    const index = new Map();
    for (let t = 0; t < nt; t++) {
      const n = byMesh ? m.meshes[m.mesh[t]].name : m.materials.length > 1 ? m.materials[m.mat[t]].name : m.file;
      if (!index.has(n)) { index.set(n, names.length); names.push(n); }
      of[t] = index.get(n);
    }
    return { of, names, rest: -1 };
  }
  for (const d of defs) {
    const bad = Object.keys(d).filter((k) => !KEYS.has(k));
    if (bad.length) throw new Error(`a region has no "${bad[0]}"; it may have: ${[...KEYS].join(", ")}`);
    if (!d.name) throw new Error("every region needs a name");
    if (defs.filter((x) => x.name === d.name).length > 1) throw new Error(`two regions are named "${d.name}"`);
    if (d.side !== undefined && !SIDES.includes(d.side)) throw new Error(`side is one of ${SIDES.join(", ")}`);
    if (d.box !== undefined && !(Array.isArray(d.box) && d.box.length === 2 && d.box.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)))) throw new Error("box is [[x, y, z], [x, y, z]] in millimetres");
  }
  let piece = null;
  if (defs.some((d) => d.piece !== undefined)) {
    // the numbers of the summary: the largest piece first
    const p = ranked(m.T, welded.id);
    piece = (t) => p.piece[t];
  }
  const mid = [0, 1, 2].map((k) => (m.box.min[k] + m.box.max[k]) / 2), facing = front === "-Z" ? -1 : 1, names = defs.map((d) => d.name);
  let rest = -1;
  for (let t = 0; t < nt; t++) {
    const c = [0, 1, 2].map((k) => ((m.P[m.T[t * 3] * 3 + k] + m.P[m.T[t * 3 + 1] * 3 + k] + m.P[m.T[t * 3 + 2] * 3 + k]) / 3) * 1000);
    const fits = (d) =>
      (d.material === undefined || m.materials[m.mat[t]].name === d.material) &&
      (d.node === undefined || m.meshes[m.mesh[t]].name === d.node) &&
      (d.piece === undefined || piece(t) === d.piece) &&
      (d.box === undefined || c.every((x, k) => x >= Math.min(d.box[0][k], d.box[1][k]) && x <= Math.max(d.box[0][k], d.box[1][k]))) &&
      (d.below === undefined || c[1] <= d.below) && (d.above === undefined || c[1] >= d.above) &&
      // the model's own left: looking along +Z, its left hand is at +X; a triangle right on the middle goes to the left and to the front
      (d.side === undefined || (d.side === "left" ? (c[0] / 1000 - mid[0]) * facing >= 0 : d.side === "right" ? (c[0] / 1000 - mid[0]) * facing < 0 : d.side === "front" ? (c[2] / 1000 - mid[2]) * facing >= 0 : (c[2] / 1000 - mid[2]) * facing < 0));
    const i = defs.findIndex(fits);
    if (i >= 0) of[t] = i;
    else { if (rest < 0) { rest = names.length; names.push("rest"); } of[t] = rest; }
  }
  return { of, names, rest };
}

/** A place in words, by thirds of the model's box: "Visor · high, left, front". */
export function placeWords(m, p, region, ru, front = "+Z") {
  const facing = front === "-Z" ? -1 : 1, span = [0, 1, 2].map((k) => Math.max(m.box.max[k] - m.box.min[k], m.size * 1e-6));
  const rel = [0, 1, 2].map((k) => (p[k] - (m.box.min[k] + m.box.max[k]) / 2) / span[k]);
  const third = (v, lo, mid, hi) => (v < -1 / 6 ? lo : v > 1 / 6 ? hi : mid);
  const w = ru
    ? [third(rel[1], "низ", "середина по высоте", "верх"), third(rel[0] * facing, "справа", "по центру", "слева"), third(rel[2] * facing, "сзади", "посередине", "спереди")]
    : [third(rel[1], "low", "mid-height", "high"), third(rel[0] * facing, "right", "centre", "left"), third(rel[2] * facing, "back", "mid-depth", "front")];
  return `${region} · ${w.join(", ")}`;
}
