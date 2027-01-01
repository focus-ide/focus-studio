// Audio and video inspector using Chromium WebAudio and <video>: LUFS loudness, true peak, loop seam click, edge silence, black/frozen video frames, A/V sync, and visual proofs.

const AUDIO_EXTS = new Set([".wav", ".mp3", ".ogg", ".flac", ".m4a", ".aac", ".opus"]);
const VIDEO_EXTS = new Set([".webm", ".mp4", ".mov", ".mkv"]);
const LOSSY_EXTS = new Set([".mp3", ".ogg", ".aac", ".m4a", ".opus", ".webm", ".mp4", ".mov", ".mkv"]);

const extOf = (p) => { const i = p.lastIndexOf("."); return i < 0 ? "" : p.slice(i).toLowerCase(); };
const baseOf = (p) => p.replace(/^.*[\\/]/, "");

/** Design ITU-R BS.1770-4 K-weighting biquad pair (high-shelf pre-filter + RLB high-pass) for any sample rate. */
function kWeightCoeffs(fs) {
  // Stage 1: high-shelf (+4 dB above ~1.68 kHz)
  const db = 3.999843853973347, f1 = 1681.974450955533, q1 = 0.7071752369554196;
  const k1 = Math.tan((Math.PI * f1) / fs);
  const vh = 10 ** (db / 20), vb = vh ** 0.4996667741545416;
  const a01 = 1 + k1 / q1 + k1 * k1;
  const shelf = {
    b0: (vh + (vb * k1) / q1 + k1 * k1) / a01,
    b1: (2 * (k1 * k1 - vh)) / a01,
    b2: (vh - (vb * k1) / q1 + k1 * k1) / a01,
    a1: (2 * (k1 * k1 - 1)) / a01,
    a2: (1 - k1 / q1 + k1 * k1) / a01,
  };
  // Stage 2: RLB high-pass (~38.1 Hz)
  const f2 = 38.13547087602444, q2 = 0.5003270373238773;
  const k2 = Math.tan((Math.PI * f2) / fs);
  const a02 = 1 + k2 / q2 + k2 * k2;
  const hp = {
    b0: 1 / a02,
    b1: -2 / a02,
    b2: 1 / a02,
    a1: (2 * (k2 * k2 - 1)) / a02,
    a2: (1 - k2 / q2 + k2 * k2) / a02,
  };
  return [shelf, hp];
}

function applyBiquad(src, c) {
  const out = new Float32Array(src.length);
  const { b0, b1, b2, a1, a2 } = c;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < src.length; i++) {
    const x0 = src[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1; x1 = x0;
    y2 = y1; y1 = y0;
  }
  return out;
}

/** Measure ITU-R BS.1770-4 integrated LUFS over 400 ms blocks (75% overlap) with -70 LUFS absolute and -10 LU relative gating. */
function measureLufs(channels, sampleRate) {
  const n = channels[0]?.length ?? 0;
  if (!n) return null;
  const [shelf, hp] = kWeightCoeffs(sampleRate);
  const filt = channels.map((ch) => applyBiquad(applyBiquad(ch, shelf), hp));
  // Channel weights: 1.0 for L/R/C, 1.41 for surround (ch >= 4), skip LFE (ch 3 in 5.1)
  const weights = channels.map((_, idx) => (channels.length >= 6 && idx === 3 ? 0 : idx >= 4 ? 1.41 : 1.0));

  const blockLen = Math.max(1, Math.round(sampleRate * 0.4));
  const hop = Math.max(1, Math.round(sampleRate * 0.1));
  const blocks = [];

  if (n < blockLen) {
    // Short SFX clip (< 400 ms): measure integrated K-weighted energy directly
    let power = 0;
    for (let c = 0; c < filt.length; c++) {
      if (!weights[c]) continue;
      let sum = 0;
      const arr = filt[c];
      for (let i = 0; i < n; i++) sum += arr[i] * arr[i];
      power += weights[c] * (sum / n);
    }
    const lufs = power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity;
    return lufs > -70 ? lufs : null;
  }

  for (let start = 0; start + blockLen <= n; start += hop) {
    let power = 0;
    for (let c = 0; c < filt.length; c++) {
      if (!weights[c]) continue;
      let sum = 0;
      const arr = filt[c];
      for (let i = start; i < start + blockLen; i++) sum += arr[i] * arr[i];
      power += weights[c] * (sum / blockLen);
    }
    const lufs = power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity;
    if (lufs > -70) blocks.push({ power, lufs });
  }
  if (!blocks.length) return null;

  const absMeanPower = blocks.reduce((s, b) => s + b.power, 0) / blocks.length;
  const relGate = -0.691 + 10 * Math.log10(absMeanPower) - 10;
  const kept = blocks.filter((b) => b.lufs > relGate);
  const finalList = kept.length ? kept : blocks;
  const finalPower = finalList.reduce((s, b) => s + b.power, 0) / finalList.length;
  return finalPower > 0 ? -0.691 + 10 * Math.log10(finalPower) : null;
}

// Precomputed 12-tap Hann-windowed sinc kernels for 4x ITU-style true-peak oversampling (phases 0.25, 0.5, 0.75)
const SINC_TAPS = 12;
const SINC_HALF = SINC_TAPS / 2;
const SINC_KERNELS = [0.25, 0.5, 0.75].map((phase) => {
  const k = new Float64Array(SINC_TAPS);
  let sum = 0;
  for (let m = 0; m < SINC_TAPS; m++) {
    const x = m - (SINC_HALF - 1) - phase;
    const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    // Raised-cosine Hann window across the 12-tap span
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * (m + 0.5)) / SINC_TAPS));
    k[m] = sinc * w;
    sum += k[m];
  }
  for (let m = 0; m < SINC_TAPS; m++) k[m] /= sum;
  return k;
});

/** Measure 4x windowed-sinc oversampled true peak independently of any threshold setting, and count full-scale samples. */
function measurePeak(channels, sampleRate) {
  let maxAmp = 0, maxIdx = 0, clipped = 0;
  for (const ch of channels) {
    const n = ch.length;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(ch[i]);
      if (a >= 0.9999) clipped++;
      if (a > maxAmp) { maxAmp = a; maxIdx = i; }
      // Oversample near any sample within 45% of the running peak (threshold-independent, skips silence/quiet regions)
      if (a > 1e-4 && a >= maxAmp * 0.45 && i >= SINC_HALF - 1 && i + SINC_HALF < n) {
        const base = i - (SINC_HALF - 1);
        for (let p = 0; p < 3; p++) {
          const ker = SINC_KERNELS[p];
          let acc = 0;
          for (let m = 0; m < SINC_TAPS; m++) acc += ch[base + m] * ker[m];
          const v = Math.abs(acc);
          if (v > maxAmp) { maxAmp = v; maxIdx = i; }
        }
      }
    }
  }
  const peakDb = maxAmp > 0 ? 20 * Math.log10(maxAmp) : -Infinity;
  return { maxAmp, peakDb, atSec: maxIdx / sampleRate, clipped };
}

