import { glb, box } from "../_lib/glb.js";
import { measure } from "./silhouette.js";
import { readGLB, writeGLB } from "../_lib/vertices.js";
import { reducer, opposed } from "./geometry.js";
import { conflicts } from "./layers.js";

// A flat rim surrounding a smooth bump. From +Z a flattened bump looks perfect.
export function patch(n, height = 0, skin = false) {
  const positions = [], indices = [], normals = [], uvs = [], joints = [], weights = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = 2*i/n-1, y = 2*j/n-1;
    positions.push(x, y, height*(1-x*x)*(1-y*y));
    const dx = 2*x*height*(1-y*y), dy = 2*y*height*(1-x*x), len = Math.hypot(dx,dy,1);
    normals.push(dx/len, dy/len, 1/len);
    uvs.push(i/n,j/n);
    if (skin) {
      // The slots alternate but the bone weights only change at the centre.
      const flip = (i+j)%2, w = x < 0 ? 0.9 : 0.1;
      joints.push(flip,1-flip,0,0);
      weights.push(flip ? 1-w : w,flip ? w : 1-w,0,0);
    }
    const a = i + j*(n+1), b = a+n+1;
    if (i < n && j < n) indices.push(a,a+1,b,b,a+1,b+1);
  }
  return { name: "patch", positions, indices, normals, uvs, ...(skin ? { joints, weights } : {}) };
}

export const bump = () => glb([patch(24,0.65)]);
const tight = { sizes: [96], error: 24, silhouette: { pixels: 0, retry: false } };
const noSavings = { verdict: "look", finds: { reduction: 1 } };
const good = { verdict: "clean" };
const bones = [{name:"base",at:[0,0,0]}, {name:"tip",at:[1,0,0],parent:0}];
function unreferenced() {
  const m = patch(24,0,true);
  m.positions.push(0,0,0);
  m.normals.push(0,0,1);
  m.uvs.push(0.5,0.5);
  m.joints.push(0,0,0,0);
  m.weights.push(0,0,0,0);
  return glb([m],bones);
}
function repeated() {
  const m = patch(12,0,true);
  m.joints = [];
  m.weights = [];
  for (let i = 0; i < m.positions.length/3; i++) {
    m.joints.push(0,0,1,1);
    m.weights.push(i%2 ? 0.3 : 0.5,0.1,i%2 ? 0.4 : 0.2,0.2);
  }
  return glb([m],bones);
}

// Exercise the writer directly as the standard sample runner checks the report only.
function boundary(n) {
  const m = patch(255);
  if (n === 65535) m.indices.length -= 3;
  const src = readGLB(glb([m])), packed = writeGLB(src,[src.parts[0].indices]);
  const parsed = readGLB(packed), p = parsed.parts[0], attr = parsed.doc.meshes[0].primitives[0];
  const type = parsed.doc.accessors[attr.indices].componentType;
  if (p.count !== n || type !== (n === 65535 ? 5123 : 5125) || (type === 5123 && p.indices.includes(65535)))
    throw new Error("Index type or vertex count changed at the 16-bit boundary");
  return packed;
}
const one = (name, binary, set, expect) => ({
  name, make: async kit => [await kit.file("shape.glb",binary())], set, expect
});
function modified(fn,bytes = bump()) {
  const n = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20,20+n).toString());
  fn(doc);
  const chars = Buffer.from(JSON.stringify(doc)), padded = Buffer.alloc(Math.ceil(chars.length/4)*4,32);
  padded.set(chars);
  const out = Buffer.concat([bytes.subarray(0,20),padded,bytes.subarray(20+n)]);
  out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(padded.length,12);
  return out;
}

// Flip one half of an open sheet. Compare the same two masks with and
// without face culling, even if a future simplifier never creates such a flip.
function winding(double) {
  const pos = new Float32Array([-0.5,-0.5,0, 0.5,-0.5,0, 0.5,0.5,0, -0.5,0.5,0]);
  const model = { parts:[{ indices:[0,1,2,0,2,3], double }], items:[{ index:0, pos }] };
  const mask = measure(model,[[0,1,2,0,3,2]],64,{ samples:2,views:1,silhouette:true }).outline;
  if (!mask || (mask.error > 1) !== !double) throw new Error("Face culling mismatch on the flipped triangle");
  return modified(d => { d.materials[0].doubleSided = double; });
}

