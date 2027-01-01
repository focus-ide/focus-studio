// Compare a 3D model against a 2D concept sketch: auto-match camera pose, overlay silhouettes, detect proportion and local bulge mismatches.

const SRGB = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

const NAMED_ANGLES = {
  front: { yaw: 0, pitch: 0 },
  back: { yaw: 180, pitch: 0 },
  left: { yaw: -90, pitch: 0 },
  right: { yaw: 90, pitch: 0 },
  top: { yaw: 0, pitch: -89 },
  bottom: { yaw: 0, pitch: 89 },
  iso: { yaw: 37, pitch: -18 },
  "iso-back": { yaw: -143, pitch: -18 },
};

const baseOf = (p) => p.replace(/^.*[\\/]/, "");
const degToRad = (d) => (d * Math.PI) / 180;

function rgbToLab(r, g, b) {
  const R = SRGB[r], G = SRGB[g], B = SRGB[b];
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f((0.2126 * R + 0.7152 * G + 0.0722 * B) / 1.0);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const deSq = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Parse set.angle: "auto", named view, or "yaw,pitch" in degrees. */
function parseAngle(raw) {
  const s = String(raw ?? "auto").trim().toLowerCase();
  if (s === "auto") return null;
  if (s in NAMED_ANGLES) return NAMED_ANGLES[s];
  const m = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(s);
  if (m) {
    const yaw = Number(m[1]), pitch = Number(m[2]);
    if (Math.abs(pitch) <= 89.5) return { yaw, pitch };
  }
  throw new Error(`invalid angle "${raw}": use auto, front, back, left, right, top, bottom, iso, iso-back, or "yaw,pitch"`);
}

/** 4-connected BFS flood-fill from image border pixels where blocked[i] === 0. Returns exterior mask (1 = background). */
function borderFlood(blocked, w, h) {
  const ext = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  const seed = (x, y) => {
    const i = y * w + x;
    if (!blocked[i] && !ext[i]) { ext[i] = 1; queue[tail++] = i; }
  };
  for (let x = 0; x < w; x++) { seed(x, 0); seed(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { seed(0, y); seed(w - 1, y); }
  while (head < tail) {
    const cur = queue[head++];
    const x = cur % w, y = (cur - x) / w;
    if (x > 0 && !blocked[cur - 1] && !ext[cur - 1]) { ext[cur - 1] = 1; queue[tail++] = cur - 1; }
    if (x + 1 < w && !blocked[cur + 1] && !ext[cur + 1]) { ext[cur + 1] = 1; queue[tail++] = cur + 1; }
    if (y > 0 && !blocked[cur - w] && !ext[cur - w]) { ext[cur - w] = 1; queue[tail++] = cur - w; }
    if (y + 1 < h && !blocked[cur + w] && !ext[cur + w]) { ext[cur + w] = 1; queue[tail++] = cur + w; }
  }
  return ext;
}

/** Binary dilation by radius r (box kernel) to seal tiny gaps in line-art sketches. */
function dilate(mask, w, h, r) {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let hit = 0;
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx;
        if (nx >= 0 && nx < w && mask[row + nx]) { hit = 1; break; }
      }
      tmp[row + x] = hit;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let hit = 0;
      for (let dy = -r; dy <= r; dy++) {
        const ny = y + dy;
        if (ny >= 0 && ny < h && tmp[ny * w + x]) { hit = 1; break; }
      }
      out[y * w + x] = hit;
    }
  }
  return out;
}

/** Tight bounding box and area of a binary mask. */
function maskBounds(mask, w, h) {
  let minX = w, minY = h, maxX = -1, maxY = -1, count = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (!mask[row + x]) continue;
      count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!count) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, count };
}

/** Extract binary subject silhouette from transparent, filled-background, or line-art sketches.
 *  fillMode: "auto" (fills closed/sparse contours symmetrically on both transparent and opaque sketches),
 *            "solid" (always fills interior holes), or "exact" (keeps exact foreground pixels including holes). */
function extractSketchMask(img, clear, bgFar, fillMode = "auto") {
  const { width: w, height: h } = img;
  const maxDim = Math.max(w, h);
  let src = img;
  if (maxDim > 512) {
    const sc = 512 / maxDim;
    const nw = Math.max(1, Math.round(w * sc)), nh = Math.max(1, Math.round(h * sc));
    const c1 = new OffscreenCanvas(w, h);
    c1.getContext("2d").putImageData(img, 0, 0);
    const c2 = new OffscreenCanvas(nw, nh);
    const g2 = c2.getContext("2d");
    g2.drawImage(c1, 0, 0, nw, nh);
    src = g2.getImageData(0, 0, nw, nh);
  }
  const sw = src.width, sh = src.height, sd = src.data;
  let borderTotal = 0, borderClear = 0;
  const br = [], bg = [], bb = [];
  const sample = (x, y) => {
    const k = (y * sw + x) * 4;
    borderTotal++;
    if (sd[k + 3] < clear) { borderClear++; return; }
    br.push(sd[k]); bg.push(sd[k + 1]); bb.push(sd[k + 2]);
  };
  for (let x = 0; x < sw; x++) { sample(x, 0); sample(x, sh - 1); }
  for (let y = 1; y < sh - 1; y++) { sample(0, y); sample(sw - 1, y); }

  const useAlpha = borderClear / Math.max(1, borderTotal) >= 0.05;
  const raw = new Uint8Array(sw * sh);

  if (useAlpha) {
    for (let i = 0; i < sw * sh; i++) raw[i] = sd[i * 4 + 3] >= clear ? 1 : 0;
  } else {
    if (!br.length) return null;
    const bgLab = rgbToLab(Math.round(median(br)), Math.round(median(bg)), Math.round(median(bb)));
    const bgFarSq = bgFar * bgFar;
    let uniform = 0;
    for (let i = 0; i < br.length; i++) {
      if (deSq(rgbToLab(br[i], bg[i], bb[i]), bgLab) <= bgFarSq) uniform++;
    }
    if (uniform / br.length < 0.8) return null;
    for (let i = 0; i < sw * sh; i++) {
      const k = i * 4;
      if (sd[k + 3] < clear) continue;
      if (deSq(rgbToLab(sd[k], sd[k + 1], sd[k + 2]), bgLab) > bgFarSq) raw[i] = 1;
    }
  }

  let mask = raw;
  if (fillMode === "solid" || fillMode === "auto") {
    const ext = borderFlood(raw, sw, sh);
    const filled = new Uint8Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) filled[i] = ext[i] ? 0 : 1;
    // In "auto" mode: fill interiors when opaque (preserves highlights) OR when transparent contour is sparse line-art
    const rawBox = maskBounds(raw, sw, sh);
    const isSparseLineArt = rawBox && rawBox.count / (rawBox.w * rawBox.h) < 0.35;
    if (fillMode === "solid" || !useAlpha || isSparseLineArt) {
      mask = filled;
      // If still sparse (sketchy line-art with small 1-2px gaps), seal gaps gently and flood-fill again
      const b0 = maskBounds(mask, sw, sh);
      if (b0 && b0.count / (b0.w * b0.h) < 0.25) {
        const sealed = dilate(raw, sw, sh, 2);
        const ext2 = borderFlood(sealed, sw, sh);
        let c2 = 0;
        const m2 = new Uint8Array(sw * sh);
        for (let i = 0; i < sw * sh; i++) {
          if (!ext2[i] || raw[i]) { m2[i] = 1; c2++; }
        }
        if (c2 > b0.count * 1.2 && c2 < sw * sh * 0.95) mask = m2;
      }
    }
  }

  const box = maskBounds(mask, sw, sh);
  if (!box || box.count < 16 || box.count > sw * sh * 0.98) return null;
  return { w: sw, h: sh, mask, box, src };
}

