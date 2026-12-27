// Perceptual before/after visual diff (shift- and recompression-tolerant) and multi-image series consistency checker.

const SRGB = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

const baseOf = (p) => p.replace(/^.*[\\/]/, "");
const hex = ([r, g, b]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const parseHex = (s) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(s).trim());
  if (!m) throw new Error(`"${s}" is not a colour: "#1c2333"`);
  return m.slice(1).map((x) => parseInt(x, 16));
};

function rgbToLab(r, g, b) {
  const R = SRGB[r], G = SRGB[g], B = SRGB[b];
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const deSq = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const de = (a, b) => Math.sqrt(deSq(a, b));

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Cluster quantized colour counts into top distinct representative colours. */
function dominantColours(counts, most = 6, mergeDe = 10) {
  const out = [];
  for (const [key, n] of [...counts].sort((a, b) => b[1] - a[1])) {
    const rgb = [(key >> 16) & 255, (key >> 8) & 255, key & 255];
    const lab = rgbToLab(rgb[0], rgb[1], rgb[2]);
    const near = out.find((x) => de(x.lab, lab) < mergeDe);
    if (near) near.n += n;
    else if (out.length < most) out.push({ rgb, lab, n });
  }
  return out.sort((a, b) => b.n - a.n);
}

/** Compute perceptual distance between pixel at i in A and pixel at j in B, weighted by effective visibility (alpha). */
function pixelDe(dataA, i, dataB, j) {
  const a1 = dataA[i + 3], a2 = dataB[j + 3];
  if (a1 < 8 && a2 < 8) return 0;
  if (dataA[i] === dataB[j] && dataA[i + 1] === dataB[j + 1] && dataA[i + 2] === dataB[j + 2] && a1 === a2) return 0;
  const vis = Math.max(a1, a2) / 255;
  const alphaDiff = Math.abs(a1 - a2) / 255;
  const colDe = de(rgbToLab(dataA[i], dataA[i + 1], dataA[i + 2]), rgbToLab(dataB[j], dataB[j + 1], dataB[j + 2])) * vis;
  return Math.max(colDe, alphaDiff * 100);
}

/** Connected-component clustering of a binary diff mask (8-connected). */
function findClusters(mask, w, h, minArea) {
  const seen = new Uint8Array(w * h);
  const clusters = [];
  const stack = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!mask[idx] || seen[idx]) continue;
      seen[idx] = 1;
      stack.push(idx);
      let count = 0, x0 = x, y0 = y, x1 = x, y1 = y, maxVal = 0;
      while (stack.length) {
        const cur = stack.pop();
        const cx = cur % w, cy = (cur - cx) / w;
        count++;
        if (mask[cur] > maxVal) maxVal = mask[cur];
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
            if (mask[ni] && !seen[ni]) { seen[ni] = 1; stack.push(ni); }
          }
        }
      }
      if (count >= minArea) clusters.push({ count, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, maxDe: maxVal });
    }
  }
  return clusters.sort((a, b) => b.count - a.count);
}