/** Detect flat-top clipped bursts pinned at channel maximum, requiring a sharp knee and same-sign ramp (so 20 Hz bass and square waves pass cleanly). */
function measureClipping(channels, sampleRate, minRun = 3) {
  let runs = 0, longest = 0, firstIdx = -1, peakLevel = 0, maxAny = 0;
  for (const ch of channels) {
    const n = ch.length;
    let chMax = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(ch[i]);
      if (a > chMax) chMax = a;
    }
    if (chMax > maxAny) maxAny = chMax;
    if (chMax < 1e-3) continue;
    // Flat-top tolerance scales with chMax (capped at ~1.15 LSB of 16-bit PCM) so quiet smooth crests don't look flat
    const eps = Math.min(3.5e-5, Math.max(1e-6, chMax * 2e-4));
    let cur = 0, curSign = 0, runStart = 0, maxInsideStep = 0;
    const commit = (runEnd) => {
      if (cur >= minRun) {
        const prev = runStart > 0 ? ch[runStart - 1] : null;
        const next = runEnd + 1 < n ? ch[runEnd + 1] : null;
        const prev2 = runStart > 1 ? ch[runStart - 2] : null;
        const next2 = runEnd + 2 < n ? ch[runEnd + 2] : null;
        const entryStep = prev !== null ? Math.abs(ch[runStart] - prev) : 0;
        const exitStep = next !== null ? Math.abs(next - ch[runEnd]) : 0;
        // Measure knee sharpness relative to steps inside the flat run (+6 LSB floor):
        // catches short clipped crests (e.g. 50 Hz at 0.95) while keeping quantized smooth sines clean up to 100+ Hz.
        // For very long flat plateaus (>= 32 samples at 48 kHz, ~0.67 ms), require a >= 2 LSB drop over 2 samples
        // on the same-sign side: catches 20 Hz clipped at 0.97 while keeping quiet 20 Hz sines (amp 0.005, 1 LSB drop) and square waves clean.
        const kneeThr = 8 * maxInsideStep + 6 / 32768;
        const longRun = Math.max(32, Math.round(sampleRate * 0.00067));
        const drop2Thr = 1.5 / 32768;
        const leftSame = prev !== null && curSign * prev >= 0.5 * chMax;
        const rightSame = next !== null && curSign * next >= 0.5 * chMax;
        const leftKnee = leftSame && entryStep > kneeThr;
        const rightKnee = rightSame && exitStep > kneeThr;
        const leftLong = leftSame && prev2 !== null && curSign * prev2 >= 0.5 * chMax && Math.abs(ch[runStart] - prev2) > drop2Thr;
        const rightLong = rightSame && next2 !== null && curSign * next2 >= 0.5 * chMax && Math.abs(ch[runEnd] - next2) > drop2Thr;
        if (leftKnee || rightKnee || (cur >= longRun && (leftLong || rightLong))) {
          runs++;
          if (cur > longest) longest = cur;
          if (firstIdx < 0 || runStart < firstIdx) { firstIdx = runStart; peakLevel = chMax; }
        }
      }
      cur = 0;
      maxInsideStep = 0;
    };
    for (let i = 0; i < n; i++) {
      const v = ch[i], a = Math.abs(v), sgn = v >= 0 ? 1 : -1;
      const atMax = Math.abs(a - chMax) <= eps;
      const stepIn = cur === 0 ? 0 : Math.abs(v - ch[i - 1]);
      const flat = cur === 0 || (sgn === curSign && stepIn <= eps);
      if (atMax && flat) {
        if (cur === 0) { runStart = i; curSign = sgn; maxInsideStep = 0; }
        else if (stepIn > maxInsideStep) maxInsideStep = stepIn;
        cur++;
      } else {
        commit(i - 1);
        if (atMax) { runStart = i; curSign = sgn; cur = 1; maxInsideStep = 0; }
      }
    }
    commit(n - 1);
  }
  const levelDb = peakLevel > 0 ? 20 * Math.log10(peakLevel) : -Infinity;
  return { runs, longest, atSec: firstIdx >= 0 ? firstIdx / sampleRate : 0, levelDb, peakLevel, tooQuiet: maxAny < 1e-3 };
}

/** Measure loop-seam discontinuity excess relative to edge RMS (catches quiet -35 LUFS bad loops while ignoring periodic high-frequency waves). */
function measureLoopSeam(channels) {
  let worst = 0;
  for (const ch of channels) {
    const n = ch.length;
    if (n < 8) continue;
    const edgeSpan = Math.min(64, Math.floor(n / 2) - 2);
    let localCurv = 0;
    for (let i = 1; i <= edgeSpan; i++) {
      const cStart = Math.abs(ch[i + 1] - 2 * ch[i] + ch[i - 1]);
      const j = n - 1 - i;
      const cEnd = Math.abs(ch[j + 1] - 2 * ch[j] + ch[j - 1]);
      if (cStart > localCurv) localCurv = cStart;
      if (cEnd > localCurv) localCurv = cEnd;
    }
    const rmsSpan = Math.min(2048, Math.floor(n / 4));
    let sumSq = 0;
    for (let i = 0; i < rmsSpan; i++) {
      sumSq += ch[i] * ch[i] + ch[n - 1 - i] * ch[n - 1 - i];
    }
    const edgeRms = Math.sqrt(sumSq / (rmsSpan * 2));
    const seamFwd = Math.abs(ch[0] - (2 * ch[n - 1] - ch[n - 2]));
    const seamBwd = Math.abs(ch[n - 1] - (2 * ch[0] - ch[1]));
    const seamCurv = Math.max(seamFwd, seamBwd);
    const excess = Math.max(0, seamCurv - localCurv * 1.25);
    const rel = edgeRms > 1e-4 ? excess / edgeRms : excess;
    if (rel > worst) worst = rel;
  }
  return worst;
}

/** Measure leading and trailing dead silence in milliseconds below floorDb (10 ms RMS windows). */
function measureEdgeSilence(channels, sampleRate, floorDb) {
  const n = channels[0]?.length ?? 0;
  if (!n) return { leadMs: 0, trailMs: 0, allSilent: true, totalMs: 0 };
  const thr = 10 ** (floorDb / 20);
  const win = Math.max(1, Math.round(sampleRate * 0.01));
  const numWins = Math.max(1, Math.ceil(n / win));

  const winActive = (wi) => {
    const s = wi * win, e = Math.min(n, s + win), len = e - s;
    for (const ch of channels) {
      let sum = 0;
      for (let i = s; i < e; i++) sum += ch[i] * ch[i];
      if (Math.sqrt(sum / len) > thr) return true;
    }
    return false;
  };

  let firstActive = -1, lastActive = -1;
  for (let i = 0; i < numWins; i++) {
    if (winActive(i)) { firstActive = i; break; }
  }
  const totalMs = (n / sampleRate) * 1000;
  if (firstActive < 0) return { leadMs: totalMs, trailMs: totalMs, allSilent: true, totalMs };

  for (let i = numWins - 1; i >= firstActive; i--) {
    if (winActive(i)) { lastActive = i; break; }
  }
  const leadMs = (firstActive * win / sampleRate) * 1000;
  const trailStart = Math.min(n, (lastActive + 1) * win);
  const trailMs = ((n - trailStart) / sampleRate) * 1000;
  return { leadMs, trailMs, allSilent: false, totalMs };
}

