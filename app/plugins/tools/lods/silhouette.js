// Project each pair of opposite directions onto the same sample grid.
// A pixel sample is its centre. Respect winding unless the material is double-sided.
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = a => a.map(x => x / Math.hypot(...a));
const directions = [[0,0,1],[1,0,0],[0,1,0],[1,1,1],[-1,1,1],[1,-1,1],[-1,-1,1],
  [1,1,0],[1,-1,0],[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[2,1,3],[-1,3,2],[3,2,1]];

function project(pos, u, v, scale, center, axis, pixels) {
  const xy = new Float64Array(pos.length / 3 * 2);
  const z = axis && new Float64Array(pos.length/3);
  for (let i = 0, k = 0; i < pos.length; i += 3) {
    if (z) z[i/3] = pixels * (pos[i]*axis[0]+pos[i+1]*axis[1]+pos[i+2]*axis[2]);
    xy[k++] = center + scale * (pos[i]*u[0]+pos[i+1]*u[1]+pos[i+2]*u[2]);
    xy[k++] = center - scale * (pos[i]*v[0]+pos[i+1]*v[1]+pos[i+2]*v[2]);
  }
  return { xy, z };
}

// Fill rows with a half-open edge rule. Adjacent triangles share the same
// intersection formula regardless of winding. Horizontal edges cost no samples.
function draw(target, side, { xy, z }, ids, both, mirrored) {
  const { mask, heights, sign } = target;
  for (let i = 0; i < ids.length; i += 3) {
    let a = 2*ids[i], b = 2*ids[i+1], c = 2*ids[i+2], t;
    const det = (xy[b]-xy[a])*(xy[c+1]-xy[a+1])-(xy[c]-xy[a])*(xy[b+1]-xy[a+1]);
    if (det === 0 || (!both && det*sign*(mirrored ? -1 : 1) > 0)) continue;
    const dx = z && sign*((z[b/2]-z[a/2])*(xy[c+1]-xy[a+1])-(z[c/2]-z[a/2])*(xy[b+1]-xy[a+1]))/det;
    const dy = z && sign*((xy[b]-xy[a])*(z[c/2]-z[a/2])-(xy[c]-xy[a])*(z[b/2]-z[a/2]))/det;
    if (xy[a+1] > xy[b+1]) { t = a; a = b; b = t; }
    if (xy[b+1] > xy[c+1]) { t = b; b = c; c = t; }
    if (xy[a+1] > xy[b+1]) { t = a; a = b; b = t; }
    const ax = xy[a], ay = xy[a+1], bx = xy[b], by = xy[b+1], cx = xy[c], cy = xy[c+1];
    const y0 = Math.ceil(ay), y1 = Math.ceil(cy);
    if (y0 === y1) continue;
    const ac = (cx-ax)/(cy-ay), ab = (bx-ax)/(by-ay), bc = (cx-bx)/(cy-by);
    for (let y = y0; y < y1; y++) {
      const l = ax + ac*(y-ay), r = y < by ? ax + ab*(y-ay) : bx + bc*(y-by);
      const x0 = Math.ceil(Math.min(l,r)), x1 = Math.ceil(Math.max(l,r));
      if (x1 <= x0) continue;
      mask.fill(1, y*side+x0, y*side+x1);
      if (z) {
        const base = y*side;
        let h = z[a/2]*sign+(x0-ax)*dx+(y-ay)*dy;
        for (let x = x0; x < x1; x++, h += dx) if (h > heights[base+x]) heights[base+x] = h;
      }
    }
  }
}

// Compute the squared distance to the nearest occupied sample. For each column,
// a row contributes a parabola. Retain the lower envelope in increasing order.
function farthest(a, b, side, best) {
  const row = new Int32Array(a.length), rows = new Int32Array(side), starts = new Float64Array(side);
  for (let y = 0; y < side; y++) {
    const base = y*side;
    let d = side;
    for (let i = base; i < base+side; i++) {
      d = b[i] ? 0 : d+1;
      row[i] = d;
    }
    d = side;
    for (let i = base+side-1; i >= base; i--) {
      d = b[i] ? 0 : d+1;
      const dx = Math.min(d, row[i]);
      row[i] = dx < side ? dx*dx : -1;
    }
  }
  for (let x = 0; x < side; x++) {
    let last = -1;
    for (let y = 0; y < side; y++) {
      const d = row[y*side+x];
      if (d < 0) continue;
      let start = -Infinity;
      while (last >= 0) {
        const q = rows[last];
        start = (d + y*y - row[q*side+x] - q*q) / (2*(y-q));
        if (start > starts[last]) break;
        last--;
      }
      rows[++last] = y;
      starts[last] = start;
    }
    if (last < 0) continue;
    let at = 0;
    for (let y = 0; y < side; y++) {
      if (!a[y*side+x] || b[y*side+x]) continue;
      while (at < last && starts[at+1] <= y) at++;
      const q = rows[at], d = row[q*side+x] + (q-y)*(q-y);
      if (d > best.d) { best.d = d; best.at = [x,y]; }
    }
  }
}

function compare(a,b,side) {
  const record = { d: 0, changed: 0, area: 0 };
  let areaB = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) record.changed++;
    record.area += a[i];
    areaB += b[i];
  }
  if (!record.changed) return record;
  if (!areaB || !record.area) {
    const i = (areaB ? b : a).indexOf(1);
    return { ...record, empty: true, at: [i%side,Math.floor(i/side)], d: Infinity };
  }
  farthest(a,b,side,record);
  farthest(b,a,side,record);
  return record;
}