/** Build before/after/heatmap triptych canvas with red boxes around detected difference clusters. */
function makeDiffSheet(imgA, imgB, heat, clusters, maxDe, share, ru) {
  const { width: w, height: h } = imgA;
  const tile = Math.min(480, Math.max(220, Math.max(w, h)));
  const scale = Math.min(tile / w, tile / h);
  const dw = Math.max(1, Math.round(w * scale)), dh = Math.max(1, Math.round(h * scale));
  const pad = 14, headH = 50, labelH = 30;
  const cw = pad * 4 + dw * 3, ch = headH + labelH + dh + pad * 2;
  const out = new OffscreenCanvas(cw, ch);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#11161f";
  ctx.fillRect(0, 0, cw, ch);

  const toCanvas = (img) => {
    const c = new OffscreenCanvas(img.width, img.height);
    c.getContext("2d").putImageData(img, 0, 0);
    return c;
  };
  const heatImg = new ImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const k = i * 4, v = heat[i];
    if (v > 0) {
      const t = Math.min(1, v / 60);
      heatImg.data[k] = 255;
      heatImg.data[k + 1] = Math.round(140 * (1 - t));
      heatImg.data[k + 2] = 30;
      heatImg.data[k + 3] = 255;
    } else {
      const g = Math.round((imgA.data[k] * 0.3 + imgA.data[k + 1] * 0.59 + imgA.data[k + 2] * 0.11) * 0.42);
      heatImg.data[k] = g;
      heatImg.data[k + 1] = g + 4;
      heatImg.data[k + 2] = g + 10;
      heatImg.data[k + 3] = 255;
    }
  }

  ctx.fillStyle = "#e8eef7";
  ctx.font = "600 20px sans-serif";
  ctx.textBaseline = "middle";
  const head = ru
    ? `Сравнение ${w}×${h}   ·   изменилось мест: ${clusters.length}, это ${share.toFixed(2)}% кадра`
    : `Diff ${w}×${h}   ·   ${clusters.length} region(s) (${share.toFixed(2)}%, max ΔE ${maxDe.toFixed(1)})`;
  ctx.fillText(head, pad, headH / 2, cw - 2 * pad);

  const titles = ru ? ["Было", "Стало", "Что изменилось"] : ["Before", "After", "Difference"];
  const panels = [toCanvas(imgA), toCanvas(imgB), toCanvas(heatImg)];
  panels.forEach((p, idx) => {
    const x = pad + idx * (dw + pad), y = headH + labelH;
    ctx.fillStyle = "#a7b4c8";
    ctx.font = "600 18px sans-serif";
    ctx.fillText(titles[idx], x, headH + labelH / 2);
    ctx.imageSmoothingEnabled = scale < 1;
    ctx.drawImage(p, x, y, dw, dh);
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, dw - 1, dh - 1);
    if (idx === 2) {
      ctx.strokeStyle = "#ff3b3b";
      ctx.lineWidth = 2;
      for (const cl of clusters.slice(0, 12)) {
        const bx = x + Math.floor(cl.x * scale) - 2, by = y + Math.floor(cl.y * scale) - 2;
        const bw = Math.max(8, Math.ceil(cl.w * scale) + 4), bh = Math.max(8, Math.ceil(cl.h * scale) + 4);
        ctx.strokeRect(bx, by, bw, bh);
      }
    }
  });
  return out;
}