/** Render clean dark-studio waveform visual proof with silence zones and peak/clipping highlight. */
function makeWaveformSheet(channels, sampleRate, stats, header, ru) {
  const cw = 960, ch = 280, pad = 16, headH = 40, plotH = 190;
  const plotX = pad, plotY = headH + 10, plotW = cw - pad * 2;
  const out = new OffscreenCanvas(cw, ch);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#11161f";
  ctx.fillRect(0, 0, cw, ch);

  ctx.fillStyle = "#e8eef7";
  ctx.font = "600 14px sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(header, pad, headH / 2);

  // Plot background & center axis
  ctx.fillStyle = "#19202d";
  ctx.fillRect(plotX, plotY, plotW, plotH);
  const midY = plotY + plotH / 2;
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.beginPath();
  ctx.moveTo(plotX, midY);
  ctx.lineTo(plotX + plotW, midY);
  ctx.stroke();

  const n = channels[0].length, dur = n / sampleRate;

  // Shade leading / trailing silence if flagged
  if (stats.trim) {
    ctx.fillStyle = "rgba(245, 166, 35, 0.22)";
    if (stats.trim.allSilent) {
      ctx.fillRect(plotX, plotY, plotW, plotH);
    } else {
      if (stats.trim.leadFlag && dur > 0) {
        const wLead = Math.min(plotW, ((stats.trim.leadMs / 1000) / dur) * plotW);
        ctx.fillRect(plotX, plotY, wLead, plotH);
      }
      if (stats.trim.trailFlag && dur > 0) {
        const wTrail = Math.min(plotW, ((stats.trim.trailMs / 1000) / dur) * plotW);
        ctx.fillRect(plotX + plotW - wTrail, plotY, wTrail, plotH);
      }
    }
  }

  // Min/max envelope per pixel column (highlight both >=0.99 full-scale peaks and normalized flat-top clipping ceiling)
  const clipCeil = stats.clip?.runs > 0 && stats.clip.peakLevel > 0 ? stats.clip.peakLevel - 1e-4 : 0.99;
  const step = Math.max(1, Math.floor(n / plotW));
  for (let x = 0; x < plotW; x++) {
    const s = Math.floor((x / plotW) * n), e = Math.min(n, s + step);
    let lo = 0, hi = 0;
    for (const c of channels) {
      for (let i = s; i < e; i++) {
        const v = c[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    const hot = Math.max(Math.abs(lo), Math.abs(hi)) >= Math.min(0.99, clipCeil);
    ctx.fillStyle = hot ? "#ff4646" : "#4ea8ff";
    const yTop = midY - Math.min(1, hi) * (plotH * 0.46);
    const yBot = midY - Math.max(-1, lo) * (plotH * 0.46);
    ctx.fillRect(plotX + x, yTop, 1, Math.max(1, yBot - yTop));
  }

  // Mark peak or flat-top clipping position when flagged
  const drawMarker = (atSec, lbl, color, yOff) => {
    const px = plotX + Math.min(plotW - 1, Math.max(0, (atSec / dur) * plotW));
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, plotY);
    ctx.lineTo(px, plotY + plotH);
    ctx.stroke();
    ctx.font = "700 11px sans-serif";
    const bw = ctx.measureText(lbl).width + 12;
    const bx = Math.min(px + 6, plotX + plotW - bw - 4), by = plotY + yOff;
    ctx.fillStyle = "rgba(17, 22, 31, 0.92)";
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 20, 4);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(lbl, bx + 6, by + 10);
  };
  if (stats.peakFlag && dur > 0) {
    drawMarker(stats.peak.atSec, `${ru ? "ПИК" : "PEAK"} ${stats.peak.peakDb.toFixed(1)} dBFS`, "#ffd644", 6);
  }
  if (stats.clip?.runs > 0 && dur > 0) {
    drawMarker(stats.clip.atSec, `${ru ? "СРЕЗАНО" : "CLIPPING"} ${stats.clip.levelDb.toFixed(1)} dBFS`, "#ff5b5b", stats.peakFlag ? 30 : 6);
  }

  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 1;
  ctx.strokeRect(plotX + 0.5, plotY + 0.5, plotW - 1, plotH - 1);

  // Time footer
  ctx.fillStyle = "#9aa8be";
  ctx.font = "500 12px sans-serif";
  ctx.fillText("0.0 s", plotX, plotY + plotH + 18);
  const endTxt = `${dur.toFixed(2)} s`;
  ctx.fillText(endTxt, plotX + plotW - ctx.measureText(endTxt).width, plotY + plotH + 18);
  return out;
}

// ---------- Container track-duration parsers (WebM/MKV EBML & MP4/MOV ISO BMFF) ----------

function readVint(bytes, pos, maskFirst = true) {
  if (pos >= bytes.length) return null;
  const b0 = bytes[pos];
  if (b0 === 0) return null;
  let width = 1, mask = 0x80;
  while (width <= 8 && !(b0 & mask)) { width++; mask >>= 1; }
  if (width > 8 || pos + width > bytes.length) return null;
  let val = maskFirst ? (b0 & (mask - 1)) : b0;
  for (let i = 1; i < width; i++) val = val * 256 + bytes[pos + i];
  return { val, width, unknown: maskFirst && val === (2 ** (7 * width) - 1) };
}

function readUintBE(bytes, pos, len) {
  let v = 0;
  for (let i = 0; i < len && pos + i < bytes.length; i++) v = v * 256 + bytes[pos + i];
  return v;
}

function readFloatBE(bytes, pos, len) {
  if (pos + len > bytes.length) return 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset + pos, len);
  if (len === 4) return view.getFloat32(0, false);
  if (len === 8) return view.getFloat64(0, false);
  return 0;
}

/** Extract independent video track duration per video track from WebM/MKV clusters, BlockDuration (0x9B), and segment Duration (0x4489). */
function probeEbmlVideoDuration(bytes) {
  let timecodeScale = 1000000; // default 1 ms
  let infoDuration = 0;
  const videoTracks = new Set();
  const trackEvents = new Map(); // trackNum -> [{ t, dur }]

  const walk = (start, end, depth, ctx) => {
    let pos = start;
    while (pos < end) {
      const id = readVint(bytes, pos, false);
      if (!id) break;
      const sz = readVint(bytes, pos + id.width, true);
      if (!sz) break;
      const dataStart = pos + id.width + sz.width;
      const dataEnd = sz.unknown ? end : Math.min(end, dataStart + sz.val);

      if (id.val === 0x18538067 || id.val === 0x1549a966 || id.val === 0x1654ae6b) {
        walk(dataStart, dataEnd, depth + 1, ctx);
      } else if (id.val === 0x2ad7b1) {
        timecodeScale = readUintBE(bytes, dataStart, dataEnd - dataStart) || 1000000;
      } else if (id.val === 0x4489) {
        infoDuration = readFloatBE(bytes, dataStart, dataEnd - dataStart);
      } else if (id.val === 0xae) {
        const te = { num: 0, type: 0 };
        walk(dataStart, dataEnd, depth + 1, te);
        if (te.type === 1 && te.num > 0) videoTracks.add(te.num);
      } else if (id.val === 0xd7 && ctx) {
        ctx.num = readUintBE(bytes, dataStart, dataEnd - dataStart);
      } else if (id.val === 0x83 && ctx) {
        ctx.type = readUintBE(bytes, dataStart, dataEnd - dataStart);
      } else if (id.val === 0x1f43b675) {
        const cl = { tc: 0 };
        walk(dataStart, dataEnd, depth + 1, cl);
      } else if (id.val === 0xe7 && ctx) {
        ctx.tc = readUintBE(bytes, dataStart, dataEnd - dataStart);
      } else if (id.val === 0xa3 && ctx) {
        const tr = readVint(bytes, dataStart, true);
        if (tr && videoTracks.has(tr.val) && dataStart + tr.width + 2 <= dataEnd) {
          let rel = (bytes[dataStart + tr.width] << 8) | bytes[dataStart + tr.width + 1];
          if (rel & 0x8000) rel -= 0x10000;
          if (!trackEvents.has(tr.val)) trackEvents.set(tr.val, []);
          trackEvents.get(tr.val).push({ t: ctx.tc + rel, dur: 0 });
        }
      } else if (id.val === 0xa0 && ctx) {
        const bg = { tc: ctx.tc, track: 0, t: null, dur: 0 };
        walk(dataStart, dataEnd, depth + 1, bg);
        if (bg.track && bg.t !== null) {
          if (!trackEvents.has(bg.track)) trackEvents.set(bg.track, []);
          trackEvents.get(bg.track).push({ t: bg.t, dur: bg.dur });
        }
      } else if (id.val === 0xa1 && ctx) {
        const tr = readVint(bytes, dataStart, true);
        if (tr && videoTracks.has(tr.val) && dataStart + tr.width + 2 <= dataEnd) {
          let rel = (bytes[dataStart + tr.width] << 8) | bytes[dataStart + tr.width + 1];
          if (rel & 0x8000) rel -= 0x10000;
          ctx.track = tr.val;
          ctx.t = ctx.tc + rel;
        }
      } else if (id.val === 0x9b && ctx) {
        ctx.dur = readUintBE(bytes, dataStart, dataEnd - dataStart);
      }
      if (dataEnd <= pos) break;
      pos = dataEnd;
    }
  };

  try { walk(0, bytes.length, 0, null); } catch { return null; }
  if (!trackEvents.size) return null;

  let bestExactDur = 0, bestExactFrameSec = null, bestDisplayDur = 0;
  for (const evs of trackEvents.values()) {
    evs.sort((a, b) => a.t - b.t);
    const deltas = [];
    for (let i = 1; i < evs.length; i++) {
      const d = evs[i].t - evs[i - 1].t;
      if (d > 0) deltas.push(d);
    }
    deltas.sort((a, b) => a - b);
    const last = evs[evs.length - 1];
    let endUnits = 0, frameUnits = null, exact = false;
    if (evs.length === 1) {
      // Single-frame video: only BlockDuration gives true video track length (never inflate sync tolerance by 1.5x still duration)
      if (last.dur > 0) { endUnits = last.t + last.dur; exact = true; }
      else if (infoDuration > 0) { endUnits = infoDuration; exact = false; }
    } else if (last.dur > 0) {
      endUnits = last.t + last.dur;
      frameUnits = deltas.length ? deltas[Math.floor(deltas.length / 2)] : null;
      exact = true;
    } else if (deltas.length) {
      frameUnits = deltas[Math.floor(deltas.length / 2)];
      endUnits = last.t + frameUnits;
      exact = true;
    }
    const dur = (endUnits * timecodeScale) / 1e9;
    const frameSec = frameUnits ? (frameUnits * timecodeScale) / 1e9 : null;
    if (dur > bestDisplayDur) bestDisplayDur = dur;
    if (exact && dur > bestExactDur) { bestExactDur = dur; bestExactFrameSec = frameSec; }
  }
  if (!Number.isFinite(bestDisplayDur) || bestDisplayDur <= 0) return null;
  return {
    videoDur: bestExactDur > 0 ? bestExactDur : null,
    displayDur: bestExactDur > 0 ? bestExactDur : bestDisplayDur,
    frameSec: bestExactDur > 0 ? bestExactFrameSec : null,
  };
}