/** Resample a mask's tight bounding box into a centered NxN binary grid with uniform aspect-preserving scale. */
function normalizeMask(mask, w, h, box, size, fill = 0.82, scaleMul = 1, dxPx = 0, dyPx = 0) {
  const out = new Uint8Array(size * size);
  const baseScale = (size * fill) / Math.max(box.w, box.h);
  const sc = baseScale * scaleMul;
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const dstCx = size / 2 + dxPx, dstCy = size / 2 + dyPx;
  let count = 0;
  for (let y = 0; y < size; y++) {
    const sy = Math.floor((y + 0.5 - dstCy) / sc + cy);
    if (sy < 0 || sy >= h) continue;
    const sRow = sy * w, dRow = y * size;
    for (let x = 0; x < size; x++) {
      const sx = Math.floor((x + 0.5 - dstCx) / sc + cx);
      if (sx < 0 || sx >= w) continue;
      if (mask[sRow + sx]) { out[dRow + x] = 1; count++; }
    }
  }
  return { grid: out, count, sc, cx, cy, dstCx, dstCy };
}

/** Compute IoU (%) between two same-size binary masks. */
function computeIou(a, b) {
  let inter = 0, uni = 0;
  for (let i = 0; i < a.length; i++) {
    const av = a[i], bv = b[i];
    if (av & bv) inter++;
    if (av | bv) uni++;
  }
  return uni ? (inter / uni) * 100 : 0;
}

/** Position ortho or perspective camera to frame bounding box at given yaw/pitch degrees. */
function setCameraPose(T, camera, isOrtho, box, mid, R, yawDeg, pitchDeg, fill = 0.82) {
  const yaw = degToRad(yawDeg), pitch = degToRad(pitchDeg);
  const forward = new T.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  const worldUp = Math.abs(Math.sin(pitch)) > 0.995 ? new T.Vector3(0, 0, -Math.sign(pitch)) : new T.Vector3(0, 1, 0);
  const right = new T.Vector3().crossVectors(forward, worldUp).normalize();
  const up = new T.Vector3().crossVectors(right, forward).normalize();

  let halfExtent = 1e-4, dist = 1e-4, maxDepth = 1e-4;
  const tanH = Math.tan(degToRad(36 / 2));
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const dx = x - mid.x, dy = y - mid.y, dz = z - mid.z;
        const px = Math.abs(dx * right.x + dy * right.y + dz * right.z);
        const py = Math.abs(dx * up.x + dy * up.y + dz * up.z);
        const pz = dx * forward.x + dy * forward.y + dz * forward.z;
        halfExtent = Math.max(halfExtent, px / fill, py / fill);
        dist = Math.max(dist, px / (tanH * fill) - pz, py / (tanH * fill) - pz);
        maxDepth = Math.max(maxDepth, Math.abs(pz));
      }
    }
  }

  camera.up.copy(up);
  if (isOrtho) {
    camera.left = -halfExtent;
    camera.right = halfExtent;
    camera.top = halfExtent;
    camera.bottom = -halfExtent;
    camera.near = Math.max(R / 500, 1e-4);
    camera.far = maxDepth * 4 + R * 20;
    camera.updateProjectionMatrix();
    camera.position.copy(mid).addScaledVector(forward, -(maxDepth + R * 4));
  } else {
    camera.near = Math.max(R / 500, 1e-4);
    camera.far = dist + R * 20;
    camera.updateProjectionMatrix();
    camera.position.copy(mid).addScaledVector(forward, -dist);
  }
  camera.lookAt(mid);
  camera.updateMatrixWorld();
}