/** Run before/after visual diff mode. */
async function runDiff(job, beforePath, afterPath) {
  let imgA, imgB;
  try { imgA = await job.io.pixels(beforePath); } catch {
    job.fact("fact.unreadable", undefined, undefined, { file: baseOf(beforePath) });
    for (const id of ["diff", "size"]) job.unchecked(id, "unreadable");
    return;
  }
  try { imgB = await job.io.pixels(afterPath); } catch {
    job.fact("fact.unreadable", undefined, undefined, { file: baseOf(afterPath) });
    for (const id of ["diff", "size"]) job.unchecked(id, "unreadable");
    return;
  }
  const fileB = baseOf(afterPath);
  job.fact("fact.size", undefined, undefined, { w: imgA.width, h: imgA.height });

  if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
    job.find("size", {
      vars: { file: fileB, w: imgB.width, h: imgB.height, ew: imgA.width, eh: imgA.height },
      where: { file: afterPath, width: imgB.width, height: imgB.height },
    });
    job.unchecked("diff", "size-mismatch");
    return;
  }

  const w = imgA.width, h = imgA.height, dA = imgA.data, dB = imgB.data;
  const { far, shift, cluster: minCluster, share: maxShare } = job.of("diff");
  const heat = new Float32Array(w * h);

  // Bidirectional shift-tolerant perceptual diff
  if (job.on("diff")) {
    const minDist = (src, dst, x, y) => {
      const i = (y * w + x) * 4;
      const d0 = pixelDe(src, i, dst, i);
      if (d0 <= far || shift === 0) return d0;
      let best = d0;
      for (let dy = -shift; dy <= shift; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -shift; dx <= shift; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const v = pixelDe(src, i, dst, (ny * w + nx) * 4);
          if (v < best) { best = v; if (best <= far) return best; }
        }
      }
      return best;
    };

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        // fast-path skip exact pixel match
        if (dA[p] === dB[p] && dA[p + 1] === dB[p + 1] && dA[p + 2] === dB[p + 2] && dA[p + 3] === dB[p + 3]) continue;
        const d = Math.max(minDist(dA, dB, x, y), minDist(dB, dA, x, y));
        if (d > far) heat[y * w + x] = d;
      }
    }

    const clusters = findClusters(heat, w, h, minCluster);
    const strongClusters = clusters.filter((c) => c.maxDe >= far * 2);
    const changedPixels = clusters.reduce((s, c) => s + c.count, 0);
    const share = (changedPixels / (w * h)) * 100;
    const maxDe = clusters.reduce((m, c) => Math.max(m, c.maxDe), 0);

    // Detect global tint/gamma/exposure shifts below per-pixel far using 16x16 cell Lab means
    const cell = 16, cols = Math.max(1, Math.ceil(w / cell)), rows = Math.max(1, Math.ceil(h / cell));
    let shiftedCells = 0, totalCells = 0, sumLA = 0, sumAA = 0, sumBA = 0, sumLB = 0, sumAB = 0, sumBB = 0, totalPx = 0;
    for (let cy = 0; cy < rows; cy++) {
      const y0 = cy * cell, y1 = Math.min(h, y0 + cell);
      for (let cx = 0; cx < cols; cx++) {
        const x0 = cx * cell, x1 = Math.min(w, x0 + cell);
        let lA = 0, aA = 0, bA = 0, lB = 0, aB = 0, bB = 0, n = 0;
        const step = (y1 - y0) * (x1 - x0) > 64 ? 2 : 1;
        for (let y = y0; y < y1; y += step) {
          for (let x = x0; x < x1; x += step) {
            const p = (y * w + x) * 4;
            const wA = dA[p + 3] / 255, wB = dB[p + 3] / 255;
            const labA = rgbToLab(Math.round(dA[p] * wA + 128 * (1 - wA)), Math.round(dA[p + 1] * wA + 128 * (1 - wA)), Math.round(dA[p + 2] * wA + 128 * (1 - wA)));
            const labB = rgbToLab(Math.round(dB[p] * wB + 128 * (1 - wB)), Math.round(dB[p + 1] * wB + 128 * (1 - wB)), Math.round(dB[p + 2] * wB + 128 * (1 - wB)));
            lA += labA[0]; aA += labA[1]; bA += labA[2];
            lB += labB[0]; aB += labB[1]; bB += labB[2];
            n++;
          }
        }
        if (!n) continue;
        totalCells++;
        sumLA += lA; sumAA += aA; sumBA += bA;
        sumLB += lB; sumAB += aB; sumBB += bB;
        totalPx += n;
        if (de([lA / n, aA / n, bA / n], [lB / n, aB / n, bB / n]) > far / 2) shiftedCells++;
      }
    }
    const shiftedPct = totalCells ? (shiftedCells / totalCells) * 100 : 0;
    const globalMeanDe = totalPx ? de([sumLA / totalPx, sumAA / totalPx, sumBA / totalPx], [sumLB / totalPx, sumAB / totalPx, sumBB / totalPx]) : 0;
    const hasGlobalShift = shiftedPct >= 35 && globalMeanDe > far * 0.45;

    job.fact("fact.diff", undefined, undefined, {
      share: Number(share.toFixed(2)),
      regions: clusters.length,
      maxDe: Number(Math.max(maxDe, hasGlobalShift ? globalMeanDe : 0).toFixed(1)),
    });

    let shot;
    if (job.set.sheet) {
      shot = await job.image("diff.png", await job.io.png(makeDiffSheet(imgA, imgB, heat, clusters, Math.max(maxDe, hasGlobalShift ? globalMeanDe : 0), share, job.lang === "ru")));
    }

    if (clusters.length && (share > maxShare || strongClusters.length > 0)) {
      const top = strongClusters[0] ?? clusters[0];
      const bbox = `[${top.x}, ${top.y}, ${top.w}x${top.h}]`;
      job.find("diff", {
        vars: { regions: clusters.length, share: Number(share.toFixed(2)), maxDe: Number(maxDe.toFixed(1)), bbox },
        measured: Number((strongClusters.length && share <= maxShare ? top.maxDe : share).toFixed(2)),
        limit: strongClusters.length && share <= maxShare ? far * 2 : maxShare,
        unit: strongClusters.length && share <= maxShare ? "ΔE" : "%",
        where: { file: afterPath, regions: clusters.slice(0, 10).map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h, area: c.count, maxDe: Number(c.maxDe.toFixed(1)) })) },
        place: bbox,
        shot,
      });
    } else if (hasGlobalShift) {
      job.find("diff", {
        say: "diff.global",
        vars: { cells: Number(shiftedPct.toFixed(1)), meanDe: Number(globalMeanDe.toFixed(1)) },
        measured: Number(globalMeanDe.toFixed(1)),
        limit: Number((far / 2).toFixed(1)),
        unit: "ΔE",
        where: { file: afterPath, shiftedCellsPct: Number(shiftedPct.toFixed(1)), meanDe: Number(globalMeanDe.toFixed(1)) },
        shot,
      });
    }
  }
}