/** Extract independent video track duration and frame period (stts) from MP4/MOV respecting tkhd enabled flag and edts/elst edit lists. */
function probeIsoBmffVideoDuration(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const str4 = (off) => String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
  let mvhdTimescale = 0;
  const videTracks = [];

  const walk = (start, end, trk) => {
    let pos = start;
    while (pos + 8 <= end) {
      let size = view.getUint32(pos, false);
      const type = str4(pos + 4);
      let head = 8;
      if (size === 1 && pos + 16 <= end) {
        size = Number(view.getBigUint64(pos + 8, false));
        head = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < head || pos + size > end) break;
      const body = pos + head, boxEnd = pos + size;
      if (type === "moov" || type === "mdia" || type === "edts" || type === "minf" || type === "stbl") {
        walk(body, boxEnd, trk);
      } else if (type === "mvhd" && body + 20 <= boxEnd) {
        const ver = bytes[body];
        if (ver === 0 && body + 16 <= boxEnd) mvhdTimescale = view.getUint32(body + 12, false);
        else if (ver === 1 && body + 24 <= boxEnd) mvhdTimescale = view.getUint32(body + 20, false);
      } else if (type === "trak") {
        const cur = { isVideo: false, enabled: true, mdhdTs: 0, mdhdDur: 0, elstUnits: 0, hasElst: false, sttsEntries: [] };
        walk(body, boxEnd, cur);
        if (cur.isVideo) videTracks.push(cur);
      } else if (type === "tkhd" && trk && body + 4 <= boxEnd) {
        const flags = (bytes[body + 1] << 16) | (bytes[body + 2] << 8) | bytes[body + 3];
        trk.enabled = (flags & 1) !== 0;
      } else if (type === "hdlr" && trk && body + 12 <= boxEnd) {
        if (str4(body + 8) === "vide") trk.isVideo = true;
      } else if (type === "mdhd" && trk && body + 20 <= boxEnd) {
        const ver = bytes[body];
        if (ver === 0 && body + 20 <= boxEnd) {
          const ts = view.getUint32(body + 12, false), dur = view.getUint32(body + 16, false);
          if (ts > 0) trk.mdhdTs = ts;
          if (ts > 0 && dur > 0) trk.mdhdDur = dur / ts;
        } else if (ver === 1 && body + 32 <= boxEnd) {
          const ts = view.getUint32(body + 20, false), dur = Number(view.getBigUint64(body + 24, false));
          if (ts > 0) trk.mdhdTs = ts;
          if (ts > 0 && dur > 0) trk.mdhdDur = dur / ts;
        }
      } else if (type === "elst" && trk && body + 8 <= boxEnd) {
        const ver = bytes[body], count = view.getUint32(body + 4, false);
        let p = body + 8, sumUnits = 0;
        for (let i = 0; i < count; i++) {
          if (ver === 0 && p + 12 <= boxEnd) { sumUnits += view.getUint32(p, false); p += 12; }
          else if (ver === 1 && p + 20 <= boxEnd) { sumUnits += Number(view.getBigUint64(p, false)); p += 20; }
          else break;
        }
        if (sumUnits > 0) { trk.elstUnits = sumUnits; trk.hasElst = true; }
      } else if (type === "stts" && trk && body + 8 <= boxEnd) {
        const count = view.getUint32(body + 4, false);
        let p = body + 8;
        for (let i = 0; i < count && p + 8 <= boxEnd; i++, p += 8) {
          const sc = view.getUint32(p, false), sd = view.getUint32(p + 4, false);
          if (sc > 0 && sd > 0) trk.sttsEntries.push({ count: sc, delta: sd });
        }
      }
      pos = boxEnd;
    }
  };

  const weightedMedianDelta = (entries) => {
    const total = entries.reduce((s, e) => s + e.count, 0);
    if (total < 2) return null;
    const sorted = [...entries].sort((a, b) => a.delta - b.delta);
    let acc = 0, half = total / 2;
    for (const e of sorted) { acc += e.count; if (acc >= half) return e.delta; }
    return sorted[sorted.length - 1].delta;
  };

  try { walk(0, bytes.length, null); } catch { return null; }
  if (!videTracks.length) return null;
  const active = videTracks.filter((t) => t.enabled);
  const pool = active.length ? active : videTracks;
  let best = 0, bestFrameSec = null;
  for (const t of pool) {
    const d = (t.hasElst && mvhdTimescale > 0) ? (t.elstUnits / mvhdTimescale) : t.mdhdDur;
    if (d > best) {
      best = d;
      const medDelta = weightedMedianDelta(t.sttsEntries);
      bestFrameSec = medDelta && t.mdhdTs > 0 ? medDelta / t.mdhdTs : null;
    }
  }
  return Number.isFinite(best) && best > 0 ? { videoDur: best, displayDur: best, frameSec: bestFrameSec } : null;
}

export function probeContainerVideo(bytes, ext) {
  if (!bytes || !bytes.length) return null;
  if (ext === ".webm" || ext === ".mkv") return probeEbmlVideoDuration(bytes);
  if (ext === ".mp4" || ext === ".mov") return probeIsoBmffVideoDuration(bytes);
  return null;
}