/** 2-pass Chamfer Euclidean-approx distance from seedMask (dist=0) outward into every pixel. */
function distanceFrom(seedMask, w, h) {
  const INF = 1e6;
  const dist = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) dist[i] = seedMask[i] ? 0 : INF;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      let d = dist[i];
      if (!d) continue;
      if (x > 0 && dist[i - 1] + 1 < d) d = dist[i - 1] + 1;
      if (y > 0) {
        if (dist[i - w] + 1 < d) d = dist[i - w] + 1;
        if (x > 0 && dist[i - w - 1] + 1.414 < d) d = dist[i - w - 1] + 1.414;
        if (x + 1 < w && dist[i - w + 1] + 1.414 < d) d = dist[i - w + 1] + 1.414;
      }
      dist[i] = d;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const i = row + x;
      let d = dist[i];
      if (!d) continue;
      if (x + 1 < w && dist[i + 1] + 1 < d) d = dist[i + 1] + 1;
      if (y + 1 < h) {
        if (dist[i + w] + 1 < d) d = dist[i + w] + 1;
        if (x > 0 && dist[i + w - 1] + 1.414 < d) d = dist[i + w - 1] + 1.414;
        if (x + 1 < w && dist[i + w + 1] + 1.414 < d) d = dist[i + w + 1] + 1.414;
      }
      dist[i] = d;
    }
  }
  return dist;
}

/** Find 8-connected components of diffMask (ignoring 1-2px edge hairlines when grouping so real bulges get tight boxes),
 *  measuring area (% of union) and max distance-transform depth (% of subject diagonal). */
function findBulges(diffMask, refMask, w, h, unionCount, subjectDiag, kind) {
  const dist = distanceFrom(refMask, w, h);
  const rimCut = Math.max(2, subjectDiag * 0.012);
  const core = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (diffMask[i] && dist[i] >= rimCut) core[i] = 1;
  const seen = new Uint8Array(w * h);
  const out = [];
  const stack = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const seed = y * w + x;
      if (!core[seed] || seen[seed]) continue;
      seen[seed] = 1;
      stack.push(seed);
      let count = 0, x0 = x, y0 = y, x1 = x, y1 = y, maxD = 0;
      while (stack.length) {
        const cur = stack.pop();
        const cx = cur % w, cy = (cur - cx) / w;
        count++;
        if (dist[cur] > maxD) maxD = dist[cur];
        if (cx < x0) x0 = cx;
        if (cx > x1) x1 = cx;
        if (cy < y0) y0 = cy;
        if (cy > y1) y1 = cy;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= w) continue;
            const ni = ny * w + nx;
            if (core[ni] && !seen[ni]) { seen[ni] = 1; stack.push(ni); }
          }
        }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      out.push({
        kind,
        count,
        areaPct: unionCount ? (count / unionCount) * 100 : 0,
        depthPct: subjectDiag ? (maxD / subjectDiag) * 100 : 0,
        spanPct: subjectDiag ? (Math.hypot(bw, bh) / subjectDiag) * 100 : 0,
        x: x0, y: y0, w: bw, h: bh,
      });
    }
  }
  return out.sort((a, b) => b.areaPct - a.areaPct);
}