/** Segment the foreground subject of an image using alpha or uniform border background. */
function analyzeImage(img, clear, bgFar) {
  const { width: w, height: h, data } = img;
  const stride = w * h > 262_144 ? 2 : 1;

  // Check border transparency and border colour uniformity
  let borderTotal = 0, borderClear = 0;
  const borderR = [], borderG = [], borderB = [];
  const sampleBorder = (x, y) => {
    const k = (y * w + x) * 4;
    borderTotal++;
    if (data[k + 3] < clear) { borderClear++; return; }
    borderR.push(data[k]); borderG.push(data[k + 1]); borderB.push(data[k + 2]);
  };
  for (let x = 0; x < w; x += stride) { sampleBorder(x, 0); sampleBorder(x, h - 1); }
  for (let y = stride; y < h - 1; y += stride) { sampleBorder(0, y); sampleBorder(w - 1, y); }

  const useAlpha = borderClear / Math.max(1, borderTotal) >= 0.05;
  let hasBackground = useAlpha;
  let bgLab = null;

  if (!useAlpha && borderR.length) {
    const mr = Math.round(median(borderR)), mg = Math.round(median(borderG)), mb = Math.round(median(borderB));
    bgLab = rgbToLab(mr, mg, mb);
    let uniform = 0;
    for (let i = 0; i < borderR.length; i++) {
      if (de(rgbToLab(borderR[i], borderG[i], borderB[i]), bgLab) <= bgFar) uniform++;
    }
    hasBackground = uniform / borderR.length >= 0.85;
  }

  let minX = w, minY = h, maxX = -1, maxY = -1, fgCount = 0;
  const lumas = [], aVals = [], bVals = [], counts = new Map();
  const isFg = (k) => {
    if (data[k + 3] < clear) return false;
    if (!hasBackground) return true;
    if (useAlpha) return true;
    return de(rgbToLab(data[k], data[k + 1], data[k + 2]), bgLab) > bgFar;
  };

  // Scan every pixel for exact subject bounds so 1px whiskers/edges are never missed; subsample colour/luma stats by stride.
  for (let y = 0; y < h; y++) {
    const sampleRow = y % stride === 0;
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (!isFg(k)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (sampleRow && x % stride === 0) {
        fgCount++;
        const r = data[k], g = data[k + 1], b = data[k + 2];
        const qk = ((r & 0xf0) << 16) | ((g & 0xf0) << 8) | (b & 0xf0);
        counts.set(qk, (counts.get(qk) ?? 0) + 1);
        const lab = rgbToLab(r, g, b);
        lumas.push(lab[0]); aVals.push(lab[1]); bVals.push(lab[2]);
      }
    }
  }

  // Fallback if foreground exists solely on non-stride pixels
  if (maxX >= 0 && fgCount === 0) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const k = (y * w + x) * 4;
        if (!isFg(k)) continue;
        fgCount++;
        const r = data[k], g = data[k + 1], b = data[k + 2];
        const qk = ((r & 0xf0) << 16) | ((g & 0xf0) << 8) | (b & 0xf0);
        counts.set(qk, (counts.get(qk) ?? 0) + 1);
        const lab = rgbToLab(r, g, b);
        lumas.push(lab[0]); aVals.push(lab[1]); bVals.push(lab[2]);
      }
    }
  }

  if (maxX < 0) return { w, h, img, hasBackground, bgLab, empty: true, counts, dominant: [], luma: 0, chroma: 0, hue: 0, box: null };

  const bw = maxX - minX + 1, bh = maxY - minY + 1;
  const margins = {
    left: (minX / w) * 100,
    right: ((w - 1 - maxX) / w) * 100,
    top: (minY / h) * 100,
    bottom: ((h - 1 - maxY) / h) * 100,
  };
  let minEdge = "left", minMargin = margins.left;
  for (const edge of ["right", "top", "bottom"]) {
    if (margins[edge] < minMargin) { minMargin = margins[edge]; minEdge = edge; }
  }
  const scalePct = (Math.max(bw / w, bh / h)) * 100;
  const cx = ((minX + maxX) / 2) / w * 100;
  const cy = ((minY + maxY) / 2) / h * 100;
  const medA = median(aVals), medB = median(bVals);

  return {
    w, h, img, hasBackground, bgLab, empty: false, fgCount, counts,
    dominant: dominantColours(counts, 6),
    luma: median(lumas),
    chroma: Math.hypot(medA, medB),
    hue: Math.atan2(medB, medA) * (180 / Math.PI),
    box: { x: minX, y: minY, w: bw, h: bh, scalePct, cx, cy, minEdge, minMargin },
    isFg, stride,
  };
}