/** Seek a <video> element reliably to time t (seconds) with distinct SEEK_TIMEOUT error code. */
function seekVideo(video, t) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      const err = new Error("video seek timeout");
      err.code = "SEEK_TIMEOUT";
      reject(err);
    }, 4000);
    const onSeeked = () => { cleanup(); resolve(); };
    const onErr = () => { cleanup(); reject(new Error("video seek error")); };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onErr);
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onErr, { once: true });
    video.currentTime = Math.max(0, t);
  });
}

/** Inspect a video file by stepping through frames on a hidden <video> element (8x8 block motion, O(1) frame memory, black!=frozen, step reporting). */
const VIDEO_SECONDS = 80;
async function inspectVideo(url, sampleStep, numThumbs, blackOpts, frozenOpts, trueVideoDur = null, displayDur = null) {
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  video.playsInline = true;
  video.src = url;

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      const err = new Error("video metadata timeout");
      err.code = "SEEK_TIMEOUT";
      reject(err);
    }, 8000);
    const onMeta = () => { cleanup(); resolve(); };
    const onErr = () => { cleanup(); reject(new Error("video decode error")); };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener("loadeddata", onMeta);
      video.removeEventListener("error", onErr);
    };
    video.addEventListener("loadeddata", onMeta, { once: true });
    video.addEventListener("error", onErr, { once: true });
    video.load();
  });

  const vw = video.videoWidth, vh = video.videoHeight, containerDur = video.duration;
  const finiteContainer = Number.isFinite(containerDur) && containerDur > 0;
  // Support MediaRecorder WebM files where <video>.duration is Infinity by using container duration
  const hasTrueVideoDur = Boolean(trueVideoDur && trueVideoDur > 0 && (!finiteContainer || trueVideoDur <= containerDur + 0.2));
  const dur = hasTrueVideoDur ? trueVideoDur : (finiteContainer ? containerDur : (displayDur > 0 ? displayDur : null));
  if (!vw || !vh || !dur) {
    video.src = "";
    throw new Error("video has no readable dimensions or duration");
  }

  // Cap total frame samples to 600 (covers up to 2.5 min at default 0.25s step without coarsening)
  const step = Math.max(sampleStep, dur / 600);
  const times = [];
  for (let t = 0; t < dur - 0.01; t += step) times.push(Number(t.toFixed(3)));
  if (!times.length || dur - times[times.length - 1] > step * 0.4) times.push(Math.max(0, Number((dur - 0.02).toFixed(3))));

  const thumbCount = Math.min(numThumbs, Math.max(4, times.length));
  const thumbIndices = new Set();
  for (let k = 0; k < thumbCount; k++) {
    const idx = thumbCount === 1 ? 0 : Math.round((k / (thumbCount - 1)) * (times.length - 1));
    thumbIndices.add(idx);
  }

  // Bound the longest probe side to 320px (multiple of 8) so 9:16 portrait videos stay lightweight while preserving localized cursor motion
  const scale = Math.min(1, 320 / Math.max(vw, vh));
  const probeW = Math.max(16, Math.round((vw * scale) / 8) * 8);
  const probeH = Math.max(16, Math.round((vh * scale) / 8) * 8);
  const probeCanvas = new OffscreenCanvas(probeW, probeH);
  const probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true });
  const thumbW = 240, thumbH = Math.max(60, Math.round((vh / vw) * 240));
  const blackLuma = blackOpts ? blackOpts.luma : 10;

  let prevData = null, prevIsBlack = false;
  const from = performance.now();
  const frames = [];
  const thumbs = [];

  const probeFrame = async (t) => {
    await seekVideo(video, t);
    probeCtx.drawImage(video, 0, 0, probeW, probeH);
    const data = probeCtx.getImageData(0, 0, probeW, probeH).data;
    let sumLuma = 0, maxLuma = 0;
    for (let p = 0; p < data.length; p += 4) {
      const y = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      sumLuma += y;
      if (y > maxLuma) maxLuma = y;
    }
    const meanLuma = sumLuma / (probeW * probeH);
    const isBlack = meanLuma <= blackLuma && maxLuma <= Math.max(blackLuma * 2.5, 24);
    return { data: new Uint8ClampedArray(data), meanLuma, maxLuma, isBlack };
  };

  /** Compare two frames on an 8x8 block grid so talking heads or moving cursors are never misclassified as frozen. */
  const compareBlocks = (curr, prev, diffLimit) => {
    const bxCount = probeW / 8, byCount = probeH / 8;
    const totalBlocks = bxCount * byCount;
    let activeBlocks = 0, maxBlockMad = 0;
    for (let by = 0; by < byCount; by++) {
      for (let bx = 0; bx < bxCount; bx++) {
        let bDiff = 0;
        for (let dy = 0; dy < 8; dy++) {
          const rowOff = ((by * 8 + dy) * probeW + bx * 8) * 4;
          for (let dx = 0; dx < 8; dx++) {
            const p = rowOff + dx * 4;
            bDiff += (Math.abs(curr[p] - prev[p]) + Math.abs(curr[p + 1] - prev[p + 1]) + Math.abs(curr[p + 2] - prev[p + 2])) / 3;
          }
        }
        const bMad = bDiff / 64;
        if (bMad > maxBlockMad) maxBlockMad = bMad;
        if (bMad >= diffLimit) activeBlocks++;
      }
    }
    const activeFrac = activeBlocks / totalBlocks;
    // Frozen only if < 2.5% of 8x8 blocks moved by diffLimit AND no localized block jumped noticeably
    return activeFrac < 0.025 && maxBlockMad < Math.max(diffLimit * 2.5, 4.0);
  };

  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (performance.now() - from > VIDEO_SECONDS * 1000) throw Object.assign(new Error("the clip is too long"), { code: "SEEK_TIMEOUT" });
    if (i > 0 || Math.abs(video.currentTime - t) > 0.01) {
      await seekVideo(video, t);
    }
    probeCtx.drawImage(video, 0, 0, probeW, probeH);
    const data = probeCtx.getImageData(0, 0, probeW, probeH).data;
    const pxCount = probeW * probeH;

    let sumLuma = 0, maxLuma = 0;
    for (let p = 0; p < data.length; p += 4) {
      const y = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      sumLuma += y;
      if (y > maxLuma) maxLuma = y;
    }
    const meanLuma = sumLuma / pxCount;
    const isBlack = meanLuma <= blackLuma && maxLuma <= Math.max(blackLuma * 2.5, 24);

    // Black frames never count as frozen (blackouts are reported by black, not double-reported by frozen)
    const isFrozen = frozenOpts && i > 0 && prevData && !isBlack && !prevIsBlack
      ? compareBlocks(data, prevData, frozenOpts.diff)
      : false;

    // O(1) memory: keep only prevData (never store RGBA arrays for every frame across the video)
    prevData = new Uint8ClampedArray(data);
    prevIsBlack = isBlack;
    frames.push({ t, meanLuma, maxLuma, isBlack, isFrozen });

    if (thumbIndices.has(i)) {
      try {
        const tc = new OffscreenCanvas(thumbW, thumbH);
        tc.getContext("2d").drawImage(video, 0, 0, thumbW, thumbH);
        thumbs.push({ idx: i, t, canvas: tc, tags: [] });
      } catch {}
    }
  }

  // Group continuous black runs and refine both transition brackets cleanly (midpoint unbiased, straddling threshold -> unchecked)
  const blackRuns = [];
  let blackBoundaryAmbiguous = false;
  if (blackOpts) {
    const refineBracket = async (goodT, badT) => {
      let lo = goodT, hi = badT;
      for (let k = 0; k < 6; k++) {
        const mid = (lo + hi) / 2;
        if (Math.abs(hi - lo) < 0.008) break;
        const p = await probeFrame(mid);
        if (p.isBlack) hi = mid; else lo = mid;
      }
      return { outer: lo, inner: hi, mid: (lo + hi) / 2 };
    };
    let startIdx = -1;
    for (let i = 0; i <= frames.length; i++) {
      const hit = i < frames.length && frames[i].isBlack;
      if (hit) {
        if (startIdx < 0) startIdx = i;
      } else if (startIdx >= 0) {
        const bStart = startIdx > 0
          ? await refineBracket(frames[startIdx - 1].t, frames[startIdx].t)
          : { outer: 0, inner: frames[startIdx].t, mid: frames[startIdx].t };
        const bEnd = i < frames.length
          ? await refineBracket(frames[i].t, frames[i - 1].t)
          : { outer: dur, inner: dur, mid: dur };
        const durMin = Math.max(0, bEnd.inner - bStart.inner);
        const durMax = Math.max(0, bEnd.outer - bStart.outer);
        const durMid = Math.max(0, bEnd.mid - bStart.mid);
        // Check uncertainty bracket before deciding: definite >= min -> fault, definite < min -> clean, straddling min -> unchecked
        if (durMin >= blackOpts.min) {
          blackRuns.push({ start: bStart.mid, end: bEnd.mid, dur: durMid });
        } else if (durMax >= blackOpts.min) {
          blackBoundaryAmbiguous = true;
        }
        startIdx = -1;
      }
    }
  }

  // For frozen, skip runs whose outer upper bound is already < min (zero wasted seeks on 2 fps video); refine only plausible runs via single reference probe
  const frozenRuns = [];
  if (frozenOpts) {
    const refineFrozenEdge = async (outsideT, insideT, refData) => {
      let lo = outsideT, hi = insideT;
      for (let k = 0; k < 5; k++) {
        const mid = (lo + hi) / 2;
        if (Math.abs(hi - lo) < 0.015) break;
        const p = await probeFrame(mid);
        if (!p.isBlack && compareBlocks(p.data, refData, frozenOpts.diff)) hi = mid; else lo = mid;
      }
      return (lo + hi) / 2;
    };
    const commitFrozen = async (startIdx, endIdx) => {
      const outerStart = startIdx > 0 ? frames[startIdx - 1].t : 0;
      const outerEnd = endIdx + 1 < frames.length ? frames[endIdx + 1].t : dur;
      if (outerEnd - outerStart < frozenOpts.min) return;
      let t0 = frames[startIdx].t, t1 = endIdx < frames.length ? frames[endIdx].t : dur;
      const refProbe = await probeFrame(t0);
      if (startIdx > 0) t0 = await refineFrozenEdge(outerStart, t0, refProbe.data);
      if (endIdx + 1 < frames.length) t1 = await refineFrozenEdge(outerEnd, t1, refProbe.data);
      else t1 = dur;
      if (t1 - t0 >= frozenOpts.min) frozenRuns.push({ start: t0, end: t1, dur: t1 - t0 });
    };
    let runStart = -1;
    for (let i = 1; i < frames.length; i++) {
      if (frames[i].isFrozen) {
        if (runStart < 0) runStart = i - 1;
      } else if (runStart >= 0) {
        await commitFrozen(runStart, i - 1);
        runStart = -1;
      }
    }
    if (runStart >= 0) await commitFrozen(runStart, frames.length - 1);
  }

  // Ensure every flagged black or frozen run has at least one thumbnail visible on strip.png (isolated from core checks)
  const ensureThumb = async (run, tag) => {
    const hasOne = thumbs.some((th) => th.t >= run.start - 0.01 && th.t < run.end + 0.01 && th.tags.includes(tag));
    if (hasOne) return;
    try {
      const midT = Math.min(dur - 0.01, Math.max(0, (run.start + run.end) / 2));
      await seekVideo(video, midT);
      const tc = new OffscreenCanvas(thumbW, thumbH);
      tc.getContext("2d").drawImage(video, 0, 0, thumbW, thumbH);
      thumbs.push({ idx: -1, t: midT, canvas: tc, tags: [tag] });
    } catch {}
  };

  for (const th of thumbs) {
    const f = frames[th.idx];
    if (f?.isBlack && blackRuns.some((r) => th.t >= r.start - 0.01 && th.t < r.end + 0.01)) th.tags.push("BLACK");
    if (!f?.isBlack && frozenRuns.some((r) => th.t >= r.start - 0.01 && th.t <= r.end + 0.01)) th.tags.push("FROZEN");
  }
  for (const r of blackRuns) await ensureThumb(r, "BLACK");
  for (const r of frozenRuns) await ensureThumb(r, "FROZEN");
  thumbs.sort((a, b) => a.t - b.t);

  video.pause();
  video.src = "";
  video.load();

  return { width: vw, height: vh, duration: dur, containerDuration: containerDur, hasTrueVideoDur, step, sampled: frames.length, blackRuns, blackBoundaryAmbiguous, frozenRuns, thumbs, thumbW, thumbH };
}