/** Render 3-panel visual proof sheet: Sketch (with contour), Matched 3D view, and Silhouette Overlay. */
function makeOverlaySheet(sketchInfo, modelCanvas, skGrid, mdGrid, gridSize, bulges, headerText, ru) {
  const tile = 460, pad = 14, headH = 56, labelH = 34, footH = 36;
  const cw = pad * 4 + tile * 3, ch = headH + labelH + tile + footH + pad;
  const out = new OffscreenCanvas(cw, ch);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#11161f";
  ctx.fillRect(0, 0, cw, ch);

  ctx.fillStyle = "#e8eef7";
  ctx.font = "600 21px sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(headerText, pad, headH / 2, cw - 2 * pad);

  const titles = ru
    ? ["Набросок, контур обведён", "Модель с той же стороны", "Одно на другом"]
    : ["Sketch (detected contour)", "Matched 3D view", "Silhouette overlay"];

  const drawFrame = (idx) => {
    const x = pad + idx * (tile + pad), y = headH + labelH;
    ctx.fillStyle = "#a7b4c8";
    ctx.font = "600 18px sans-serif";
    ctx.fillText(titles[idx], x, headH + labelH / 2);
    ctx.fillStyle = "#1d2430";
    ctx.fillRect(x, y, tile, tile);
    return { x, y };
  };

  // Panel 1: Sketch + cyan outline of detected foreground mask
  const p1 = drawFrame(0);
  const skCanvas = new OffscreenCanvas(sketchInfo.w, sketchInfo.h);
  const skCtx = skCanvas.getContext("2d");
  skCtx.putImageData(sketchInfo.src, 0, 0);
  // Highlight mask contour
  const contour = skCtx.getImageData(0, 0, sketchInfo.w, sketchInfo.h);
  const cd = contour.data, sm = sketchInfo.mask, sw = sketchInfo.w, sh = sketchInfo.h;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const i = y * sw + x;
      if (!sm[i]) continue;
      const edge = x === 0 || y === 0 || x === sw - 1 || y === sh - 1
        || !sm[i - 1] || !sm[i + 1] || !sm[i - sw] || !sm[i + sw];
      if (edge) {
        const k = i * 4;
        cd[k] = 0; cd[k + 1] = 220; cd[k + 2] = 255; cd[k + 3] = 255;
      }
    }
  }
  skCtx.putImageData(contour, 0, 0);
  const s1 = Math.min(tile / sw, tile / sh);
  const dw1 = Math.round(sw * s1), dh1 = Math.round(sh * s1);
  ctx.drawImage(skCanvas, p1.x + Math.round((tile - dw1) / 2), p1.y + Math.round((tile - dh1) / 2), dw1, dh1);

  // Panel 2: Lit 3D model render from matched pose
  const p2 = drawFrame(1);
  ctx.drawImage(modelCanvas, p2.x, p2.y, tile, tile);

  // Panel 3: Colour-coded silhouette overlay
  const p3 = drawFrame(2);
  const ovCanvas = new OffscreenCanvas(gridSize, gridSize);
  const ovCtx = ovCanvas.getContext("2d");
  const ovImg = ovCtx.createImageData(gridSize, gridSize);
  const od = ovImg.data;
  for (let i = 0; i < gridSize * gridSize; i++) {
    const k = i * 4, s = skGrid[i], m = mdGrid[i];
    if (s && m) { od[k] = 74; od[k + 1] = 212; od[k + 2] = 132; od[k + 3] = 255; }
    else if (m && !s) { od[k] = 240; od[k + 1] = 76; od[k + 2] = 68; od[k + 3] = 255; }
    else if (s && !m) { od[k] = 56; od[k + 1] = 188; od[k + 2] = 248; od[k + 3] = 255; }
    else { od[k] = 24; od[k + 1] = 30; od[k + 2] = 40; od[k + 3] = 255; }
  }
  ovCtx.putImageData(ovImg, 0, 0);
  ctx.drawImage(ovCanvas, p3.x, p3.y, tile, tile);

  // Highlight flagged bulge boxes
  const gScale = tile / gridSize;
  ctx.lineWidth = 2;
  ctx.font = "700 15px sans-serif";
  const tags = [];
  for (const b of bulges.slice(0, 6)) {
    const bx = p3.x + Math.floor(b.x * gScale) - 2, by = p3.y + Math.floor(b.y * gScale) - 2;
    const bw = Math.max(10, Math.ceil(b.w * gScale) + 4), bh = Math.max(10, Math.ceil(b.h * gScale) + 4);
    ctx.strokeStyle = "#ffd644";
    ctx.strokeRect(bx, by, bw, bh);
    const tag = b.kind === "extra" ? (ru ? "ЛИШНЕЕ" : "EXTRA") : (ru ? "НЕ ХВАТАЕТ" : "MISSING");
    const tw = ctx.measureText(tag).width + 8;
    // A tag takes the first free place at its box; with none left the colour under the box still tells the kind.
    const at = [[bx, by - 22], [bx + bw - tw, by - 22], [bx, by + bh + 2], [bx + bw - tw, by + bh + 2], [bx + bw + 3, by], [bx - tw - 3, by]]
      .find(([x, y]) => x >= p3.x && y >= p3.y && x + tw <= p3.x + tile && y + 21 <= p3.y + tile && !tags.some((t) => x < t[0] + t[2] && t[0] < x + tw && y < t[1] + 21 && t[1] < y + 21));
    if (!at) continue;
    tags.push([...at, tw]);
    ctx.fillStyle = "rgba(17, 22, 31, 0.88)";
    ctx.fillRect(at[0], at[1], tw, 21);
    ctx.fillStyle = "#ffd644";
    ctx.fillText(tag, at[0] + 4, at[1] + 11);
  }

  for (const p of [p1, p2, p3]) {
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    ctx.strokeRect(p.x + 0.5, p.y + 0.5, tile - 1, tile - 1);
  }

  // Legend footer
  const ly = headH + labelH + tile + footH / 2 + 2;
  const legend = ru
    ? [["#4ad484", "Совпало"], ["#f04c44", "Лишнее"], ["#38bcf8", "Не хватает"]]
    : [["#4ad484", "Match"], ["#f04c44", "Extra in 3D"], ["#38bcf8", "Missing in 3D"]];
  let lx = p3.x;
  ctx.font = "500 17px sans-serif";
  for (const [col, txt] of legend) {
    ctx.fillStyle = col;
    ctx.fillRect(lx, ly - 7, 14, 14);
    ctx.fillStyle = "#c2cde0";
    ctx.fillText(txt, lx + 21, ly);
    lx += ctx.measureText(txt).width + 44;
  }
  return out;
}

