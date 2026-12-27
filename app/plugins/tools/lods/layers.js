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
  for (const item of model.items) {
    const {index,pos,mirrored}=item;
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
      faces.push({index,item,fresh, x,y,z,u,v,w,r,s,t,nx:nx*scale,ny:ny*scale,nz:nz*scale,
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

// Orthogonal projection into the triangle. Coordinates are relative to its first vertex.
function covers(f,x,y,z) {
  const uu=f.u*f.u+f.v*f.v+f.w*f.w, rr=f.r*f.r+f.s*f.s+f.t*f.t;
  const ur=f.u*f.r+f.v*f.s+f.w*f.t, det=uu*rr-ur*ur;
  if (det<=0) return false;
  const du=x*f.u+y*f.v+z*f.w, dr=x*f.r+y*f.s+z*f.t;
  const s=du*rr-dr*ur, t=dr*uu-du*ur;
  return s>=-det*1e-8 && t>=-det*1e-8 && s+t<=det*(1+1e-8);
}

const dot=(a,b)=>a.nx*b.nx+a.ny*b.ny+a.nz*b.nz;
const distance=(f,x,y,z)=>f.nx*(x-f.x)+f.ny*(y-f.y)+f.nz*(z-f.z);

function someFace(box,gap,faces,node,visit) {
  if (!close(box,node,gap)) return false;
  if (node.left) return someFace(box,gap,faces,node.left,visit) || someFace(box,gap,faces,node.right,visit);
  for (let i=node.begin;i<node.end;i++) if (close(box,faces[i],gap) && visit(faces[i])) return true;
  return false;
}

// As in mesh, probe the centroid and three points toward the corners.
// A contact already there excuses only that probe. Keep looking at the others.
const probes=[[1/3,1/3],[.15,.15],[.7,.15],[.15,.7]];
function projects(a,b,gap,wasThere) {
  for (const [j,k] of probes) {
    const x=a.x+j*a.u+k*a.r, y=a.y+j*a.v+k*a.s, z=a.z+j*a.w+k*a.t;
    const d=distance(b,x,y,z);
    if (Math.abs(d)>gap || !covers(b,x-b.x,y-b.y,z-b.z)) continue;
    if (!wasThere || !wasThere(a,b,x,y,z,d)) return true;
  }
  return false;
}

// At a hit, follow its projection line through both *original* surfaces.
// Offset 0 is the point on a, d is its projection on b. Each original face
// must belong to that instance, cover this spot and still be close to its
// own layer. Two hits on a single sheet cannot account for two layers.
function sourceContact(model,gap,cos) {
  return (a,b,x,y,z,d)=>{
    if (!model.sourceLayers) {
      const faces=facesOf(model,model.parts.map(p=>p.indices));
      model.sourceLayers={faces,root:tree(faces,0,faces.length)};
    }
    const {faces,root}=model.sourceLayers, same=a.item===b.item;
    function at(f,offset,visit) {
      if (!f.fresh && !same) return visit(f,offset);
      const q=[x-offset*b.nx,y-offset*b.ny,z-offset*b.nz];
      return someFace({lo:q,hi:q},gap,faces,root,g=>{
        if (g.item!==f.item) return false;
        const den=dot(g,b);
        if (Math.abs(den)<1e-8) return false;
        const h=distance(g,x,y,z)/den;
        if (Math.abs(h-offset)>gap || !covers(g,x-h*b.nx-g.x,y-h*b.ny-g.y,z-h*b.nz-g.z)) return false;
        return visit(g,h);
      });
    }
    return at(a,0,(u,h)=>at(b,d,(v,k)=>{
      if (u===v || Math.abs(h-k)>gap || !parallel(model,u,v,cos)) return false;
      // Two neighbours at a shared edge of the same mesh are just one sheet.
      return !same || projects(u,v,gap) || projects(v,u,gap);
    }));
  };
}

function parallel(model,a,b,cos) {
  const both=model.parts[a.index].double || model.parts[b.index].double;
  const n=dot(a,b);
  return (both ? Math.abs(n) : n)>=cos;
}

export function conflicts(model,levels,mm,angle) {
  const bad=new Set();
  if (!mm || levels.every((ids,k)=>ids===model.parts[k].indices)) return bad;
  const gap=Math.max(mm/(1000*model.span),Math.sqrt(3)*1e-6);
  const cos=Math.cos(angle*Math.PI/180);
  const faces=facesOf(model,levels);
  if (!faces.some(f=>f.fresh)) return bad;
  const wasThere=sourceContact(model,gap,cos), root=tree(faces,0,faces.length);
  for (const a of faces) if (a.fresh && !bad.has(a.index)) someFace(a,gap,faces,root,b=>{
    if (a===b || !parallel(model,a,b,cos)) return false;
    if (!projects(a,b,gap,wasThere) && !projects(b,a,gap,wasThere)) return false;
    bad.add(a.index);
    if (b.fresh) bad.add(b.index);
    return true;
  });
  return bad;
}