function buffer(side,depth,sign) {
  return { sign, mask: new Uint8Array(side*side),
    heights: depth ? new Float32Array(side*side).fill(-Infinity) : null };
}

function disk(radius,side) {
  const steps = [], r = Math.floor(radius);
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
    const d = x*x + y*y;
    if (d && d <= radius*radius) steps.push({d,step:y*side+x});
  }
  return steps.sort((a,b) => a.d-b.d).map(v => v.step);
}

// Match the nearer visible surface against the other image, whichever came
// first. The farther layer may have been entirely occluded in its neighbour.
function depthDelta(a,b,i,offsets) {
  const z = a[i], w = b[i], initial = w-z;
  if (!initial || !offsets.length) return initial;
  const first = z > w, target = first ? z : w, other = first ? b : a;
  let best = initial;
  for (let k = 0; k < offsets.length; k++) {
    const j = i+offsets[k];
    const dz = first ? other[j]-target : target-other[j];
    if (Math.abs(dz) < Math.abs(best)) best = dz;
    if (!best) break;
  }
  return best;
}

function relief(a,b,side,offsets) {
  let error = 0, at, common = 0;
  for (let i = 0; i < a.mask.length; i++) if (a.mask[i] && b.mask[i]) {
    common++;
    if (Math.abs(a.heights[i]-b.heights[i]) <= error) continue;
    const d = Math.abs(depthDelta(a.heights,b.heights,i,offsets));
    if (d > error) { error = d; at = [i%side,Math.floor(i/side)]; }
  }
  return { common, at, error, offsets };
}

export function measure(model, indices, pixels, options) {
  const scale = options.samples * pixels;
  const radius = options.depth ? (options.radius ?? 1)*options.samples : 0;
  // Empty margins keep search offsets from wrapping onto the next row.
  const side = Math.ceil(Math.sqrt(3) * scale) + 2*Math.max(2,Math.ceil(radius)+1), center = (side-1)/2;
  const offsets = options.depth ? disk(radius,side) : null;
  let worst, depth, visible = 0, shared = 0;
  const pairs = options.depth || model.parts.some(p => !p.double);
  const signs = pairs ? [1,-1] : [1];
  for (const dir of directions.slice(0,options.views)) {
    const axis = unit(dir), u = unit(cross(Math.abs(dot(axis,[0,1,0])) > 0.99 ? [0,0,1] : [0,1,0], axis));
    const v = cross(axis,u);
    const items = model.items.map(({index,pos,mirrored}) => ({
      index,mirrored,coords:project(pos,u,v,scale,center,options.depth && axis,pixels)
    }));
    for (const sign of signs) {
      const first = buffer(side,options.depth,sign), second = buffer(side,options.depth,sign);
      for (const { index, coords, mirrored } of items) {
        const p = model.parts[index];
        draw(first,side,coords,p.indices,p.double,mirrored);
        draw(second,side,coords,indices[index],p.double,mirrored);
      }
      const a = first.mask, b = second.mask;
      const score = options.silhouette ? compare(a,b,side) : null;
      const info = { a,b,dir:dir.map(x => x*sign), side, pixels };
      if (score && (score.area || score.changed)) {
        visible++;
        if (!worst || score.d > worst.d || (score.d === worst.d && (score.changed > worst.changed ||
          (score.changed === worst.changed && score.area > worst.area)))) worst = { ...score, ...info };
      }
      if (options.depth) {
        const diff = relief(first,second,side,offsets);
        if (!diff.common) continue;
        shared++;
        if (!depth || diff.error > depth.error || (diff.error === depth.error && diff.common > depth.common))
          depth = { ...info, ...diff, z0:first.heights, z1:second.heights };
      }
    }
  }
  const total = signs.length * options.views;
  return { outline: worst && { ...worst, visible, total, error: Math.sqrt(worst.d)/options.samples },
    depth: depth && { ...depth,visible:shared,total } };
}

