import { requireData } from "./glb.js";
import { MeshoptSimplifier as simplify } from "./vendor/meshopt_simplifier.js";

function nodesInScene(doc, T) {
  const transforms = new Map(), nodes = doc.nodes;
  function walk(id, parent) {
    const node = nodes[id];
    requireData(node && !transforms.has(id));
    const local = node.matrix ? new T.Matrix4().fromArray(node.matrix) : new T.Matrix4().compose(
      new T.Vector3(...(node.translation ?? [0,0,0])), new T.Quaternion(...(node.rotation ?? [0,0,0,1])),
      new T.Vector3(...(node.scale ?? [1,1,1])));
    const m = parent.clone().multiply(local);
    transforms.set(id, m);
    for (const child of node.children ?? []) walk(child, m);
  }
  for (const root of doc.scenes[doc.scene ?? 0].nodes) walk(root, new T.Matrix4());
  return transforms;
}

function bones(source, skin, transforms, T) {
  const bind = skin.inverseBindMatrices == null ? null : source.accessor(skin.inverseBindMatrices);
  requireData(!bind || (bind.n === 16 && bind.a.count === skin.joints.length));
  return skin.joints.map((id, i) => {
    requireData(transforms.has(id));
    const m = transforms.get(id).clone();
    if (bind) m.multiply(new T.Matrix4().fromArray(Array.from({ length: 16 }, (_, k) => bind.value(i,k))));
    return m;
  });
}

// Use node defaults, including morph weights and skin matrices, before projecting.
function worldVertices(part, world, joints, factors, T, box) {
  const pos = new T.Vector3(), scaled = pos.clone(), result = pos.clone(), out = new Float64Array(part.positions.length);
  for (let i = 0; i < part.count; i++) {
    if (!part.used[i]) continue;
    pos.fromArray(part.positions, i * 3);
    for (const [j, t] of part.targets.entries()) if (factors[j] && t.POSITION) {
      scaled.set(t.POSITION.value(i,0), t.POSITION.value(i,1), t.POSITION.value(i,2));
      pos.addScaledVector(scaled, factors[j]);
    }
    if (!joints) result.copy(pos).applyMatrix4(world);
    else {
      result.set(0,0,0);
      let total = 0;
      for (const [weights, ids] of part.weights) for (let j = 0; j < 4; j++) {
        const w = weights.value(i,j), m = joints[ids.get(i,j)];
        if (!w) continue;
        requireData(w > 0 && m);
        total += w;
        result.addScaledVector(scaled.copy(pos).applyMatrix4(m), w);
      }
      requireData(total > 0);
      result.divideScalar(total);
    }
    result.toArray(out, i * 3);
  }
  for (const i of part.indices) box.expandByPoint(result.fromArray(out, i * 3));
  return out;
}

export function scene(source, T) {
  const { doc, parts } = source, transforms = nodesInScene(doc, T);
  const items = [], box = new T.Box3(), groups = doc.meshes.map(() => []);
  parts.forEach((p,i) => { groups[p.mesh].push(i); p.scale = 0; });
  for (const [id, world] of transforms) {
    const node = doc.nodes[id];
    if (node.mesh == null) continue;
    const joints = node.skin == null ? null : bones(source, doc.skins[node.skin], transforms, T);
    for (const index of groups[node.mesh]) {
      const part = parts[index];
      const pos = worldVertices(part, world, joints, node.weights ?? doc.meshes[node.mesh].weights ?? [], T, box);
      for (const m of joints ?? [world]) part.scale = Math.max(part.scale, m.getMaxScaleOnAxis());
      items.push({ index, pos, mirrored: world.determinant() < 0 });
    }
  }
  const span = Math.max(...box.getSize(new T.Vector3()).toArray()), center = box.getCenter(new T.Vector3()).toArray();
  requireData(items.length && Number.isFinite(span) && span > 0, "empty");
  for (const item of items) {
    for (let i = 0; i < item.pos.length; i++) item.pos[i] = (item.pos[i] - center[i % 3]) / span;
  }
  return { items, span, parts };
}

