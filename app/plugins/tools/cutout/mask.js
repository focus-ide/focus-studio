// All regions use source pixel coordinates. Compare areas at the requested
// display size. Foreground uses eight neighbours and its complement uses four.
function regions(ctx, diagonal, accept) {
  const { w, h, mask, queue, scale } = ctx;
  for (let seed = 0; seed < mask.length; seed++) {
    if (!mask[seed]) continue;
    let end = 1, x0 = w, y0 = h, x1 = -1, y1 = -1;
    queue[0] = seed;
    mask[seed] = 0;
    for (let head = 0; head < end; head++) {
      const i = queue[head], x = i%w, y = Math.floor(i/w);
      x0 = Math.min(x0,x); y0 = Math.min(y0,y);
      x1 = Math.max(x1,x); y1 = Math.max(y1,y);
      const left = x > 0 ? -1 : 0, right = x+1 < w ? 1 : 0;
      for (let dy = y > 0 ? -1 : 0; dy <= (y+1 < h ? 1 : 0); dy++) {
        const row = i+dy*w;
        for (let dx = left; dx <= right; dx++) {
          const n = row+dx;
          if (!mask[n] || (!diagonal && dx && dy)) continue;
          mask[n] = 0;
          queue[end++] = n;
        }
      }
    }
    accept({ box: [x0,y0,x1,y1], area: end*scale*scale, seed, count: end,
      border: x0 === 0 || y0 === 0 || x1 === w-1 || y1 === h-1 });
  }
}

export function topology(ctx, id, options) {
  const { alpha, cut, mask } = ctx, parts = [], holes = id === "holes";
  let largest = 0;
  for (let i = 0; i < mask.length; i++) mask[i] = holes ? +(alpha[i] < cut) : +(alpha[i] > ctx.clear);
  regions(ctx,!holes,r => {
    if (!holes) {
      let sum = 0;
      for (let i = 0; i < r.count; i++) sum += alpha[ctx.queue[i]];
      r.area = sum*ctx.scale*ctx.scale/255;
    }
    largest = Math.max(largest,r.area);
    if (r.area <= options.maxArea && (!holes || !r.border)) parts.push({ ...r, value: r.area, limit: options.maxArea });
  });
  // When several identical small items are all the image contains, none is
  // evidence of a speck beside a larger silhouette.
  return holes ? parts : parts.filter(r => r.area < largest);
}

// CIELAB with the sRGB white point. Compare solid colour patches only for a
// named background. Interior details must not trigger an edge warning.
function lab(r,g,b) {
  const component = x => x <= 10 ? x/3294.6 : ((x/255+0.055)/1.055)**2.4;
  const curve = x => x > 216/24389 ? Math.cbrt(x) : x*841/108+4/29;
  const R = component(r), G = component(g), B = component(b);
  const x = curve((0.4124564*R+0.3575761*G+0.1804375*B)/0.95047);
  const y = curve(0.2126729*R+0.7151522*G+0.072175*B);
  const z = curve((0.0193339*R+0.119192*G+0.9503041*B)/1.08883);
  return [116*y-16,500*(x-y),200*(y-z)];
}

export function attached(ctx,options,matte) {
  const { w,rgba,alpha,solid,mask,queue } = ctx;
  const [l,a,b] = lab(...matte), parts = [];
  let prev = -1, near = 0;
  for (let i = 0; i < mask.length; i++) {
    if (alpha[i] < solid) continue;
    const r = rgba[i*4], g = rgba[i*4+1], blue = rgba[i*4+2], key = (r<<16)|(g<<8)|blue;
    if (prev !== key) {
      const [x,y,z] = lab(r,g,blue);
      near = +(Math.hypot(x-l,y-a,z-b) <= options.near);
      prev = key;
    }
    mask[i] = near;
  }
  const nearMask = mask.slice();
  regions(ctx,true,r => {
    if (r.area < options.least) return;
    let edge = -1, joins = false;
    for (let k = 0; k < r.count; k++) {
      const i = queue[k], x = i%w;
      for (const j of [x ? i-1 : -1,x+1 < w ? i+1 : -1,i-w,i+w]) {
        if (j < 0 || j >= alpha.length) continue;
        if (alpha[j] < solid) edge = i;
        else if (!nearMask[j]) joins = true;
      }
      if (edge >= 0 && joins) {
        parts.push({ ...r,seed:edge,value:r.area,limit:options.least });
        break;
      }
    }
  });
  return parts;
}