export async function run(job) {
  const checks = ["silhouette", "proportions", "bulge"];
  const fixedAngle = parseAngle(job.set.angle);
  const { projection, fill: fillMode } = job.set;
  const isOrtho = projection === "ortho";

  const modelPath = job.files.model[0], sketchPath = job.files.sketch[0];
  const modelName = baseOf(modelPath), sketchName = baseOf(sketchPath), ru = job.lang === "ru";

  // 1. Extract sketch silhouette first (cheap, catches bad/unreadable sketches early)
  let sketchImg;
  try { sketchImg = await job.io.pixels(sketchPath); }
  catch {
    for (const id of checks) job.unchecked(id, "no-sketch-mask");
    return;
  }
  const sketchInfo = extractSketchMask(sketchImg, job.set.clear, job.set.bgFar, fillMode);
  if (!sketchInfo) {
    for (const id of checks) job.unchecked(id, "no-sketch-mask");
    return;
  }

  // 2. Load 3D model
  const T = await import(`${job.views}/compare/vendor/three/three.module.min.js`);
  const { openModel, measureModel } = await import(job.io.url(`${job.lib}/model.js`));
  let root;
  try { root = (await openModel(job, T, modelPath)).root; } catch (e) {
    const why = e?.missing ? e.message : e?.packed ? "glb.packed" : "no-model";
    for (const id of checks) job.unchecked(id, why);
    if (why === "no-model") job.fact("fact.why", undefined, undefined, { why: String(e?.message ?? e).slice(0, 300) });
    return;
  }

  const bounds = measureModel(T, root);
  if (bounds.hasNan || bounds.box.isEmpty() || bounds.tris === 0) {
    for (const id of checks) job.unchecked(id, "no-model");
    return;
  }

  const sizeVec = bounds.box.getSize(new T.Vector3());
  const mid = bounds.box.getCenter(new T.Vector3());
  const R = Math.max(sizeVec.length() / 2, 1e-6);

  // 3. Setup offscreen WebGL renderer (tiny 64x64 for fast pose search, then 384x384 for final lit & silhouette render)
  const SEARCH_N = 64, HI_N = 384;
  const glCanvas = document.createElement("canvas");
  glCanvas.width = glCanvas.height = SEARCH_N;
  const renderer = new T.WebGLRenderer({ canvas: glCanvas, antialias: false, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SEARCH_N, SEARCH_N, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new T.Scene();
  const amb = new T.AmbientLight(0xffffff, 0.55);
  const key = new T.DirectionalLight(0xffffff, 1.8);
  const fill = new T.DirectionalLight(0xdce8ff, 0.65);
  const rim = new T.DirectionalLight(0xfff1dc, 0.9);
  scene.add(amb, key, key.target, fill, fill.target, rim, rim.target, root);

  const silMat = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide });
  const clayMat = new T.MeshStandardMaterial({ color: 0xc2c7d0, roughness: 0.78, metalness: 0, side: T.DoubleSide });
  const camera = isOrtho
    ? new T.OrthographicCamera(-1, 1, 1, -1, 0.001, 1000)
    : new T.PerspectiveCamera(36, 1, 0.001, 1000);

  const gl = renderer.getContext();
  const readBuf = new Uint8Array(SEARCH_N * SEARCH_N * 4);
  const sk64 = normalizeMask(sketchInfo.mask, sketchInfo.w, sketchInfo.h, sketchInfo.box, SEARCH_N, 0.80);

  /** Render binary silhouette at SEARCH_N and compute centered-bbox IoU against sk64. */
  const renderMask = (size, yawDeg, pitchDeg, buf) => {
    setCameraPose(T, camera, isOrtho, bounds.box, mid, R, yawDeg, pitchDeg, 0.82);
    scene.overrideMaterial = silMat;
    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const mask = new Uint8Array(size * size);
    // Flip WebGL bottom-up rows to top-down image rows
    for (let y = 0; y < size; y++) {
      const srcRow = (size - 1 - y) * size * 4, dstRow = y * size;
      for (let x = 0; x < size; x++) mask[dstRow + x] = buf[srcRow + x * 4 + 3] > 32 ? 1 : 0;
    }
    return mask;
  };

  const scorePose = (yawDeg, pitchDeg) => {
    const raw = renderMask(SEARCH_N, yawDeg, pitchDeg, readBuf);
    const mb = maskBounds(raw, SEARCH_N, SEARCH_N);
    if (!mb) return 0;
    const norm = normalizeMask(raw, SEARCH_N, SEARCH_N, mb, SEARCH_N, 0.80);
    return computeIou(sk64.grid, norm.grid);
  };

  // 4. Find candidate camera poses (or use explicit angle)
  const silOpts = job.on("silhouette") ? job.of("silhouette") : { iou: 75, tieMargin: 3, mirrorGap: 8 };
  const tieMargin = silOpts.tieMargin ?? 3;
  const mirrorGap = silOpts.mirrorGap ?? 8;
  const dirVec = ({ yaw, pitch }) => {
    const y = degToRad(yaw), p = degToRad(pitch);
    return [-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
  };
  const angDist = (a, b) => {
    const u = dirVec(a), v = dirVec(b);
    const dot = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
    return (Math.acos(dot) * 180) / Math.PI;
  };

  let finalists = [];
  if (fixedAngle) {
    finalists = [{ yaw: fixedAngle.yaw, pitch: fixedAngle.pitch, iou: 0 }];
  } else {
    const maxPitch = Math.max(0, Math.min(89, job.set.pitchRange ?? 8));
    const pitches = maxPitch === 0 ? [0] : maxPitch <= 15 ? [-maxPitch, 0, maxPitch] : [-45, -22, 0, 22, 45].filter((p) => Math.abs(p) <= maxPitch);
    if (!pitches.includes(0)) pitches.push(0);
    const candidates = [];
    for (const pitch of pitches) {
      for (let yaw = 0; yaw < 360; yaw += 15) {
        candidates.push({ yaw, pitch, iou: scorePose(yaw, pitch) });
      }
    }
    if (maxPitch >= 80) {
      for (const pitch of [-89, 89]) candidates.push({ yaw: 0, pitch, iou: scorePose(0, pitch) });
    }
    candidates.sort((a, b) => b.iou - a.iou);

    // Pick top 6 distinct coarse peaks + explicitly include opposite hemisphere of top peak so front & back are both refined
    const peaks = [];
    for (const c of candidates) {
      if (!peaks.some((p) => angDist(c, p) < 25)) peaks.push({ ...c });
      if (peaks.length >= 6) break;
    }
    if (peaks.length) {
      const oppYaw = (peaks[0].yaw + 180) % 360;
      const opp = { yaw: oppYaw, pitch: peaks[0].pitch, iou: scorePose(oppYaw, peaks[0].pitch) };
      if (!peaks.some((p) => angDist(opp, p) < 25)) peaks.push(opp);
    }

    // Stage 2: Coarse-to-fine coordinate refinement around each peak
    const refined = [];
    for (const peak of peaks) {
      let curYaw = peak.yaw, curPitch = peak.pitch, curIou = peak.iou;
      for (const step of [7.5, 3, 1]) {
        let improved = true;
        while (improved) {
          improved = false;
          for (const [dy, dp] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
            const np = Math.max(-maxPitch, Math.min(maxPitch, curPitch + dp));
            const ny = ((curYaw + dy) % 360 + 360) % 360;
            if (dp !== 0 && np === curPitch) continue;
            const sc = scorePose(ny, np);
            if (sc > curIou + 0.05) { curYaw = ny; curPitch = np; curIou = sc; improved = true; }
          }
        }
      }
      const signedYaw = curYaw > 180 ? curYaw - 360 : curYaw;
      const entry = { yaw: signedYaw, pitch: curPitch, iou: curIou };
      const dup = refined.find((r) => angDist(r, entry) < 20);
      if (dup) { if (entry.iou > dup.iou) Object.assign(dup, entry); }
      else refined.push(entry);
    }

    refined.sort((a, b) => b.iou - a.iou);
    // Keep top finalist plus any distinct competing side (>= 45 deg away) within tieMargin + 4 at 64x64 to evaluate on the SAME hi-res aligned grid
    const topCoarse = refined[0]?.iou ?? 0;
    finalists = refined.length ? [refined[0]] : [{ yaw: 0, pitch: 0, iou: 0 }];
    for (const r of refined.slice(1)) {
      if (finalists.length >= 3) break;
      if (topCoarse - r.iou <= tieMargin + 4 && finalists.every((f) => angDist(f, r) >= 45)) {
        finalists.push(r);
      }
    }
  }

  // 5. Evaluate every finalist on the exact same high-resolution (384 -> 80 padded alignment -> 256) grid
  renderer.setSize(HI_N, HI_N, false);
  const hiBuf = new Uint8Array(HI_N * HI_N * 4);
  const PAD_N = 80, PAD_FILL = 0.50, OV_N = 256;
  const skPad = normalizeMask(sketchInfo.mask, sketchInfo.w, sketchInfo.h, sketchInfo.box, PAD_N, PAD_FILL);

  const evaluateFinalist = (yawDeg, pitchDeg) => {
    const mdRaw = renderMask(HI_N, yawDeg, pitchDeg, hiBuf);
    const mdBox = maskBounds(mdRaw, HI_N, HI_N);
    if (!mdBox) return null;
    const alignIou = (sMul, dx, dy) => computeIou(skPad.grid, normalizeMask(mdRaw, HI_N, HI_N, mdBox, PAD_N, PAD_FILL, sMul, dx, dy).grid);
    let bestScale = 1, bestDx = 0, bestDy = 0, bestAlign = alignIou(1, 0, 0);
    for (const dx of [-10, -5, 0, 5, 10]) {
      for (const dy of [-10, -5, 0, 5, 10]) {
        const iou = alignIou(1, dx, dy);
        if (iou > bestAlign + 0.05) { bestAlign = iou; bestDx = dx; bestDy = dy; }
      }
    }
    for (const sMul of [0.85, 0.92, 1.08, 1.15]) {
      const iou = alignIou(sMul, bestDx, bestDy);
      if (iou > bestAlign + 0.05) { bestAlign = iou; bestScale = sMul; }
    }
    for (const [ds, dp] of [[0.04, 2], [0.02, 1]]) {
      let improved = true;
      while (improved) {
        improved = false;
        for (const [ns, ndx, ndy] of [
          [bestScale + ds, bestDx, bestDy], [bestScale - ds, bestDx, bestDy],
          [bestScale, bestDx + dp, bestDy], [bestScale, bestDx - dp, bestDy],
          [bestScale, bestDx, bestDy + dp], [bestScale, bestDx, bestDy - dp],
        ]) {
          if (ns < 0.78 || ns > 1.25 || Math.abs(ndx) > 14 || Math.abs(ndy) > 14) continue;
          const iou = alignIou(ns, ndx, ndy);
          if (iou > bestAlign + 0.05) { bestAlign = iou; bestScale = ns; bestDx = ndx; bestDy = ndy; improved = true; }
        }
      }
    }
    const dxFrac = bestDx / (PAD_N * PAD_FILL), dyFrac = bestDy / (PAD_N * PAD_FILL);
    const skW = sketchInfo.box.w / Math.max(sketchInfo.box.w, sketchInfo.box.h);
    const skH = sketchInfo.box.h / Math.max(sketchInfo.box.w, sketchInfo.box.h);
    const mdW = (mdBox.w / Math.max(mdBox.w, mdBox.h)) * bestScale;
    const mdH = (mdBox.h / Math.max(mdBox.w, mdBox.h)) * bestScale;
    const unionMinX = Math.min(-skW / 2, dxFrac - mdW / 2), unionMaxX = Math.max(skW / 2, dxFrac + mdW / 2);
    const unionMinY = Math.min(-skH / 2, dyFrac - mdH / 2), unionMaxY = Math.max(skH / 2, dyFrac + mdH / 2);
    const unionSpan = Math.max(unionMaxX - unionMinX, unionMaxY - unionMinY, 1e-6);
    const ovFill = 0.84 / unionSpan;
    const shiftX = -((unionMinX + unionMaxX) / 2) * (OV_N * ovFill);
    const shiftY = -((unionMinY + unionMaxY) / 2) * (OV_N * ovFill);
    const skHi = normalizeMask(sketchInfo.mask, sketchInfo.w, sketchInfo.h, sketchInfo.box, OV_N, ovFill, 1, shiftX, shiftY);
    const mdHi = normalizeMask(mdRaw, HI_N, HI_N, mdBox, OV_N, ovFill, bestScale, shiftX + dxFrac * (OV_N * ovFill), shiftY + dyFrac * (OV_N * ovFill));
    let inter = 0, uni = 0;
    const extraMask = new Uint8Array(OV_N * OV_N), missingMask = new Uint8Array(OV_N * OV_N);
    for (let i = 0; i < OV_N * OV_N; i++) {
      const s = skHi.grid[i], m = mdHi.grid[i];
      if (s && m) inter++;
      if (s || m) uni++;
      if (m && !s) extraMask[i] = 1;
      if (s && !m) missingMask[i] = 1;
    }
    const iouPct = uni ? (inter / uni) * 100 : 0;
    return { yaw: yawDeg, pitch: pitchDeg, mdRaw, mdBox, skHi, mdHi, extraMask, missingMask, uni, iouPct };
  };

  const evaluated = finalists.map((f) => evaluateFinalist(f.yaw, f.pitch)).filter(Boolean);
  if (!evaluated.length) {
    root.traverse((o) => { if (!o.isMesh) return; o.geometry?.dispose(); for (const m of [o.material].flat()) m?.dispose(); });
    silMat.dispose(); clayMat.dispose(); renderer.dispose(); renderer.forceContextLoss();
    for (const id of checks) job.unchecked(id, "no-model");
    return;
  }

  evaluated.sort((a, b) => b.iouPct - a.iouPct);
  const bestHiIou = evaluated[0].iouPct;

  // Apply front-hemisphere tie-break ONLY among finalists passing minMatch and within tieMargin of bestHiIou;
  // never let front tie-break downgrade a finalist that passes silhouette.iou to one that fails it.
  let chosen = evaluated[0], ambiguousAlt = null, sameSideAlt = null, mirrorOnly = false;
  if (!fixedAngle) {
    const qualified = evaluated.filter((e) => e.iouPct >= job.set.minMatch && bestHiIou - e.iouPct <= tieMargin);
    const passingIou = qualified.filter((e) => e.iouPct >= silOpts.iou);
    const pickPool = passingIou.length ? passingIou : qualified;
    if (pickPool.length > 1) {
      pickPool.sort((a, b) => {
        const aFront = Math.abs(a.yaw) <= 90 ? 0 : 1, bFront = Math.abs(b.yaw) <= 90 ? 0 : 1;
        if (aFront !== bFront) return aFront - bFront;
        if (Math.abs(a.pitch) !== Math.abs(b.pitch)) return Math.abs(a.pitch) - Math.abs(b.pitch);
        if (Math.abs(a.yaw) !== Math.abs(b.yaw)) return Math.abs(a.yaw) - Math.abs(b.yaw);
        return b.iouPct - a.iouPct;
      });
      chosen = pickPool[0];
    } else if (pickPool.length === 1) {
      chosen = pickPool[0];
    }
    const tieAlts = evaluated.filter((e) => e !== chosen && e.iouPct >= job.set.minMatch && angDist(e, chosen) >= 45 && Math.abs(chosen.iouPct - e.iouPct) <= tieMargin);
    if (tieAlts.length) {
      // Check ALL competing finalists: if ANY differs in silhouette (IoU < 97%), flag ambiguous look
      // (even when front and back are identical, a differing side view within tieMargin must not be hidden).
      const chosenNorm = normalizeMask(chosen.mdRaw, HI_N, HI_N, chosen.mdBox, OV_N, 0.84).grid;
      for (const alt of tieAlts) {
        const sideIou = computeIou(chosenNorm, normalizeMask(alt.mdRaw, HI_N, HI_N, alt.mdBox, OV_N, 0.84).grid);
        if (sideIou < 97) {
          if (!ambiguousAlt || alt.iouPct > ambiguousAlt.iouPct) ambiguousAlt = { ...alt, sideIou };
        } else if (!sameSideAlt) {
          sameSideAlt = { ...alt, sideIou };
        }
      }
      if (ambiguousAlt) sameSideAlt = null;
    }

    // Orthographic mirror-only check (in ortho, back view mirrors front; in perspective, back is an honest back view, not a mirror)
    if (isOrtho && Math.abs(chosen.yaw) > 110) {
      const oppYaw = chosen.yaw > 0 ? chosen.yaw - 180 : chosen.yaw + 180;
      const oppEval = evaluateFinalist(oppYaw, chosen.pitch);
      if (oppEval && chosen.iouPct - oppEval.iouPct > mirrorGap) mirrorOnly = true;
    }
  }

  const bestYaw = chosen.yaw, bestPitch = chosen.pitch;
  const { mdBox, skHi, mdHi, extraMask, missingMask, uni, iouPct } = chosen;

  // Render lit studio preview of the model from the exact same winning pose
  setCameraPose(T, camera, isOrtho, bounds.box, mid, R, bestYaw, bestPitch, 0.82);
  const putLight = (l, x, y, z) => {
    l.position.set(x, y, z).applyQuaternion(camera.quaternion).multiplyScalar(R * 4).add(mid);
    l.target.position.copy(mid);
    l.target.updateMatrixWorld();
  };
  putLight(key, 0.65, 0.75, 0.85);
  putLight(fill, -0.85, 0.25, 0.65);
  putLight(rim, 0.1, 0.7, -1.0);
  scene.overrideMaterial = clayMat;
  renderer.clear(true, true, true);
  renderer.render(scene, camera);
  scene.overrideMaterial = null;
  const litCanvas = new OffscreenCanvas(HI_N, HI_N);
  litCanvas.getContext("2d").drawImage(glCanvas, 0, 0);

  // Release WebGL resources immediately
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    for (const m of [o.material].flat()) m?.dispose();
  });
  silMat.dispose();
  clayMat.dispose();
  renderer.dispose();
  renderer.forceContextLoss();

  const mAspect = mdBox.w / Math.max(1, mdBox.h);
  const sAspect = sketchInfo.box.w / Math.max(1, sketchInfo.box.h);
  const aspectDiff = (Math.abs(mAspect - sAspect) / Math.max(mAspect, sAspect)) * 100;

  const yawOut = Number(bestYaw.toFixed(1)), pitchOut = Number(bestPitch.toFixed(1));
  job.fact("fact.pose", undefined, undefined, { yaw: yawOut, pitch: pitchOut, projection, iou: Number(iouPct.toFixed(1)) });
  if (ambiguousAlt && iouPct >= job.set.minMatch && !job.on("silhouette")) {
    job.fact("fact.ambiguous", undefined, undefined, {
      altYaw: Number(ambiguousAlt.yaw.toFixed(1)),
      altPitch: Number(ambiguousAlt.pitch.toFixed(1)),
      altIou: Number(ambiguousAlt.iouPct.toFixed(1)),
      iou: Number(iouPct.toFixed(1)),
    });
  } else if (sameSideAlt && iouPct >= job.set.minMatch) {
    job.fact("fact.sameSides", undefined, undefined, {
      altYaw: Number(sameSideAlt.yaw.toFixed(1)),
      altPitch: Number(sameSideAlt.pitch.toFixed(1)),
      sideIou: Number(sameSideAlt.sideIou.toFixed(1)),
    });
  }
  job.fact("fact.aspect", undefined, undefined, {
    mAspect: Number(mAspect.toFixed(2)),
    sAspect: Number(sAspect.toFixed(2)),
    diff: Number(aspectDiff.toFixed(1)),
  });

  const bulgeLimit = job.on("bulge") ? job.of("bulge") : null;
  let flaggedBulges = [];
  if (bulgeLimit) {
    const subjectDiag = Math.hypot(sketchInfo.box.w * skHi.sc, sketchInfo.box.h * skHi.sc);
    const allBulges = [
      ...findBulges(extraMask, skHi.grid, OV_N, OV_N, uni, subjectDiag, "extra"),
      ...findBulges(missingMask, mdHi.grid, OV_N, OV_N, uni, subjectDiag, "missing"),
    ].sort((a, b) => b.areaPct - a.areaPct);
    flaggedBulges = allBulges.filter(
      (b) => b.depthPct >= bulgeLimit.depth && (b.areaPct >= bulgeLimit.area || b.spanPct >= bulgeLimit.span),
    );
  }

  // Auto-match failure guard: below minMatch, do not emit random mismatch faults — report unchecked honestly
  const matchFailed = !fixedAngle && iouPct < job.set.minMatch;

  let shot;
  if (job.set.sheet) {
    const head = ru
      ? `${modelName} и ${sketchName} · совпадение ${iouPct.toFixed(1)}% · поворот ${yawOut}°, наклон ${pitchOut}° · пропорции расходятся на ${aspectDiff.toFixed(1)}%`
      : `${modelName} vs ${sketchName} · IoU ${iouPct.toFixed(1)}% · yaw ${yawOut}°, pitch ${pitchOut}° · aspect Δ${aspectDiff.toFixed(1)}%`;
    shot = await job.image("overlay.png", await job.io.png(
      makeOverlaySheet(sketchInfo, litCanvas, skHi.grid, mdHi.grid, OV_N, matchFailed ? [] : flaggedBulges, head, ru),
    ));
  }

  if (matchFailed) {
    for (const id of checks) job.unchecked(id, "no-match");
    return;
  }

  if (job.on("silhouette")) {
    const limit = job.of("silhouette").iou;
    if (iouPct < limit) {
      job.find("silhouette", {
        vars: { model: modelName, sketch: sketchName, iou: Number(iouPct.toFixed(1)), yaw: yawOut, pitch: pitchOut, limit },
        measured: Number(iouPct.toFixed(1)),
        limit,
        unit: "%",
        where: { file: modelPath, yaw: yawOut, pitch: pitchOut, iou: Number(iouPct.toFixed(1)) },
        shot,
      });
    } else if (mirrorOnly) {
      job.find("silhouette", {
        as: "look",
        key: "mirror",
        say: "silhouette.mirror",
        vars: { model: modelName, sketch: sketchName, iou: Number(iouPct.toFixed(1)), yaw: yawOut },
        measured: Number(iouPct.toFixed(1)),
        unit: "%",
        where: { file: modelPath, yaw: yawOut, pitch: pitchOut, mirrored: true },
        shot,
      });
    } else if (ambiguousAlt) {
      job.find("silhouette", {
        as: "look",
        key: "another side",
        worse: "less",
        say: "silhouette.ambiguous",
        vars: {
          model: modelName,
          sketch: sketchName,
          yaw: yawOut,
          pitch: pitchOut,
          iou: Number(iouPct.toFixed(1)),
          altYaw: Number(ambiguousAlt.yaw.toFixed(1)),
          altPitch: Number(ambiguousAlt.pitch.toFixed(1)),
          altIou: Number(ambiguousAlt.iouPct.toFixed(1)),
        },
        measured: Number(Math.abs(iouPct - ambiguousAlt.iouPct).toFixed(1)),
        limit: tieMargin,
        unit: "%",
        where: {
          file: modelPath,
          yaw: yawOut,
          pitch: pitchOut,
          iou: Number(iouPct.toFixed(1)),
          altYaw: Number(ambiguousAlt.yaw.toFixed(1)),
          altPitch: Number(ambiguousAlt.pitch.toFixed(1)),
          altIou: Number(ambiguousAlt.iouPct.toFixed(1)),
        },
        shot,
      });
    }
  }

  if (job.on("proportions")) {
    const limit = job.of("proportions").aspect;
    if (aspectDiff > limit) {
      job.find("proportions", {
        vars: {
          model: modelName,
          sketch: sketchName,
          diff: Number(aspectDiff.toFixed(1)),
          mAspect: Number(mAspect.toFixed(2)),
          sAspect: Number(sAspect.toFixed(2)),
        },
        measured: Number(aspectDiff.toFixed(1)),
        limit,
        unit: "%",
        where: { file: modelPath, modelAspect: Number(mAspect.toFixed(3)), sketchAspect: Number(sAspect.toFixed(3)) },
        shot,
      });
    }
  }

  if (job.on("bulge")) {
    for (const b of flaggedBulges.slice(0, 6)) {
      const bbox = `[${b.x}, ${b.y}, ${b.w}x${b.h}]`;
      job.find("bulge", {
        vars: {
          kind: b.kind === "extra" ? (ru ? "у модели лишнее" : "extra in the model") : (ru ? "у модели не хватает" : "missing in the model"),
          bbox,
          area: Number(b.areaPct.toFixed(1)),
          span: Number(b.spanPct.toFixed(1)),
          depth: Number(b.depthPct.toFixed(1)),
        },
        measured: Number((b.areaPct < bulgeLimit.area ? b.spanPct : b.areaPct).toFixed(1)),
        limit: b.areaPct < bulgeLimit.area ? bulgeLimit.span : bulgeLimit.area,
        unit: "%",
        where: { file: modelPath, kind: b.kind, x: b.x, y: b.y, w: b.w, h: b.h, spanPct: Number(b.spanPct.toFixed(1)), depthPct: Number(b.depthPct.toFixed(1)) },
        place: bbox,
        key: b.kind,
        shot,
      });
    }
  }
}