function panel(m, which) {
  const pic = new ImageData(m.side,m.side);
  for (let i = 0; i < m.a.length; i++) {
    const a = m.a[i], b = m.b[i];
    let color = which < 2 ? ((which ? b : a) ? 0xd5e7f2 : 0x16232e) :
      a !== b ? (a ? 0xff9267 : 0x43f0da) : a ? 0x526576 : 0x16232e;
    if (m.z0) {
      if (which < 2 && (which ? b : a)) {
        const h = (which ? m.z1 : m.z0)[i];
        const fraction = m.high === m.low ? 0.6 : (h-m.low)/(m.high-m.low);
        const shade = Math.round(54+178*fraction);
        color = shade*0x010101;
      }
      if (which === 2) {
        const dz = a && b ? depthDelta(m.z0,m.z1,i,m.offsets) : 0;
        color = !a || !b ? 0x16232e : Math.abs(dz) < Math.max(m.error*0.1,1e-5) ? 0x526576 : dz < 0 ? 0xff9267 : 0x43f0da;
      }
    }
    pic.data[i*4] = color>>16;
    pic.data[i*4+1] = (color>>8)&255;
    pic.data[i*4+2] = color&255;
    pic.data[i*4+3] = 255;
  }
  const canvas = new OffscreenCanvas(m.side,m.side);
  canvas.getContext("2d").putImageData(pic,0,0);
  return canvas;
}

export function sheet(m, level, before, after, ru) {
  if (m.z0) {
    m.low = Infinity; m.high = -Infinity;
    for (const data of [m.z0,m.z1]) for (const z of data) if (Number.isFinite(z)) {
      m.low = Math.min(m.low,z); m.high = Math.max(m.high,z);
    }
  }
  const w = 352, c = new OffscreenCanvas(w*3+48, w+120), g = c.getContext("2d");
  g.fillStyle = "#0e1720";
  g.fillRect(0,0,c.width,c.height);
  const title = (txt,x,y,color = "#e3eef6",size = 16) => {
    g.fillStyle = color;
    g.font = `600 ${size}px sans-serif`;
    g.fillText(txt,x,y);
  };
  const error = m.empty ? (ru ? "пустой вид" : "empty view") : `${m.error.toFixed(2)} ${ru ? "точки" : "px"}`;
  title(`LOD ${level}    ·    ${m.pixels} ${ru ? "точек" : "px"}    ·    ${ru ? "вид" : "view"} [${m.dir.join(", ")}]`,16,30,"#e3eef6",19);
  title(`${ru ? "Наибольшее отличие" : "Largest change"}   ${error}`,2*w+38,30,"#ffe2a8",17);
  let minX = m.side, maxX = 0, minY = m.side, maxY = 0;
  for (let i = 0; i < m.a.length; i++) if (m.a[i] || m.b[i]) {
    const x = i%m.side, y = Math.floor(i/m.side);
    minX = Math.min(minX,x); maxX = Math.max(maxX,x);
    minY = Math.min(minY,y); maxY = Math.max(maxY,y);
  }
  const scale = (w-44)/Math.max(1+maxX-minX,1+maxY-minY);
  const labels = ru ? ["Было","Стало","Разница"] : ["Before","After","Difference"];
  for (let i = 0; i < 3; i++) {
    const x = 12+i*(w+12), y = 80;
    title(labels[i]+(i < 2 ? `    ${i ? after : before} △` : ""), x+4,65);
    const left = x + w/2 - (maxX+minX+1)/2*scale, top = y + w/2 - (maxY+minY+1)/2*scale;
    g.save();
    g.beginPath(); g.rect(x,y,w,w); g.clip();
    g.fillStyle = "#16232e"; g.fillRect(x,y,w,w);
    g.imageSmoothingEnabled = scale < 1;
    g.drawImage(panel(m,i),left,top,m.side*scale,m.side*scale);
    if (m.at && i === 2) {
      const cx = left+(m.at[0]+0.5)*scale, cy = top+(m.at[1]+0.5)*scale;
      g.beginPath(); g.arc(cx,cy,14,0,Math.PI*2);
      g.lineWidth = 5; g.strokeStyle = "#142130"; g.stroke();
      g.lineWidth = 2.5; g.strokeStyle = "#ffda50"; g.stroke();
    }
    g.restore();
  }
  title(m.z0 ? (ru ? "Дальше" : "Farther") : ru ? "Убрано" : "Lost",2*w+42,w+106,"#ff9267",15);
  title(m.z0 ? (ru ? "Ближе" : "Closer") : ru ? "Добавлено" : "Added",2*w+156,w+106,"#43f0da",15);
  title(m.z0 ? (ru ? "Глубина поверхности · светлее ближе" : "Surface depth · lighter is closer") : ru ? "Силуэты в исходной позе" : "Outlines in the initial pose",16,w+106,"#9cb9ce",15);
  return c;
}
