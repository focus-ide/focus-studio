// Guard against new depth conflicts within or between meshes in the initial pose.
// The source and a level share vertex IDs. An unchanged pair is outside this guard.
function originalFaces(p) {
  const keys = new Set(), ids = p.indices;
  for (let i=0; i<ids.length; i+=3) keys.add(faceKey(ids[i], ids[i+1], ids[i+2]));
  return keys;
}

function faceKey(a,b,c) {
  if (b<a && b<c) return b+","+c+","+a;
  if (c<a && c<b) return c+","+a+","+b;
  return a+","+b+","+c;
}

function facesOf(model,levels) {
  const faces = [];
  for (const {index,pos,mirrored} of model.items) {
    const part = model.parts[index], ids = levels[index];
    if (ids !== part.indices) part.originalFaces ??= originalFaces(part);
    for (let i=0;i<ids.length;i+=3) {
      const a=3*ids[i], b=3*ids[i+1], c=3*ids[i+2];
      const x=pos[a], y=pos[a+1], z=pos[a+2];
      const u=pos[b]-x, v=pos[b+1]-y, w=pos[b+2]-z;
      const r=pos[c]-x, s=pos[c+1]-y, t=pos[c+2]-z;
      const nx=v*t-w*s, ny=w*r-u*t, nz=u*s-v*r;
      const area=Math.sqrt(nx*nx+ny*ny+nz*nz);
      if (!area) continue;
      const scale=(mirrored ? -1 : 1)/area;
      const fresh=ids !== part.indices && !part.originalFaces.has(faceKey(a/3,b/3,c/3));
      faces.push({index,fresh, x,y,z,u,v,w,r,s,t,nx:nx*scale,ny:ny*scale,nz:nz*scale,
        lo:[Math.min(x,pos[b],pos[c]),Math.min(y,pos[b+1],pos[c+1]),Math.min(z,pos[b+2],pos[c+2])],
        hi:[Math.max(x,pos[b],pos[c]),Math.max(y,pos[b+1],pos[c+1]),Math.max(z,pos[b+2],pos[c+2])]});
    }
  }
  return faces;
}

// Split at the midpoint of the widest axis. Bound recursion for coincident faces.
function tree(faces,begin,end,depth=0) {
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
  for (let i=begin;i<end;i++) for (let k=0;k<3;k++) {
    lo[k]=Math.min(lo[k],faces[i].lo[k]);
    hi[k]=Math.max(hi[k],faces[i].hi[k]);
  }
  const node={lo,hi,begin,end};
  if (end-begin<=12) return node;
  let axis=0;
  for (let k=1;k<3;k++) if (hi[k]-lo[k] > hi[axis]-lo[axis]) axis=k;
  let cut=begin;
  if (depth<32) for (let i=begin;i<end;i++) {
    if (faces[i].lo[axis]+faces[i].hi[axis] < lo[axis]+hi[axis]) {
      const a=faces[cut]; faces[cut++]=faces[i]; faces[i]=a;
    }
  }
  if (cut===begin || cut===end) cut=(begin+end)>>1;
  node.left=tree(faces,begin,cut,depth+1);
  node.right=tree(faces,cut,end,depth+1);
  return node;
}

function close(a,b,gap) {
  for (let k=0;k<3;k++) if (a.hi[k]+gap<b.lo[k] || b.hi[k]+gap<a.lo[k]) return false;
  return true;
}

// As in mesh, probe the centroid and three points toward the corners.
// Barycentric coordinates test the projection, so neighbours along a seam
// do not count merely because they share an edge.
const probes=[[1/3,1/3],[.15,.15],[.7,.15],[.15,.7]];
function projects(a,b,gap) {
  const uu=b.u*b.u+b.v*b.v+b.w*b.w, rr=b.r*b.r+b.s*b.s+b.t*b.t;
  const ur=b.u*b.r+b.v*b.s+b.w*b.t, det=uu*rr-ur*ur;
  if (det<=0) return false;
  for (const [j,k] of probes) {
    const x=a.x-b.x+j*a.u+k*a.r, y=a.y-b.y+j*a.v+k*a.s, z=a.z-b.z+j*a.w+k*a.t;
    if (Math.abs(b.nx*x+b.ny*y+b.nz*z)>gap) continue;
    const du=x*b.u+y*b.v+z*b.w, dr=x*b.r+y*b.s+z*b.t;
    const s=du*rr-dr*ur, t=dr*uu-du*ur;
    if (s>=-det*1e-8 && t>=-det*1e-8 && s+t<=det*(1+1e-8)) return true;
  }
  return false;
}

/** Do two faces lie on each other, looking the same way (or either way, where a material shows both sides)? */
function meet(model,a,b,gap,cos) {
  if (a===b || !close(a,b,gap)) return false;
  const dot=a.nx*b.nx+a.ny*b.ny+a.nz*b.nz;
  const both=model.parts[a.index].double || model.parts[b.index].double;
  return (both ? Math.abs(dot) : dot)>=cos && (projects(a,b,gap) || projects(b,a,gap));
}

/** Every face that lies on a is shown to found, until it says true. */
function each(model,a,node,gap,cos,faces,found) {
  if (!close(a,node,gap)) return false;
  if (node.left) return each(model,a,node.left,gap,cos,faces,found) || each(model,a,node.right,gap,cos,faces,found);
  for (let i=node.begin;i<node.end;i++) if (meet(model,a,faces[i],gap,cos) && found(faces[i])) return true;
  return false;
}

const pairOf=(a,b)=>Math.min(a.index,b.index)+","+Math.max(a.index,b.index);

/** What lies on what in the source already, by pairs of parts: a leg that ends inside of the belly, a plate set on a wall. No level brought that about,
 *  and keeping all the faces there would not mend it. */
function touching(model,gap,cos) {
  const was=model.touching;
  if (was?.gap===gap && was.cos===cos) return was.pairs;
  const faces=facesOf(model,model.parts.map(p=>p.indices)), pairs=new Map();
  if (faces.length) {
    const root=tree(faces,0,faces.length);
    for (const a of faces) each(model,a,root,gap,cos,faces,b=>{
      const key=pairOf(a,b);
      if (!pairs.has(key)) pairs.set(key,[]);
      const list=pairs.get(key);
      if (list.at(-1)!==a) list.push(a);
      return false;
    });
  }
  model.touching={gap,cos,pairs};
  return pairs;
}

export function conflicts(model,levels,mm,angle) {
  const bad=new Set();
  if (!mm || levels.every((ids,k)=>ids===model.parts[k].indices)) return bad;
  const gap=Math.max(mm/(1000*model.span),Math.sqrt(3)*1e-6);
  const cos=Math.cos(angle*Math.PI/180);
  const faces=facesOf(model,levels);
  if (!faces.some(f=>f.fresh)) return bad;
  const before=touching(model,gap,cos), root=tree(faces,0,faces.length);
  for (const a of faces) if (a.fresh && !bad.has(a.index)) each(model,a,root,gap,cos,faces,b=>{
    if (before.get(pairOf(a,b))?.some(f=>close(a,f,gap))) return false;
    bad.add(a.index);
    if (b.fresh) bad.add(b.index);
    return true;
  });
  return bad;
}