// Erode the translucent band by its distance from either a clear or a solid
// pixel. Count the remaining core, so normal anti-aliasing is not haze.
export function haze(ctx, options) {
  const { alpha, clear, solid, w, h, mask, scale } = ctx;
  const depth = new Uint16Array(alpha.length), parts = [];
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    if (alpha[i] <= clear || alpha[i] >= solid || ctx.fringe?.[i]) continue;
    let d = x ? depth[i-1] : 0;
    if (y === 0) d = 0;
    else d = Math.min(d, depth[i-w], x ? depth[i-w-1] : 0, x < w-1 ? depth[i-w+1] : 0);
    depth[i] = d+1;
  }
  for (let y = h-1, i = mask.length-1; y >= 0; y--) for (let x = w-1; x >= 0; x--, i--) {
    if (!depth[i]) continue;
    let d = x < w-1 ? depth[i+1] : 0;
    if (y === h-1) d = 0;
    else d = Math.min(d, depth[i+w], x ? depth[i+w-1] : 0, x < w-1 ? depth[i+w+1] : 0);
    depth[i] = Math.min(depth[i], d+1);
    mask[i] = +(depth[i]*scale > options.depth);
  }
  regions(ctx,true,r => {
    if (r.area >= options.least) parts.push({ ...r, value: r.area, limit: options.least });
  });
  return parts;
}

// Track each rising and falling edge through adjacent parallel scanlines.
// Monotonic staircases (a regular diagonal) have no repeated reversals.
function teeth(ctx, vertical, options, parts) {
  const { w,h,alpha,cut,scale } = ctx;
  const lines = vertical ? w : h, length = vertical ? h : w;
  const stride = vertical ? w : 1, step = vertical ? 1 : w;
  const prev = [[],[]], current = [[],[]];
  const depth = Math.ceil(options.tooth/scale);
  for (let l = 0; l < lines; l++) {
    const start = l*step;
    current[0].length = current[1].length = 0;
    let inside = alpha[start] >= cut;
    const cursor = [0,0];
    for (let j = 1; j < length; j++) {
      const i = start+j*stride, next = alpha[i] >= cut;
      if (inside === next) continue;
      inside = next;
      const k = +inside, row = prev[k];
      let p = cursor[k];
      while (p+1 < row.length && Math.abs(row[p+1].x-j) < Math.abs(row[p].x-j)) p++;
      const last = row[p];
      let dir = 0, turns = 0, lo = j, hi = j, run, first = l, flat = 0;
      if (last && Math.abs(last.x-j) <= Math.max(depth*4, Math.ceil(3/scale))) {
        cursor[k] = p+1;
        const dx = j-last.x;
        dir = Math.sign(dx);
        if (Math.abs(dx) >= depth) {
          turns = last.dir === -dir ? last.turns+1 : 0;
          first = turns ? last.first : l-1;
          lo = Math.min(j,turns ? last.lo : last.x);
          hi = Math.max(j,turns ? last.hi : last.x);
          if (turns >= options.turns) {
            run = last.run;
            if (!run) {
              run = { seed: i, limit: options.turns };
              parts.push(run);
            }
            run.box = vertical ? [first,lo,l,hi] : [lo,first,hi,l];
            run.value = turns;
          }
        } else if (dx === 0 && last.flat < Math.ceil(2/scale)) {
          current[k].push({ ...last,flat:last.flat+1 });
          continue;
        } else dir = 0;
      }
      current[k].push({ x: j, dir, turns, lo, hi, run, first, flat });
    }
    for (const k of [0,1]) {
      const tmp = prev[k]; prev[k] = current[k]; current[k] = tmp;
    }
  }
}

export function jagged(ctx,options) {
  const parts = [];
  teeth(ctx,false,options,parts);
  teeth(ctx,true,options,parts);
  return parts;
}