/** Measure visibility-weighted share of foreground pixels farther than maxDe from any Lab colour in paletteLabs. */
function measureOffPalette(item, paletteLabs, maxDe) {
  const { w, h, img, isFg, stride } = item;
  const data = img.data;
  const maxDeSq = maxDe * maxDe;
  const cache = new Map();
  let totalWeight = 0, badWeight = 0;
  const oddCounts = new Map();
  for (let y = 0; y < h; y += stride) {
    for (let x = 0; x < w; x += stride) {
      const k = (y * w + x) * 4;
      if (!isFg(k)) continue;
      const vis = data[k + 3] / 255;
      totalWeight += vis;
      const r = data[k], g = data[k + 1], b = data[k + 2];
      const ck = (r << 16) | (g << 8) | b;
      let farSq = cache.get(ck);
      if (farSq === undefined) {
        const lab = rgbToLab(r, g, b);
        farSq = Infinity;
        for (const p of paletteLabs) { const d = deSq(lab, p); if (d < farSq) { farSq = d; if (farSq <= maxDeSq) break; } }
        cache.set(ck, farSq);
      }
      // Weight perceptual distance by alpha so barely visible pixels (e.g. alpha 10/255) do not trigger false alarms
      if (farSq * vis * vis > maxDeSq) {
        badWeight += vis;
        const qk = ((r & 0xf0) << 16) | ((g & 0xf0) << 8) | (b & 0xf0);
        oddCounts.set(qk, (oddCounts.get(qk) ?? 0) + vis);
      }
    }
  }
  const share = totalWeight > 0 ? (badWeight / totalWeight) * 100 : 0;
  const colors = dominantColours(oddCounts, 4).map((x) => hex(x.rgb));
  return { share, colors };
}

/** Build a shared gamut of Lab colours that appear across at least minPeers images (prevents false alarms on distinct accent-colour icons). */
function buildPeerGamut(peers, mergeDe = 6, maxColors = 256, minPeers = 2) {
  const combined = new Map(), peerSupport = new Map();
  let total = 0;
  for (const p of peers) {
    total += p.fgCount;
    const minItem = Math.max(1, Math.floor(p.fgCount * 0.002));
    for (const [k, n] of p.counts) {
      combined.set(k, (combined.get(k) ?? 0) + n);
      if (n >= minItem) peerSupport.set(k, (peerSupport.get(k) ?? 0) + 1);
    }
  }
  const minCount = Math.max(1, Math.floor(total * 0.0005));
  const shared = new Map();
  for (const [k, n] of combined) {
    if (n >= minCount && (peerSupport.get(k) ?? 0) >= minPeers) shared.set(k, n);
  }
  if (!shared.size) return [];
  return dominantColours(shared, maxColors, mergeDe).map((c) => c.lab);
}

const TAG_LABELS = {
  SIZE: ["SIZE", "РАЗМЕР"],
  CLIP: ["CLIP", "КРАЙ"],
  SCALE: ["SCALE", "ВЕЛИЧИНА"],
  CENTER: ["CENTER", "ЦЕНТР"],
  LIGHT: ["LIGHT", "ЯРКОСТЬ"],
  PALETTE: ["PALETTE", "ЦВЕТА"],
};

const EDGE_RU = { left: "левого", right: "правого", top: "верхнего", bottom: "нижнего" };

/** Render contact sheet for a series with clean/flagged bboxes and readable localized badges. */
function makeSeriesSheet(entries, summary, ru) {
  const n = entries.length;
  const cols = n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  const tile = 260, pad = 12, headH = 50, footH = 32;
  const cw = pad + cols * (tile + pad), ch = headH + pad + rows * (tile + footH + pad);
  const out = new OffscreenCanvas(cw, ch);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#121720";
  ctx.fillRect(0, 0, cw, ch);

  ctx.fillStyle = "#e8eef7";
  ctx.font = "600 19px sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(summary, pad, headH / 2, cw - 2 * pad);

  entries.forEach((e, idx) => {
    const col = idx % cols, row = Math.floor(idx / cols);
    const x = pad + col * (tile + pad), y = headH + pad + row * (tile + footH + pad);
    ctx.fillStyle = "#1d2430";
    ctx.fillRect(x, y, tile, tile);

    const src = new OffscreenCanvas(e.w, e.h);
    src.getContext("2d").putImageData(e.img, 0, 0);
    const sc = Math.min(tile / e.w, tile / e.h);
    const dw = Math.round(e.w * sc), dh = Math.round(e.h * sc);
    const ox = x + Math.round((tile - dw) / 2), oy = y + Math.round((tile - dh) / 2);
    ctx.imageSmoothingEnabled = sc < 1;
    ctx.drawImage(src, ox, oy, dw, dh);

    if (e.box && e.hasBackground) {
      const flagged = e.tags.some((t) => ["CLIP", "SCALE", "CENTER"].includes(t));
      ctx.strokeStyle = flagged ? "#ff4242" : "rgba(68, 208, 138, 0.78)";
      ctx.lineWidth = flagged ? 2 : 1.5;
      ctx.strokeRect(ox + e.box.x * sc, oy + e.box.y * sc, e.box.w * sc, e.box.h * sc);
    }

    ctx.strokeStyle = e.tags.length ? "#ff4242" : "rgba(255,255,255,0.12)";
    ctx.lineWidth = e.tags.length ? 2 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1);

    if (e.tags.length) {
      const badge = e.tags.map((t) => (TAG_LABELS[t]?.[ru ? 1 : 0] ?? t)).join(" · ");
      ctx.font = "700 17px sans-serif";
      const bw = Math.min(tile - 12, ctx.measureText(badge).width + 14);
      ctx.fillStyle = "rgba(210, 42, 42, 0.94)";
      ctx.beginPath();
      ctx.roundRect(x + 6, y + 6, bw, 28, 5);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(badge, x + 13, y + 20, tile - 24);
    }

    ctx.fillStyle = "#c2cde0";
    ctx.font = "500 17px sans-serif";
    ctx.fillText(e.file, x + 2, y + tile + footH / 2, tile - 4);
  });
  return out;
}