// Lock splits at UV/material/normal seams, even when borders may move.
function lockSplits(part, seen) {
  const p = part.positions;
  part.locks = new Uint8Array(part.count);
  for (let i = 0; i < part.count; i++) {
    if (!part.used[i]) continue;
    const v = 3 * i, key = `${p[v]},${p[v+1]},${p[v+2]}`;
    const old = seen.get(key);
    if (old) old.locks[old.index] = part.locks[i] = 1;
    else seen.set(key, { locks: part.locks, index: i });
  }
}

// Compare influence by joint number, since each vertex may order its four slots differently.
function skinLocks(part, step) {
  if (!part.weights.length) return;
  const byBone = Array.from({ length: part.count }, (_, i) => {
    if (!part.used[i]) return null;
    const influence = new Map();
    for (const [w,j] of part.weights) for (let k = 0; k < 4; k++) {
      const joint = j.get(i,k), weight = w.value(i,k);
      if (weight) influence.set(joint, (influence.get(joint) ?? 0) + weight);
    }
    return influence;
  });
  const changed = (a,b) => {
    for (const [bone,w] of a) if (Math.abs(w - (b.get(bone) ?? 0)) > step) return true;
    return false;
  };
  const ids = part.indices;
  for (let k = 0; k < ids.length; k++) {
    const a = ids[k], b = ids[k % 3 === 2 ? k - 2 : k + 1];
    if (changed(byBone[a],byBone[b]) || changed(byBone[b],byBone[a])) part.locks[a] = part.locks[b] = 1;
  }
}

// Keep at least one original triangle on every separate island.
function islands(part) {
  const parent = Int32Array.from({ length: part.count }, (_, i) => i);
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  const idx = part.indices;
  for (let i = 0; i < idx.length; i += 3) {
    const a = root(idx[i]);
    parent[root(idx[i+1])] = parent[root(idx[i+2])] = a;
  }
  const roots = new Set();
  for (let i = 0; i < idx.length; i += 3) roots.add(root(idx[i]));
  return ids => {
    const missing = new Set(roots);
    for (let i = 0; i < ids.length && missing.size; i += 3) missing.delete(root(ids[i]));
    if (!missing.size) return ids;
    const restore = [];
    for (let i = 0; i < idx.length; i += 3) if (missing.has(root(idx[i]))) restore.push(idx[i],idx[i+1],idx[i+2]);
    const combined = new Uint32Array(ids.length + restore.length);
    combined.set(ids);
    combined.set(restore,ids.length);
    return combined;
  };
}

function attributes(part, set) {
  const columns = [], weights = [];
  for (const [key, s] of Object.entries(part.attrs)) {
    const w = key === "NORMAL" ? set.normal : key.startsWith("TEXCOORD_") ? set.uv : 0;
    if (!w) continue;
    requireData(columns.length + s.n <= 32, "format");
    for (let k = 0; k < s.n; k++) {
      columns.push(i => s.value(i,k));
      weights.push(w);
    }
  }
  if (!columns.length) { columns.push(() => 0); weights.push(0); }
  const data = new Float32Array(part.count * columns.length);
  for (let i = 0; i < part.count; i++) for (let k = 0; k < columns.length; k++) data[i*columns.length+k] = columns[k](i);
  return { data, weights };
}

export async function reducer(model, set) {
  requireData(simplify.supported, "wasm");
  await simplify.ready;
  const flags = ["PreserveFolds"];
  if (set.borders) flags.push("LockBorder");
  let previous, splits;
  const reduce = model.parts.map(p => {
    if (previous !== p.mesh) { splits = new Map(); previous = p.mesh; }
    lockSplits(p,splits);
    skinLocks(p,set.weightStep);
    const keep = islands(p), { data, weights } = attributes(p,set);
    const active = p.used.includes(0) ? flags.concat("Sparse") : flags;
    const size = p.scale * simplify.getScale(p.positions, 3) / model.span;
    return tolerance => {
      if (!size || !tolerance || p.indices.length <= 3) return p.indices;
      const [ids] = simplify.simplifyWithAttributes(p.indices, p.positions, 3, data, weights.length,
        weights, p.locks, 3, tolerance / size, active);
      return keep(ids);
    };
  });
  return tolerance => reduce.map(f => f(tolerance));
}