// Propagate the nearest solid colour through the alpha transition. Only solid
// edge seeds go in the queue. The wave advances in square pixel rings.
function nearest(ctx, radius) {
  const { w,h,alpha,clear,solid,queue } = ctx, from = new Int32Array(alpha.length).fill(-1);
  let end = 0;
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] < solid) continue;
    const x = i%w;
    if ((x && alpha[i-1] < solid) || (x+1 < w && alpha[i+1] < solid) ||
        (i >= w && alpha[i-w] < solid) || (i+w < alpha.length && alpha[i+w] < solid)) {
      queue[end++] = i;
      from[i] = i;
    }
  }
  let head = 0;
  for (let distance = 1; head < end && distance <= radius; distance++) {
    const stop = end;
    for (; head < stop; head++) {
      const i = queue[head], x = i%w, y = Math.floor(i/w);
      for (let dy = y > 0 ? -1 : 0; dy <= (y+1 < h ? 1 : 0); dy++) {
        const row = i+dy*w;
        for (let dx = x > 0 ? -1 : 0; dx <= (x+1 < w ? 1 : 0); dx++) {
          const k = row+dx;
          if (from[k] >= 0 || alpha[k] <= clear || alpha[k] >= solid) continue;
          from[k] = from[i];
          queue[end++] = k;
        }
      }
    }
  }
  return from;
}

function matches(rgba,p,q,t,matte,threshold) {
  let error = 0, distance = 0;
  for (let k = 0; k < 3; k++) {
    error += (rgba[p+k] - (t*rgba[q+k]+(1-t)*matte[k]))**2;
    distance += (rgba[p+k]-rgba[q+k])**2;
  }
  return error <= 3*threshold*threshold && 4*error < distance;
}

// Follow only a confirmed fringe into its faint, still contaminated tail.
// Read the unassociated RGB bytes, since canvas colours round at low opacity.
function repairTail(ctx, pixels, from, fringe, matte, options) {
  const { w,h,queue,alpha } = ctx;
  let end = 0, head = 0;
  for (let i = 0; i < fringe.length; i++) if (fringe[i]) queue[end++] = i;
  const radius = Math.ceil(options.reach/ctx.scale);
  for (let d = 0; d < radius && head < end; d++) {
    const stop = end;
    for (; head < stop; head++) {
      const i = queue[head], x = i%w, y = Math.floor(i/w);
      for (let dy = y ? -1 : 0; dy <= (y+1 < h ? 1 : 0); dy++) {
        for (let dx = x ? -1 : 0; dx <= (x+1 < w ? 1 : 0); dx++) {
          const j = i+dy*w+dx;
          if (fringe[j] || !alpha[j] || alpha[j] > alpha[i]) continue;
          const ref = from[j] >= 0 ? from[j] : from[i];
          const t = alpha[j]/255;
          if (!matches(pixels,4*j,4*ref,t,matte,options.residual)) continue;
          from[j] = ref;
          fringe[j] = 1;
          queue[end++] = j;
        }
      }
    }
  }
  for (let k = 0; k < end; k++) {
    const i = queue[k], q = 4*from[i];
    for (let c = 0; c < 3; c++) pixels[i*4+c] = pixels[q+c];
  }
  return end;
}

// Test the hypothesis that RGB was already mixed with a matte before alpha
// was applied again. The reported shift is the visible channel RMS at display.
export function halo(ctx, options, mattes, repair) {
  const { alpha,clear,solid,mask,scale,rgba,queue } = ctx, parts = [];
  const from = nearest(ctx,Math.ceil(options.reach/scale));
  const shift = new Float32Array(alpha.length);
  let eligible = 0, tested = 0, fringe;
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] <= clear || alpha[i] >= solid) continue;
    eligible++;
    if (from[i] < 0) continue;
    tested++;
    const p = i*4, q = from[i]*4, t = alpha[i]/255;
    const dr = rgba[p]-rgba[q], dg = rgba[p+1]-rgba[q+1], db = rgba[p+2]-rgba[q+2];
    const distance = Math.sqrt((dr*dr+dg*dg+db*db)/3);
    const visible = t*distance;
    if (visible < options.shift) continue;
    for (const matte of mattes) {
      if (matches(rgba,p,q,t,matte,options.residual)) {
        mask[i] = 1;
        shift[i] = visible;
        break;
      }
    }
  }
  regions(ctx,true,r => {
    if (r.area < options.least) return;
    let seed = r.seed;
    fringe ??= new Uint8Array(alpha.length);
    for (let j = 0; j < r.count; j++) {
      const i = queue[j];
      if (shift[i] > shift[seed]) seed = i;
      fringe[i] = 1;
    }
    parts.push({ ...r, seed, value: shift[seed], limit: options.shift });
  });
  const fixed = repair && fringe ? repairTail(ctx,repair,from,fringe,mattes[0],options) : 0;
  return { parts, eligible, tested, fixed, fringe };
}