export function groove(depth) {
  const front = patch(24);
  for (let i = 0; i < front.positions.length; i += 3) {
    if (Math.abs(front.positions[i]) < 0.2 && Math.abs(front.positions[i+1]) < 0.6)
      front.positions[i+2] = -depth;
  }
  const walls = box([2,2,2],[0,0,-1]);
  walls.indices.splice(24,6);
  return glb([front,walls]);
}

const relief = { sizes:[300],error:12,silhouette:{views:1,retry:false},depth:{on:true,pixels:1} };

// Every triangle owns three vertices, as on a flat-shaded export.
function faceted(radius,center,steps = 6) {
  const positions = [], indices = [], normals = [];
  function point(i,j) {
    const b = j*Math.PI/steps, a = (i%(2*steps))*Math.PI/steps;
    return j === 0 || j === steps ? [0,j ? -1 : 1,0] :
      [Math.sin(b)*Math.cos(a),Math.cos(b),Math.sin(b)*Math.sin(a)];
  }
  function face(a,b,c) {
    const u = b.map((x,k) => x-a[k]), v = c.map((x,k) => x-a[k]);
    const n = [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const len = Math.hypot(...n);
    for (const p of [a,b,c]) {
      indices.push(indices.length);
      positions.push(...p.map((x,k) => center[k]+radius[k]*x));
      normals.push(...n.map(x => x/len));
    }
  }
  for (let j = 0; j < steps; j++) for (let i = 0; i < 2*steps; i++) {
    const a = point(i,j), b = point(i+1,j), c = point(i,j+1), d = point(i+1,j+1);
    if (j) face(a,b,c);
    if (j < steps-1) face(c,b,d);
  }
  return { name:"facets",positions,indices,normals };
}
export const flatBall = () => glb([faceted([1,1,1],[0,0,0],24)]);
// The two faces of a corrugation have normals more than 90 degrees apart.
// Flattening across a crease can leave the light on the wrong side of a new face.
export function pleats() {
  const positions=[],indices=[],normals=[];
  for (let i=0;i<32;i++) {
    const h=i%2 ? 0.125 : 0;
    for (let j=0;j<20;j++) {
      const a=[i/16-1,j/10-1,h],b=[(i+1)/16-1,j/10-1,0.125-h];
      const c=[a[0],(j+1)/10-1,a[2]],d=[b[0],(j+1)/10-1,b[2]];
      for (const p of [a,b,c,c,b,d]) {
        indices.push(indices.length);
        positions.push(...p);
        normals.push((h?2:-2)/Math.sqrt(5),0,1/Math.sqrt(5));
      }
    }
  }
  return glb([{positions,indices,normals,name:"Pleats"}]);
}
async function foldedNormals(kit) {
  const bytes = pleats(), source=readGLB(bytes), part=source.parts[0];
  const check = (p,ids) => {
    let bad=0;
    opposed(p,ids,()=>bad++);
    return bad;
  };
  // Two points retained from the left face, one point on the right face.
  if (check(part,part.indices)!==0 || check(part,[1,121,5])!==1)
    throw new Error("Missing opposition on a known fold");
  part.scale=1;
  const simplify = await reducer({parts:source.parts,span:2},{normal:0,uv:0,borders:true,seams:"screen"});
  for (const size of [100,40,12]) {
    const copy=readGLB(writeGLB(source,simplify(1/size))).parts[0];
    if (check(copy,copy.indices)) throw new Error("A corner normal pair opposes a simplified face");
  }
  return [await kit.file("fold.glb",bytes)];
}
export function assembly() {
  const pieces = [faceted([0.38,0.42,0.24],[0,0,0],18),faceted([0.27,0.24,0.25],[0,0.6,0],16)];
  for (const side of [-1,1]) for (const [x,y] of [[0.52,0.22],[0.59,-0.16],[0.18,-0.54],[0.2,-0.92]]) {
    pieces.push(faceted([0.12,0.24,0.13],[x*side,y,0],22));
  }
  return glb(pieces);
}

// Shift only the front tile. The same screen point used to jump 180 pixels.
function occlusion(shift) {
  const corners = (x,r,z) => [x-r,-r,z,x+r,-r,z,x+r,r,z,x-r,r,z];
  const pos = new Float32Array([...corners(0,0.5,-0.3),...corners(0,0.2,0.3),...corners(shift/300,0.2,0.3)]);
  const back = [0,1,2,0,2,3], old = [...back,4,5,6,4,6,7], next = [...back,8,9,10,8,10,11];
  const model = { parts:[{indices:old,double:false}],items:[{index:0,pos}] };
  const depth = (a,b,radius) => {
    model.parts[0].indices = a;
    return measure(model,[b],300,{views:1,samples:2,depth:true,radius}).depth.error;
  };
  if (depth(old,next,0)<175 || depth(old,next,1)>0.001 ||
      depth(old,back,1)<175 || depth(back,old,1)<175)
    throw new Error("Depth should tolerate an edge shift but detect missing and added layers");
  pos.set(corners(0,0.2,-0.3));
  if (depth(old,next,1)>0.001 || depth(next,old,1)>0.001)
    throw new Error("A newly exposed sliver of a formerly invisible layer is not a lost ridge");
  return groove(0);
}

async function materialLine(kit) {
  const left = patch(24), right = patch(24);
  for (let i = 0; i < left.positions.length; i += 3) {
    left.positions[i] = (left.positions[i]-1)/2;
    right.positions[i] = (right.positions[i]+1)/2;
  }
  const bytes = modified(doc => {
    doc.materials.push({name:"second"});
    doc.meshes[1].primitives[0].material = 1;
    doc.meshes[0].primitives.push(doc.meshes.pop().primitives[0]);
    doc.nodes.pop();
    doc.scenes[0].nodes.pop();
  },glb([left,right]));
  const {parts} = readGLB(bytes);
  for (const p of parts) p.scale = 1;
  const simplify = await reducer({parts,span:2},{normal:0.25,uv:1,borders:true,seams:"screen"});
  const packed = readGLB(writeGLB(readGLB(bytes),simplify(1/40)));
  const sides = packed.parts.map(p => [...new Set(p.indices)].flatMap(i =>
    p.positions[3*i] === 0 ? [p.positions[3*i+1]] : []).sort((a,b) => a-b));
  if (sides[0].length < 2 || sides[0].length >= 25 || String(sides[0]) !== String(sides[1]))
    throw new Error("The shared material line must simplify on both sides together");
  return [await kit.file("two.glb",bytes)];
}
const openPatch = () => glb([patch(158,0.65),box([0.03,0.02,0.03],[1.2,0.2,0.1])]);
function closedPatch() {
  const walls = box([2,2,2],[0,0,-1]);
  walls.indices.splice(24,6);
  return glb([patch(158,0.65),walls,box([0.03,0.02,0.03],[1.2,0.2,0.1])]);
}
// A curved cover sits over a small, parallel insert. The loose budget flattens
// the cover onto the insert. Increasing the distance must leave it alone.
function modelAt(z,{opposite=false,skip=false}={}) {
  const cover=patch(12,.009), tile=patch(1);
  tile.positions=tile.positions.map((x,i)=>i%3===2 ? z : x*.28);
  if (opposite) {
    tile.indices.reverse();
    tile.normals=tile.normals.map(x=>-x);
  }
  const bytes=modified(doc=>{
    if (opposite) {
      doc.materials.push({doubleSided:true});
      doc.meshes[1].primitives[0].material=1;
    }
    if (skip) {
      doc.meshes.unshift({primitives:[]},{primitives:[]});
      for (const node of doc.nodes) node.mesh+=2;
    }
  },glb([cover,tile]));
  const {parts}=readGLB(bytes);
  for (const p of parts) p.scale=1;
  const items=parts.map((p,index)=>({index,pos:Float64Array.from(p.positions,x=>x/2)}));
  return {bytes,parts,items,span:2};
}

async function layerLevel(model,layerGap) {
  const opts={borders:true,seams:"screen",uv:0,normal:0,layerAngle:10};
  return (await reducer(model,{...opts,layerGap}))(1/40);
}

async function layers(kit) {
  const near=modelAt(-.0003), far=modelAt(-.02);
  const raw=await layerLevel(near,0), safe=await layerLevel(near,1.073);
  if (!conflicts(near,raw,1.073,10).has(0)) throw new Error("Missing unguarded depth conflict");
  if (conflicts(near,safe,1.073,10).size || !safe.guarded) throw new Error("New depth conflict");
  if ((await layerLevel(far,1.073)).guarded) throw new Error("Separated layers retried");
  // The cover is the first reducer even when its mesh number is 2.
  const skipped=modelAt(-.0003,{skip:true});
  const retried=await layerLevel(skipped,1.073);
  if (retried.guarded!==safe.guarded || retried.some((ids,k)=>ids.length!==safe[k].length) ||
      conflicts(skipped,retried,1.073,10).size) throw new Error("A skipped mesh shifted the retry");
  return [await kit.file("cover.glb",near.bytes)];
}

async function twoSidedLayer(kit) {
  const model=modelAt(-.0003,{opposite:true});
  const raw=await layerLevel(model,0), safe=await layerLevel(model,1.073);
  if (!conflicts(model,raw,1.073,10).has(0)) throw new Error("Missed double-sided insert");
  if (conflicts(model,safe,1.073,10).size || !safe.guarded) throw new Error("Double-sided conflict remains");
  model.parts[1].double=false;
  if (conflicts(model,raw,1.073,10).size) throw new Error("Opposite one-sided layers retried");
  return [await kit.file("two-sided.glb",model.bytes)];
}

// A plate that lies on another one in the source already: no level brings that about, so it is simplified as ever.
async function resting(kit) {
  const cover=patch(24), tile=patch(6);
  tile.positions=tile.positions.map((x,i)=>i%3===2 ? -.0003 : x*.28);
  return [await kit.file("resting.glb",glb([cover,tile]))];
}

// Force the candidate indices so the regression does not depend on which
// collapses meshoptimizer happens to choose on a five-vertex cover.
function checkContact(meshes,levels,bad) {
  const bytes=glb(meshes), {parts}=readGLB(bytes);
  const items=parts.map((p,index)=>({index,pos:p.positions}));
  const ids=parts.map((p,i)=>levels[i] ?? p.indices);
  const found=conflicts({items,parts,span:1},ids,1.073,10);
  if (found.size!==bad.length || bad.some(i=>!found.has(i)))
    throw new Error(`Expected new contact on [${bad}], got [${[...found]}]`);
  return bytes;
}

const flat=[0,1,2,2,1,3];
const tent=(height,z=0)=>({
  positions:[-.5,-.5,z, .5,-.5,z, -.5,.5,z, .5,.5,z, 0,0,z+height],
  indices:[0,1,4, 1,3,4, 3,2,4, 2,0,4]
});

function twoPads() {
  // Both pads belong to one part. On the left the gap was already 0.7 mm.
  // On the right flattening the cover changes it from 5.3 mm to 0.3 mm.
  const pads={positions:[],indices:[]}, cover=tent(.01);
  for (const x of [-.48,.25]) {
    const first=pads.positions.length/3;
    for (const y of [-.004,.004]) for (const dx of [-.004,.004]) pads.positions.push(x+dx,y,-.0003);
    pads.indices.push(...flat.map(i=>first+i));
    if (!first) checkContact([cover,pads],[flat],[]);
  }
  return checkContact([cover,pads],[flat],[0]);
}

function changedLayers() {
  // Each surface moved less than the tolerance, but they started farther apart.
  return checkContact([tent(.0007),tent(-.0007,-.0003)],[flat,flat],[0,1]);
}

function secondProbe() {
  // The centroid was in contact already. The next probe is on a raised point.
  const cap={positions:[0,0,0, 1,0,0, 0,1,0, .15,.15,.0014],indices:[0,1,3, 1,2,3, 2,0,3]};
  const pad={positions:[0,0,-.0003, 1,0,-.0003, 0,1,-.0003],indices:[0,1,2]};
  return checkContact([cap,pad],[[0,1,2]],[0]);
}

export default [
  one("new contact beside an existing pad",twoPads,{sizes:[40],reduction:false},good),
  one("both layers approach each other",changedLayers,{sizes:[40],reduction:false},good),
  one("old contact at first probe only",secondProbe,{sizes:[40],reduction:false},good),
  {name:"a plate on another one in the source",make:resting,set:{sizes:[40],silhouette:false,reduction:{least:90}},expect:good},
  {name:"two layers at forty pixels",make:layers,set:{normal:0,uv:0,sizes:[40],reduction:false},expect:good},
  {name:"opposite insert with a double-sided material",make:twoSidedLayer,set:{normal:0,uv:0,sizes:[40],reduction:false},expect:good},
  {name:"corner normals on sharp pleats",make:foldedNormals,set:{normal:0,sizes:[100,40],reduction:false},expect:good},
  one("flat shaded sphere",flatBall,{sizes:[64],reduction:{least:30}},good),
  one("lock every hard edge",flatBall,{sizes:[64],seams:"lock"},noSavings),
  one("faceted assembly at forty pixels",assembly,{sizes:[40],reduction:{least:70}},good),
  {name:"shared material and UV line",make:materialLine,set:{sizes:[40],reduction:{least:50}},expect:good},
  one("occlusion shift inside a pixel",() => occlusion(0.75),relief,good),
  one("flipped sheet with face culling",() => winding(false),{sizes:[96],silhouette:{views:1}},good),
  one("flipped sheet with double sided material",() => winding(true),{sizes:[96],silhouette:{views:1}},good),
  one("two centimetre groove disappears inside outline",() => groove(0.02),relief,
    { verdict:"look",finds:{depth:1} }),
  one("flat face on same cube",() => groove(0),relief,good),
  one("depth alone detects the groove",() => groove(0.02),{...relief,silhouette:false},
    { verdict:"look",finds:{depth:1} }),
  one("a peak lost from the side", bump, tight, { verdict: "fault", finds: { silhouette: 1 } }),
  one("same loss with silhouette disabled", bump, { ...tight, silhouette: false }, good),
  one("restore the peak to meet zero tolerance", bump,
    { ...tight, silhouette: { pixels: 0 }, reduction: false }, good),
  one("flat interior can be reduced without moving the rim", () => glb([patch(24)]),
    { sizes: [120], reduction: { least: 60 }, silhouette: { pixels: 0 } }, good),
  one("split cube has no disposable vertices", () => glb([box([1,1,1])]), { sizes: [96] }, noSavings),
  one("an intentionally unchanged level", () => glb([box([1,1,1])]),
    { sizes: [96], reduction: { least: 0 } }, good),
  one("bone slots are permuted on alternate vertices", () => glb([patch(24,0,true)],bones),
    { sizes: [180,90], weightStep: 0, reduction: { least: 45 } }, good),
  one("unused vertex without weights",unreferenced,{ sizes:[90] },good),
  one("duplicate joint slots hide a weight change",repeated,{ sizes:[90] },noSavings),
  one("65535 surviving vertices",() => boundary(65535),{sizes:[96]},good),
  one("65536 surviving vertices",() => boundary(65536),{sizes:[96]},good),
  one("edge-on sheet has no samples", () => modified(d => { d.nodes[0].scale = [1,0,1]; }),
    { sizes: [64], silhouette: { views: 1 }, reduction: false }, { verdict: "partly", unchecked: ["silhouette"] }),
  one("the same sheet is visible from above", () => modified(d => { d.nodes[0].scale = [1,0,1]; }),
    { sizes: [64], silhouette: { views: 3 }, reduction: false }, good),
  one("corrupt index stream", () => modified(d => { d.accessors.at(-1).count *= 2; }),
    {}, { verdict: "partly", unchecked: ["silhouette","reduction"] }),
  one("compressed geometry needs decoding", () => modified(d => { d.extensionsUsed = ["KHR_draco_mesh_compression"]; }),
    {}, { verdict: "partly", unchecked: ["silhouette","reduction"] }),
  one("switches in the wrong order", bump, { sizes: [48,96] }, { wrong: "decreasing" }),
  one("a fractional number of views", bump, { silhouette: { views: 1.5 } }, { wrong: "integer" }),
  one("grazing view exposes a thin sliver",openPatch,
    {sizes:[240],silhouette:{retry:false}},{verdict:"fault",finds:{silhouette:1}}),
  one("50k triangles with a small detached box", closedPatch,
    { reduction: { least: 50 } }, good)
];