async function runSeries(job, paths) {
  const paletteLabs = job.set.colors.map((s) => rgbToLab(...parseHex(s)));
  const entries = [], unreadable = [];
  for (const p of paths) {
    let img;
    try { img = await job.io.pixels(p); } catch {
      unreadable.push(p);
      job.fact("fact.unreadable", undefined, undefined, { file: baseOf(p) });
      continue;
    }
    const info = analyzeImage(img, job.set.clear, job.set.bgFar);
    entries.push({ path: p, file: baseOf(p), tags: [], ...info });
    if (info.dominant.length) {
      job.fact("fact.main", undefined, undefined, { file: baseOf(p), colors: info.dominant.map((c) => hex(c.rgb)) });
    }
  }

  const seriesChecks = ["size", "margins", "scale", "center", "light", "palette"];
  if (unreadable.length) {
    for (const id of seriesChecks) {
      job.unchecked(id, "unreadable");
      job.seen(id, entries.length, paths.length);
    }
    if (!entries.length) return;
  }

  // Reference dimensions by mode (most frequent actual size, falling back to first image on a tie so we never invent a phantom average size)
  const sizeCounts = new Map();
  for (const e of entries) {
    const key = `${e.w}x${e.h}`;
    sizeCounts.set(key, (sizeCounts.get(key) ?? 0) + 1);
  }
  let refW = entries[0].w, refH = entries[0].h, bestSizeCount = 0;
  for (const e of entries) {
    const c = sizeCounts.get(`${e.w}x${e.h}`);
    if (c > bestSizeCount) { bestSizeCount = c; refW = e.w; refH = e.h; }
  }
  const boxed = entries.filter((e) => !e.empty && e.hasBackground && e.box);
  const nonEmpty = entries.filter((e) => !e.empty);
  const medScale = median(boxed.map((e) => e.box.scalePct));
  const medCx = median(boxed.map((e) => e.box.cx));
  const medCy = median(boxed.map((e) => e.box.cy));
  const medLuma = median(nonEmpty.map((e) => e.luma));

  if (entries.length >= 2) {
    job.fact("fact.series", undefined, undefined, {
      n: entries.length,
      scale: Number(medScale.toFixed(1)),
      luma: Number(medLuma.toFixed(1)),
    });
  }

  // Flag unchecked conditions honestly
  if (entries.length < 2) {
    for (const id of ["size", "scale", "center", "light"]) job.unchecked(id, "need-two");
  }
  if (entries.some((e) => e.empty)) {
    for (const id of ["margins", "scale", "center", "light", "palette"]) job.unchecked(id, "empty-subject");
  }
  if (entries.some((e) => !e.empty && !e.hasBackground)) {
    for (const id of ["margins", "scale", "center"]) job.unchecked(id, "no-background");
  }

  // Collect findings first so sheet.png can highlight flagged items
  const findings = [];
  const push = (check, o) => findings.push({ check, o });

  // 1. Dimensions
  if (job.on("size") && entries.length >= 2) {
    for (const e of entries) {
      if (e.w !== refW || e.h !== refH) {
        e.tags.push("SIZE");
        push("size", { vars: { file: e.file, w: e.w, h: e.h, ew: refW, eh: refH }, where: { file: e.path, width: e.w, height: e.h } });
      }
    }
  }

  // 2. Margins (edge clipping)
  if (job.on("margins")) {
    const least = job.of("margins").least;
    const ru = job.lang === "ru";
    for (const e of boxed) {
      if (e.box.minMargin < least) {
        e.tags.push("CLIP");
        push("margins", {
          vars: { file: e.file, margin: Number(e.box.minMargin.toFixed(1)), edge: ru ? (EDGE_RU[e.box.minEdge] ?? e.box.minEdge) : e.box.minEdge },
          measured: Number(e.box.minMargin.toFixed(2)),
          limit: least,
          unit: "%",
          where: { file: e.path, edge: e.box.minEdge },
        });
      }
    }
  }

  // 3. Scale consistency (for 2 images compare directly so difference is not halved by averaging)
  if (job.on("scale") && boxed.length >= 2 && medScale > 0) {
    const spread = job.of("scale").spread;
    if (boxed.length === 2) {
      const [a, b] = boxed;
      const diffPct = Math.abs(b.box.scalePct - a.box.scalePct) / Math.max(a.box.scalePct, b.box.scalePct, 1e-6) * 100;
      if (diffPct > spread) {
        b.tags.push("SCALE");
        push("scale", {
          vars: { file: b.file, size: Number(b.box.scalePct.toFixed(1)), median: Number(a.box.scalePct.toFixed(1)) },
          measured: Number(diffPct.toFixed(1)),
          limit: spread,
          unit: "%",
          where: { file: b.path },
        });
      }
    } else {
      for (const e of boxed) {
        const diffPct = Math.abs(e.box.scalePct - medScale) / medScale * 100;
        if (diffPct > spread) {
          e.tags.push("SCALE");
          push("scale", {
            vars: { file: e.file, size: Number(e.box.scalePct.toFixed(1)), median: Number(medScale.toFixed(1)) },
            measured: Number(diffPct.toFixed(1)),
            limit: spread,
            unit: "%",
            where: { file: e.path },
          });
        }
      }
    }
  }

  // 4. Centering consistency (for 2 images compare directly so shift is not halved)
  if (job.on("center") && boxed.length >= 2) {
    const driftLimit = job.of("center").drift;
    if (boxed.length === 2) {
      const [a, b] = boxed;
      const drift = Math.hypot(b.box.cx - a.box.cx, b.box.cy - a.box.cy);
      if (drift > driftLimit) {
        b.tags.push("CENTER");
        push("center", {
          vars: { file: b.file, drift: Number(drift.toFixed(1)) },
          measured: Number(drift.toFixed(1)),
          limit: driftLimit,
          unit: "%",
          where: { file: b.path, cx: Number(b.box.cx.toFixed(1)), cy: Number(b.box.cy.toFixed(1)) },
        });
      }
    } else {
      for (const e of boxed) {
        const drift = Math.hypot(e.box.cx - medCx, e.box.cy - medCy);
        if (drift > driftLimit) {
          e.tags.push("CENTER");
          push("center", {
            vars: { file: e.file, drift: Number(drift.toFixed(1)) },
            measured: Number(drift.toFixed(1)),
            limit: driftLimit,
            unit: "%",
            where: { file: e.path, cx: Number(e.box.cx.toFixed(1)), cy: Number(e.box.cy.toFixed(1)) },
          });
        }
      }
    }
  }

  // 5. Brightness consistency (opaque studio backgrounds compare background L*; transparent subjects compare L* across comparable hues; for 2 images compare directly)
  if (job.on("light") && nonEmpty.length >= 2) {
    const lumaLimit = job.of("light").luma;
    const opaqueBg = nonEmpty.filter((e) => e.bgLab);
    if (opaqueBg.length === nonEmpty.length) {
      if (opaqueBg.length === 2) {
        const [a, b] = opaqueBg;
        const delta = Math.abs(b.bgLab[0] - a.bgLab[0]);
        if (delta > lumaLimit) {
          b.tags.push("LIGHT");
          push("light", {
            vars: { file: b.file, luma: Number(b.bgLab[0].toFixed(1)), median: Number(a.bgLab[0].toFixed(1)) },
            measured: Number(delta.toFixed(1)),
            limit: lumaLimit,
            unit: "L*",
            where: { file: b.path },
          });
        }
      } else {
        const medBgL = median(opaqueBg.map((e) => e.bgLab[0]));
        for (const e of opaqueBg) {
          const delta = Math.abs(e.bgLab[0] - medBgL);
          if (delta > lumaLimit) {
            e.tags.push("LIGHT");
            push("light", {
              vars: { file: e.file, luma: Number(e.bgLab[0].toFixed(1)), median: Number(medBgL.toFixed(1)) },
              measured: Number(delta.toFixed(1)),
              limit: lumaLimit,
              unit: "L*",
              where: { file: e.path },
            });
          }
        }
      }
    } else {
      const donePairs = new Set();
      for (const e of nonEmpty) {
        const similar = nonEmpty.filter((p) => {
          if (e.chroma < 15 && p.chroma < 15) return true;
          if (e.chroma < 15 || p.chroma < 15) return false;
          const dh = Math.abs((((e.hue - p.hue) + 540) % 360) - 180);
          return dh <= 40;
        });
        if (similar.length < 2) continue;
        if (similar.length === 2) {
          const key = similar.map((x) => x.file).sort().join("|");
          if (donePairs.has(key)) continue;
          donePairs.add(key);
          const [a, b] = similar;
          const delta = Math.abs(b.luma - a.luma);
          if (delta > lumaLimit) {
            b.tags.push("LIGHT");
            push("light", {
              vars: { file: b.file, luma: Number(b.luma.toFixed(1)), median: Number(a.luma.toFixed(1)) },
              measured: Number(delta.toFixed(1)),
              limit: lumaLimit,
              unit: "L*",
              where: { file: b.path },
            });
          }
        } else {
          const refL = median(similar.map((p) => p.luma));
          const delta = Math.abs(e.luma - refL);
          if (delta > lumaLimit) {
            e.tags.push("LIGHT");
            push("light", {
              vars: { file: e.file, luma: Number(e.luma.toFixed(1)), median: Number(refL.toFixed(1)) },
              measured: Number(delta.toFixed(1)),
              limit: lumaLimit,
              unit: "L*",
              where: { file: e.path },
            });
          }
        }
      }
    }
  }

  // 6. Palette (explicit set.colors -> fault; automatic shared-peer palette for >=3 images -> look, or unchecked if peers share no common colours)
  if (job.on("palette")) {
    const { far, share: maxShare, peers } = job.of("palette");
    if (paletteLabs.length) {
      for (const e of nonEmpty) {
        const res = measureOffPalette(e, paletteLabs, far);
        if (res.share > maxShare) {
          e.tags.push("PALETTE");
          push("palette", {
            vars: { file: e.file, share: Number(res.share.toFixed(1)), colors: res.colors },
            measured: Number(res.share.toFixed(2)),
            limit: maxShare,
            unit: "%",
            where: { file: e.path },
          });
        }
      }
    } else if (nonEmpty.length >= 3) {
      const sharedAll = buildPeerGamut(nonEmpty, 6, 256, 2);
      if (!sharedAll.length) {
        job.unchecked("palette", "no-palette");
      } else {
        // Without the project's own palette a detail seen from one side only is a colour the others do not have: it may be larger
        for (const e of nonEmpty) {
          const peerLabs = buildPeerGamut(nonEmpty.filter((x) => x !== e), 6, 256, 2);
          if (!peerLabs.length) continue;
          const res = measureOffPalette(e, peerLabs, far);
          if (res.share > peers) {
            e.tags.push("PALETTE");
            push("palette", {
              as: "look",
              vars: { file: e.file, share: Number(res.share.toFixed(1)), colors: res.colors },
              measured: Number(res.share.toFixed(2)),
              limit: peers,
              unit: "%",
              where: { file: e.path },
            });
          }
        }
      }
    } else {
      job.unchecked("palette", "no-palette");
    }
  }

  let shot;
  if (job.set.sheet && entries.length) {
    const summary = job.lang === "ru"
      ? `Картинок ${entries.length} · ${refW}×${refH} · предмет занимает ${medScale.toFixed(0)}% кадра · яркость ${medLuma.toFixed(0)}`
      : `Series (${entries.length}) · ${refW}×${refH} · median scale ${medScale.toFixed(0)}% · luma ${medLuma.toFixed(0)} L*`;
    shot = await job.image("series.png", await job.io.png(makeSeriesSheet(entries, summary, job.lang === "ru")));
  }

  for (const f of findings) job.find(f.check, { ...f.o, shot });
}

export async function run(job) {
  const before = job.files.before ?? [], after = job.files.after ?? [], pictures = job.files.pictures ?? [];
  if (before.length !== after.length) throw new Error("diff mode needs both before and after images");

  const mode = job.set.mode === "auto" ? (before.length ? "diff" : "series") : job.set.mode;
  if (mode === "diff") {
    const allDiff = [...before, ...after, ...pictures];
    if (allDiff.length !== 2) throw new Error("diff mode requires exactly two images");
    const a = before[0] ?? pictures[0], b = after[0] ?? pictures[1];
    if (!a || !b) throw new Error("diff mode requires exactly two images");
    await runDiff(job, a, b);
    return;
  }

  const all = [...pictures, ...before, ...after];
  if (!all.length) throw new Error("give at least one image in pictures, or both before and after");
  await runSeries(job, all);
}