const VIDEO_TAG_RU = { BLACK: "ЧЁРНЫЙ", FROZEN: "ЗАСТЫЛ" };

/** Render contact strip of video frames with timestamps and localized BLACK/FROZEN badges. */
function makeVideoStrip(info, header, ru) {
  const n = info.thumbs.length;
  const cols = n <= 4 ? n : 4;
  const rows = Math.ceil(n / cols);
  const tw = info.thumbW, th = info.thumbH, pad = 10, headH = 40, footH = 20;
  const cw = pad + cols * (tw + pad), ch = headH + pad + rows * (th + footH + pad);
  const out = new OffscreenCanvas(cw, ch);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#11161f";
  ctx.fillRect(0, 0, cw, ch);

  ctx.fillStyle = "#e8eef7";
  ctx.font = "600 14px sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(header, pad, headH / 2);

  info.thumbs.forEach((item, idx) => {
    const col = idx % cols, row = Math.floor(idx / cols);
    const x = pad + col * (tw + pad), y = headH + pad + row * (th + footH + pad);
    ctx.drawImage(item.canvas, x, y, tw, th);
    ctx.strokeStyle = item.tags.length ? "#ff4646" : "rgba(255,255,255,0.14)";
    ctx.lineWidth = item.tags.length ? 2 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, tw - 1, th - 1);

    if (item.tags.length) {
      const badge = item.tags.map((t) => (ru ? (VIDEO_TAG_RU[t] ?? t) : t)).join(" · ");
      ctx.font = "700 12px sans-serif";
      const bw = ctx.measureText(badge).width + 12;
      ctx.fillStyle = "rgba(210, 42, 42, 0.94)";
      ctx.beginPath();
      ctx.roundRect(x + 6, y + 6, bw, 21, 4);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(badge, x + 12, y + 16.5);
    }

    ctx.fillStyle = "#b8c6dc";
    ctx.font = "500 11px sans-serif";
    ctx.fillText(`${item.t.toFixed(2)} s`, x + 2, y + th + footH / 2);
  });
  return out;
}

/** Read native sample rate from WAV, FLAC, or MP3 frame header so OfflineAudioContext decodes without resampling distortion. */
function detectNativeSampleRate(bytes, ext) {
  if (!bytes || bytes.length < 32) return 48000;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ext === ".wav" && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    let off = 12;
    while (off + 8 <= bytes.length) {
      const id = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
      const sz = view.getUint32(off + 4, true);
      if (id === "fmt " && off + 16 <= bytes.length) {
        const sr = view.getUint32(off + 12, true);
        if (sr >= 8000 && sr <= 192000) return sr;
        break;
      }
      off += 8 + sz + (sz & 1);
    }
  } else if (ext === ".flac" && bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) {
    const sr = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
    if (sr >= 8000 && sr <= 192000) return sr;
  } else if (ext === ".mp3") {
    let off = 0;
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33 && bytes.length >= 10) {
      off = 10 + ((bytes[6] & 0x7f) << 21) + ((bytes[7] & 0x7f) << 14) + ((bytes[8] & 0x7f) << 7) + (bytes[9] & 0x7f);
    }
    const rates = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
    for (let i = off; i < Math.min(bytes.length - 4, off + 4096); i++) {
      if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
        const ver = (bytes[i + 1] >> 3) & 3;
        const srIdx = (bytes[i + 2] >> 2) & 3;
        const sr = rates[ver]?.[srIdx];
        if (sr) return sr;
      }
    }
  }
  return 48000;
}

