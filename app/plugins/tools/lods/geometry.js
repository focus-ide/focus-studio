import { requireData } from "../_lib/vertices.js";
import { conflicts } from "./layers.js";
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
      if (part.attrs.NORMAL) {
        part.normalFrames ??= [];
        part.normalFrames.push(new T.Matrix3().getNormalMatrix(world).elements);
      }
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

const LOCK = 1, PROTECT = 2;
function different(stream,i,j) {
  for (let k = 0; k < stream.n; k++) if (stream.value(i,k) !== stream.value(j,k)) return true;
  return false;
}

// Keep UV and material sides distinct. A protected pair may collapse along
// a seam together. A locked pair cannot move at all.
function classify(parts,offsets,locks,mode) {
  const seen = new Map(), aliases = [];
  for (const [k,p] of parts.entries()) {
    const join = Int32Array.from({ length:p.count },(_,i) => i);
    aliases.push(join);
    const uv = Object.keys(p.attrs).filter(s => s.startsWith("TEXCOORD_")).map(s => p.attrs[s]);
    const rig = [...p.weights.flat(),...p.targets.map(t => t.POSITION).filter(Boolean)];
    for (let i = 0; i < p.count; i++) {
      if (!p.used[i]) continue;
      const x = 3*i, a = p.positions, key = `${a[x]},${a[x+1]},${a[x+2]}`;
      const id = offsets[k]+i, ref = seen.get(key);
      if (!ref) { seen.set(key,{k,i,id}); continue; }
      if (ref.k === k) join[i] = ref.i;
      const fixed = mode === "lock" || (ref.k === k && rig.some(s => different(s,i,ref.i)));
      const flag = fixed ? LOCK : ref.k !== k || uv.some(s => different(s,i,ref.i)) ? PROTECT : 0;
      locks[id] |= flag;
      locks[ref.id] |= flag;
    }
  }
  return aliases;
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
function islands(part,parent) {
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

function attributes(parts, offsets, count, set) {
  const columns = [], weights = [], known = new Set();
  for (const p of parts) for (const [key, s] of Object.entries(p.attrs)) {
    const w = key === "NORMAL" ? set.normal : key.startsWith("TEXCOORD_") ? set.uv : 0;
    if (!w || known.has(key)) continue;
    known.add(key);
    requireData(columns.length + s.n <= 32, "format");
    for (let k = 0; k < s.n; k++) {
      columns.push([key,k]);
      weights.push(w);
    }
  }
  if (!columns.length) weights.push(0);
  const data = new Float32Array(count * weights.length);
  for (const [k,p] of parts.entries()) for (const [j,[name,axis]] of columns.entries()) {
    const s = p.attrs[name];
    if (s) for (let i = 0; i < p.count; i++) data[(offsets[k]+i)*weights.length+j] = s.value(i,axis);
  }
  return { data, weights };
}

// Test stored corner normals under each instance's inverse-transpose transform.
// The original mesh may already have bad faces. Never change its vertex attributes.
export function opposed(part,ids,visit) {
  const normal = part.attrs.NORMAL, p = part.positions;
  if (!normal) return;
  for (let k=0;k<ids.length;k+=3) {
    const a=3*ids[k], b=3*ids[k+1], c=3*ids[k+2];
    const u=p[b]-p[a], v=p[b+1]-p[a+1], w=p[b+2]-p[a+2];
    const x=p[c]-p[a], y=p[c+1]-p[a+1], z=p[c+2]-p[a+2];
    const nx=v*z-w*y, ny=w*x-u*z, nz=u*y-v*x;
    for (const m of part.normalFrames ?? [[1,0,0,0,1,0,0,0,1]]) {
      const fx=m[0]*nx+m[3]*ny+m[6]*nz, fy=m[1]*nx+m[4]*ny+m[7]*nz, fz=m[2]*nx+m[5]*ny+m[8]*nz;
      const size2 = fx*fx+fy*fy+fz*fz;
      let reversed = 0;
      for (let j=k;j<k+3;j++) {
        const i=ids[j], a=normal.value(i,0), b=normal.value(i,1), c=normal.value(i,2);
        const dx=m[0]*a+m[3]*b+m[6]*c, dy=m[1]*a+m[4]*b+m[7]*c, dz=m[2]*a+m[5]*b+m[8]*c;
        const dot = dx*fx+dy*fy+dz*fz;
        // A small margin accommodates roundoff when a DCC loads the file.
        if (dot<0 && dot*dot>0.19**2*size2*(dx*dx+dy*dy+dz*dz)) reversed++;
      }
      if (reversed>=2) {
        visit(ids[k],ids[k+1],ids[k+2]);
        break;
      }
    }
  }
}

function protectFold(parts,levels,offsets,locks) {
  const pinned = new Set();
  const key = (p,i) => [p.positions[3*i],p.positions[3*i+1],p.positions[3*i+2]].join(",");
  for (const [k,p] of parts.entries()) {
    if (p.indices===levels[k]) continue;
    opposed(p,levels[k],(a,b,c)=>{
      if (!p.originalOpposed) {
        p.originalOpposed = new Set();
        opposed(p,p.indices,(i,j,k)=>p.originalOpposed.add([i,j,k].join(",")));
      }
      if (!p.originalOpposed.has([a,b,c].join(",")))
        for (const i of [a,b,c]) pinned.add(key(p,i));
    });
  }
  if (!pinned.size) return false;
  // Pin a one-ring neighbourhood across all matching UV and material splits.
  const ring = new Set();
  for (const p of parts) {
    const marked = new Uint8Array(p.count), ids = p.indices;
    for (let i=0;i<p.count;i++) if (p.used[i] && pinned.has(key(p,i))) marked[i]=1;
    for (let i=0;i<ids.length;i+=3) {
      if (!marked[ids[i]] && !marked[ids[i+1]] && !marked[ids[i+2]]) continue;
      for (let j=i;j<i+3;j++) ring.add(key(p,ids[j]));
    }
  }
  for (const [k,p] of parts.entries())
    for (let i=0;i<p.count;i++) if (p.used[i] && ring.has(key(p,i))) locks[offsets[k]+i] |= LOCK;
  return true;
}

// Submit all primitives of a mesh together. Two independent simplifications
// can otherwise choose different points along the same material boundary.
function meshReducer(parts,set,span) {
  const offsets = [], original = parts.map(p => p.indices);
  let count = 0, length = 0, scale = 0;
  for (const p of parts) {
    offsets.push(count);
    count += p.count;
    length += p.indices.length;
    scale = Math.max(scale,p.scale);
  }
  const positions = new Float32Array(3*count), indices = new Uint32Array(length);
  const locks = new Uint8Array(count), owner = new Uint32Array(count);
  let at = 0;
  for (const [k,p] of parts.entries()) {
    const start = offsets[k];
    positions.set(p.positions,3*start);
    owner.fill(k,start,start+p.count);
    for (const i of p.indices) indices[at++] = i+start;
    p.locks = locks.subarray(start,start+p.count);
    skinLocks(p,set.weightStep);
  }
  const aliases = classify(parts,offsets,locks,set.seams);
  const keep = parts.map((p,i) => islands(p,aliases[i]));
  const { data, weights } = attributes(parts,offsets,count,set);
  const flags = ["PreserveFolds"];
  if (set.borders) flags.push("LockBorder");
  if (set.seams === "screen") flags.push("Permissive");
  if (parts.some(p => p.used.includes(0))) flags.push("Sparse");
  const size = scale * simplify.getScale(positions,3) / span;
  function candidate(tolerance,pins) {
    if (!size || !tolerance || length <= 3) return original;
    const [ids] = simplify.simplifyWithAttributes(indices,positions,3,data,weights.length,
      weights,pins,3,tolerance/size,flags);
    if (parts.length === 1) return [keep[0](ids)];
    const local = parts.map(() => []);
    for (let i = 0; i < ids.length; i += 3) {
      const k = owner[ids[i]], base = offsets[k];
      if (owner[ids[i+1]] !== k || owner[ids[i+2]] !== k) return original;
      local[k].push(ids[i]-base,ids[i+1]-base,ids[i+2]-base);
    }
    return local.map((list,i) => keep[i](new Uint32Array(list)));
  }
  return tolerance => {
    const pins = locks.slice();
    for (let pass=0;pass<5;pass++) {
      const result = candidate(tolerance,pins);
      if (!protectFold(parts,result,offsets,pins)) return result;
      if (pass>=2) tolerance *= 0.5;
    }
    return original;
  };
}

export async function reducer(model, set) {
  requireData(simplify.supported, "wasm");
  await simplify.ready;
  const groups = new Map();
  for (const p of model.parts) {
    if (!groups.has(p.mesh)) groups.set(p.mesh,[]);
    groups.get(p.mesh).push(p);
  }
  const grouped = [...groups.values()];
  const reduce = grouped.map(parts => meshReducer(parts,set,model.span));
  // levels.flat() skips meshes with no primitives. Use the same dense order here.
  const groupOf = grouped.flatMap((parts,k) => parts.map(() => k));
  return tolerance => {
    const levels = reduce.map(f => f(tolerance));
    const attempts = new Map();
    for (let pass=0; ; pass++) {
      const ids = levels.flat();
      const bad = conflicts(model,ids,set.layerGap,set.layerAngle);
      if (!bad.size) {
        if (attempts.size) ids.guarded=attempts.size;
        return ids;
      }
      // Rebuild only affected meshes. Keep their material boundaries together.
      // A replacement may touch another mesh, so check the whole pose again.
      if (pass===6) {
        const source = model.parts.map(p=>p.indices);
        source.guarded=reduce.length;
        return source;
      }
      for (const mesh of new Set(Array.from(bad,k=>groupOf[k]))) {
        const step = (attempts.get(mesh) ?? 0)+1;
        attempts.set(mesh,step);
        levels[mesh] = reduce[mesh](step>=3 ? 0 : tolerance/2**step);
      }
    }
  };
}