/** Is there a picture in the file at all? A browser says "0 x 0" both when there is none and when it cannot decode it. */
function hasVideoTrack(bytes, ext) {
  const has = (from, to, word) => {
    for (let i = from; i + word.length <= to; i++) {
      let k = 0;
      while (k < word.length && bytes[i + k] === word.charCodeAt(k)) k++;
      if (k === word.length) return i;
    }
    return -1;
  };
  if (ext === ".webm" || ext === ".mkv") return has(0, Math.min(bytes.length, 1 << 20), "V_") >= 0;  // the name of its codec
  for (let i = has(0, bytes.length, "hdlr"); i >= 0; i = has(i + 4, bytes.length, "hdlr")) if (has(i + 12, i + 16, "vide") >= 0) return true;
  return false;
}

export async function run(job) {
  const path = job.files.media[0], file = baseOf(path), ext = extOf(path);
  const isAudio = AUDIO_EXTS.has(ext);
  let isVideo = VIDEO_EXTS.has(ext);
  const audioChecks = ["loudness", "peak", "clipping", "loop", "trim"];
  const videoChecks = ["black", "frozen", "sync"];

  if (job.on("loudness") && job.of("loudness").min >= job.of("loudness").max) {
    throw new Error("loudness.min must be less than loudness.max");
  }

  let rawBytes = null;
  let audioBuf = null;
  let videoInfo = null;
  let videoErrCode = null;
  const needAudio = audioChecks.some((id) => job.on(id)) || (isVideo && job.on("sync")) || job.set.sheet;

  if (needAudio || isVideo) {
    try { rawBytes = await job.io.read(path); } catch { rawBytes = null; }
  }
  const ru = job.lang === "ru", at = (from, to) => `${from.toFixed(2)}${to === undefined ? "" : `-${to.toFixed(2)}`} ${ru ? "с" : "s"}`;

  // 1. Decode audio via OfflineAudioContext at the file's native sample rate (deterministic across devices, zero resampling Gibbs artifacts)
  if (needAudio && rawBytes) {
    try {
      const ab = rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength);
      const nativeSr = detectNativeSampleRate(rawBytes, ext);
      const ctx = new OfflineAudioContext(1, 1, nativeSr);
      audioBuf = await ctx.decodeAudioData(ab);
    } catch {
      audioBuf = null;
    }
  }
  // A recording of a voice may be a .webm or .mp4 without a picture: that is sound
  if (isVideo && audioBuf && !hasVideoTrack(rawBytes, ext)) {
    isVideo = false;
    job.fact("no-video-track");
  }

  // 2. Inspect video via hidden <video> element + container track duration when file is a video container
  const containerMeta = isVideo && rawBytes ? probeContainerVideo(rawBytes, ext) : null;
  if (isVideo) {
    const needVideo = job.on("black") || job.on("frozen") || job.on("sync") || job.set.sheet;
    if (needVideo) {
      try {
        videoInfo = await inspectVideo(
          job.io.url(path),
          job.set.sampleStep,
          job.set.frames,
          job.on("black") ? job.of("black") : null,
          job.on("frozen") ? job.of("frozen") : null,
          containerMeta?.videoDur ?? null,
          containerMeta?.displayDur ?? null,
        );
      } catch (err) {
        videoInfo = null;
        videoErrCode = err?.code === "SEEK_TIMEOUT" ? "seek-timeout" : "unsupported-video";
      }
    }
  }

  // 3. Handle unsupported / undecodable streams honestly (keep container-level sync even if frame stepping timed out)
  const canContainerSync = Boolean(isVideo && audioBuf && containerMeta?.videoDur > 0);
  if (!audioBuf) {
    const reason = isVideo && videoInfo ? "no-audio-track" : "unsupported-audio";
    for (const id of audioChecks) job.unchecked(id, reason);
    if (isVideo && job.on("sync")) job.unchecked("sync", videoInfo ? "no-audio-track" : (videoErrCode ?? "unsupported-video"));
  }
  if (isVideo && !videoInfo) {
    for (const id of ["black", "frozen"]) job.unchecked(id, videoErrCode ?? "unsupported-video");
    if (!canContainerSync) job.unchecked("sync", videoErrCode ?? "unsupported-video");
  }
  if (!isVideo && !isAudio && !audioBuf) {
    for (const id of [...audioChecks, ...videoChecks]) job.unchecked(id, "unsupported-audio");
    return;
  }

  // 4. Evaluate audio checks + waveform visual proof (skip disabled LUFS/peak work when sheet is off)
  let waveShot;
  if (audioBuf) {
    const channels = Array.from({ length: audioBuf.numberOfChannels }, (_, i) => audioBuf.getChannelData(i));
    const sr = audioBuf.sampleRate, dur = audioBuf.duration;
    const needLufs = job.on("loudness") || job.set.sheet;
    const needPeak = job.on("peak") || job.set.sheet;
    const isLossy = LOSSY_EXTS.has(ext);
    const lufs = needLufs ? measureLufs(channels, sr) : null;
    const peakMaxDb = job.on("peak") ? job.of("peak").max : -0.3;
    const peak = needPeak ? measurePeak(channels, sr) : null;
    const clip = job.on("clipping") && !isLossy ? measureClipping(channels, sr, job.of("clipping").run) : null;
    const trim = job.on("trim") ? measureEdgeSilence(channels, sr, job.of("trim").floor) : null;

    job.fact("fact.audio", undefined, undefined, {
      dur: Number(dur.toFixed(2)),
      rate: sr,
      ch: channels.length,
      lufs: needLufs ? (lufs !== null ? Number(lufs.toFixed(1)) : "<-70") : "?",
      peak: needPeak && peak ? (Number.isFinite(peak.peakDb) ? Number(peak.peakDb.toFixed(1)) : "-inf") : "?",
    });

    const peakFlag = job.on("peak") && peak && Number.isFinite(peak.peakDb) && peak.peakDb > peakMaxDb;
    const trimMax = job.on("trim") ? job.of("trim").max : Infinity;
    const trimMeta = trim ? { ...trim, leadFlag: trim.leadMs > trimMax, trailFlag: trim.trailMs > trimMax } : null;

    if (job.set.sheet) {
      const lufsStr = lufs !== null ? `${lufs.toFixed(1)} LUFS` : "< -70 LUFS";
      const peakStr = peak && Number.isFinite(peak.peakDb) ? `${peak.peakDb.toFixed(1)} dBFS` : "-∞ dBFS";
      const head = `${file} · ${dur.toFixed(2)} s · ${sr} Hz · ${channels.length} ch · ${lufsStr} · ${ru ? "пик" : "peak"} ${peakStr}`;
      waveShot = await job.image("waveform.png", await job.io.png(makeWaveformSheet(channels, sr, { peak, peakFlag, clip, trim: trimMeta }, head, ru)));
    }

    if (job.on("loudness")) {
      if (lufs === null) {
        job.unchecked("loudness", "silent-audio");
      } else {
        const { min, max } = job.of("loudness");
        if (lufs < min || lufs > max) {
          job.find("loudness", {
            vars: { file, lufs: Number(lufs.toFixed(1)), min, max },
            measured: Number(lufs.toFixed(1)),
            limit: lufs < min ? min : max,
            unit: "LUFS",
            where: { file: path, lufs: Number(lufs.toFixed(2)) },
            key: "loudness",
            shot: waveShot,
          });
        }
      }
    }

    if (peakFlag) {
      job.find("peak", {
        vars: { file, peak: Number(peak.peakDb.toFixed(2)), at: Number(peak.atSec.toFixed(2)), clipped: peak.clipped },
        measured: Number(peak.peakDb.toFixed(2)),
        limit: peakMaxDb,
        unit: "dBFS",
        where: { file: path, time: Number(peak.atSec.toFixed(3)), clipped: peak.clipped },
        place: at(peak.atSec), key: "peak",
        shot: waveShot,
      });
    }

    if (job.on("clipping")) {
      if (isLossy) {
        // who asked for it has to know that it was not done; else the true peak is enough here
        if (job.asked("clipping")) job.unchecked("clipping", "lossy-codec"); else job.fact("lossy-clipping");
      } else if (clip?.tooQuiet) {
        job.unchecked("clipping", "silent-audio");
      } else if (clip && clip.runs > 0) {
        const minRun = job.of("clipping").run;
        job.find("clipping", {
          n: clip.runs,
          vars: { file, runs: clip.runs, longest: clip.longest, level: Number(clip.levelDb.toFixed(1)), at: Number(clip.atSec.toFixed(2)) },
          measured: clip.longest,
          limit: minRun,
          where: { file: path, time: Number(clip.atSec.toFixed(3)), runs: clip.runs, longest: clip.longest, levelDb: Number(clip.levelDb.toFixed(2)) },
          place: at(clip.atSec), key: "clipping",
          shot: waveShot,
        });
      }
    }

    if (job.on("loop")) {
      const limit = job.of("loop").jump;
      if (channels[0].length < 8) {
        job.unchecked("loop", "too-short");
      } else {
        const jump = measureLoopSeam(channels);
        if (jump > limit) {
          job.find("loop", {
            vars: { file, jump: Number(jump.toFixed(3)) },
            measured: Number(jump.toFixed(3)),
            limit,
            where: { file: path, time: 0, jump: Number(jump.toFixed(4)) },
            key: "loop",
            shot: waveShot,
          });
        }
      }
    }

    if (trimMeta) {
      const { max, floor } = job.of("trim");
      if (trimMeta.allSilent) {
        job.find("trim", {
          say: "trim.all",
          vars: { file, ms: Math.round(trimMeta.totalMs), floor },
          measured: Math.round(trimMeta.totalMs),
          limit: max,
          unit: "ms",
          where: { file: path, edge: "all" },
          key: "all",
          shot: waveShot,
        });
      } else {
        if (trimMeta.leadFlag) {
          job.find("trim", {
            vars: { file, edge: ru ? "в начале" : "leading", ms: Math.round(trimMeta.leadMs), limit: max },
            measured: Math.round(trimMeta.leadMs),
            limit: max,
            unit: "ms",
            where: { file: path, edge: "leading", time: 0 },
            place: at(0), key: "leading",
            shot: waveShot,
          });
        }
        if (trimMeta.trailFlag) {
          job.find("trim", {
            vars: { file, edge: ru ? "в конце" : "trailing", ms: Math.round(trimMeta.trailMs), limit: max },
            measured: Math.round(trimMeta.trailMs),
            limit: max,
            unit: "ms",
            where: { file: path, edge: "trailing", time: Number(dur.toFixed(3)) },
            place: at(dur), key: "trailing",
            shot: waveShot,
          });
        }
      }
    }
  }

  // 5. Evaluate video checks + contact strip visual proof
  if (videoInfo) {
    job.fact("fact.video", undefined, undefined, {
      w: videoInfo.width,
      h: videoInfo.height,
      dur: Number(videoInfo.duration.toFixed(2)),
      sampled: videoInfo.sampled,
      step: Number(videoInfo.step.toFixed(2)),
    });

    let stripShot;
    if (job.set.sheet && videoInfo.thumbs.length) {
      const head = `${file} · ${videoInfo.width}×${videoInfo.height} · ${videoInfo.duration.toFixed(2)} s`;
      stripShot = await job.image("strip.png", await job.io.png(makeVideoStrip(videoInfo, head, job.lang === "ru")));
    }

    if (job.on("black")) {
      const limit = job.of("black").min;
      if (limit < videoInfo.step - 1e-6 || videoInfo.blackBoundaryAmbiguous) job.unchecked("black", "coarse-step");
      for (const r of videoInfo.blackRuns) {
        job.find("black", {
          vars: { file, start: Number(r.start.toFixed(2)), end: Number(r.end.toFixed(2)), dur: Number(r.dur.toFixed(2)) },
          measured: Number(r.dur.toFixed(2)),
          limit,
          unit: "s",
          where: { file: path, start: Number(r.start.toFixed(3)), end: Number(r.end.toFixed(3)) },
          place: at(r.start, r.end), key: "black",
          shot: stripShot,
        });
      }
    }

    if (job.on("frozen")) {
      const limit = job.of("frozen").min;
      if (limit < videoInfo.step * 2 - 1e-6) job.unchecked("frozen", "coarse-step");
      for (const r of videoInfo.frozenRuns) {
        job.find("frozen", {
          vars: { file, start: Number(r.start.toFixed(2)), end: Number(r.end.toFixed(2)), dur: Number(r.dur.toFixed(2)) },
          measured: Number(r.dur.toFixed(2)),
          limit,
          unit: "s",
          where: { file: path, start: Number(r.start.toFixed(3)), end: Number(r.end.toFixed(3)) },
          place: at(r.start, r.end), key: "frozen",
          shot: stripShot,
        });
      }
    }

    if (job.on("sync") && audioBuf) {
      if (!videoInfo.hasTrueVideoDur) {
        job.unchecked("sync", "unknown-video-duration");
      } else {
        const diff = Math.abs(audioBuf.duration - videoInfo.duration);
        const frameLimit = containerMeta?.frameSec ? containerMeta.frameSec * 1.5 : 0;
        const limit = Math.max(job.of("sync").drift, frameLimit);
        if (diff > limit) {
          job.find("sync", {
            vars: { file, audio: Number(audioBuf.duration.toFixed(2)), video: Number(videoInfo.duration.toFixed(2)), diff: Number(diff.toFixed(2)) },
            measured: Number(diff.toFixed(2)),
            limit: Number(limit.toFixed(3)),
            unit: "s",
            where: { file: path, audioDuration: Number(audioBuf.duration.toFixed(3)), videoDuration: Number(videoInfo.duration.toFixed(3)) },
            shot: stripShot ?? waveShot,
          });
        }
      }
    }
  } else if (canContainerSync && job.on("sync")) {
    const diff = Math.abs(audioBuf.duration - containerMeta.videoDur);
    const frameLimit = containerMeta.frameSec ? containerMeta.frameSec * 1.5 : 0;
    const limit = Math.max(job.of("sync").drift, frameLimit);
    if (diff > limit) {
      job.find("sync", {
        vars: { file, audio: Number(audioBuf.duration.toFixed(2)), video: Number(containerMeta.videoDur.toFixed(2)), diff: Number(diff.toFixed(2)) },
        measured: Number(diff.toFixed(2)),
        limit: Number(limit.toFixed(3)),
        unit: "s",
        where: { file: path, audioDuration: Number(audioBuf.duration.toFixed(3)), videoDuration: Number(containerMeta.videoDur.toFixed(3)) },
        shot: waveShot,
      });
    }
  }
}
