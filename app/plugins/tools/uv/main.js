// UV layout and textures: stretch, texel density, overlap that is not meant, padding at the size the texture is shown at,
// empty channels, the green of normal maps, colour space, the colour under transparency, the seam where a texture repeats, detail blown up.
import { readModel, uvsFor, Unreadable } from "./gltf.js";
import { gather, join, shape, middle, groups, inside, cover, stray, blobs, gaps, touching, wrapped } from "./layout.js";
import { flatChannels, looksNormal, curl, lengths, hiddenEdge, wrapJump, blowup } from "./maps.js";
import { layoutPicture, crop, tiles } from "./draw.js";
import { look } from "./look.js";
import { seenOf } from "../_lib/seen.js";

const LAYOUT = ["stretch", "density", "overlap", "padding", "sight", "turned"];
/** An edge of the thing bent by more than this, or by more than that with its normals parted, is a real one: the eye expects a break there (as in "unwrap"). */
const SHARP = Math.cos(Math.PI / 3), HARD = Math.cos(Math.PI / 6);
const MAPS = ["channels", "green", "space", "edge", "tiling", "upscale"];
const REPEAT = 10497, MIRROR = 33648;

const baseOf = (p) => p.replace(/^.*[\\/]/, "");
const round = (v, k = 1) => Number(v.toFixed(k));

async function wordsOf(job) {
  try { const t = JSON.parse(await job.io.text(`${job.dir}/texts.json`)); return t[job.lang] ?? t.en; } catch { return {}; }
}

const SIDE = { front: "+z", back: "-z", left: "+x", right: "-x" };
/** From where the cuts are judged: as the call says it, else from the eyes of seen.json, else +z. front: level, the thing stands upright on the pictures; eye: the way to the eyes themselves. */
async function facing(job) {
  const seen = job.set.front === "auto" ? await seenOf(job) : undefined;
  if (!seen) return { front: job.set.front === "auto" ? "+z" : job.set.front };
  const to = seen.eye.map((v, c) => v - seen.look[c]), long = Math.hypot(...to), level = Math.hypot(to[0], to[2]);
  if (["sight", "turned"].some((id) => job.on(id))) job.fact("seen", undefined, undefined, { eye: seen.eye.join(", "), look: seen.look.join(", "), why: seen.why && ` (${seen.why})` });
  // (who looks straight down sees no side: then the one that the file names)
  return { front: level > long * 0.1 ? [to[0] / level, 0, to[2] / level] : SIDE[seen.side] ?? "+z", eye: to.map((v) => v / long) };
}

/** Words for a place on the model: its height, side and face, by its bounding box (glTF: Y up, the front looks to +Z, its left is +X). */
function placer(S, W) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < S.P.length; k++) { lo[k % 3] = Math.min(lo[k % 3], S.P[k]); hi[k % 3] = Math.max(hi[k % 3], S.P[k]); }
  const third = (v, a) => (hi[a] - lo[a] < 1e-9 ? 1 : Math.min(2, Math.floor(((v - lo[a]) / (hi[a] - lo[a])) * 3)));
  return (names, p, uv, size) => `${[...new Set(names)].join(" + ")}: ` + [
    W[["at.low", "at.mid", "at.high"][third(p[1], 1)]], W[["at.right", "at.center", "at.left"][third(p[0], 0)]], W[["at.back", "at.middle", "at.front"][third(p[2], 2)]],
    (W["at.uv"] ?? "{x}, {y}").replace("{x}", Math.round(uv[0] * size[0])).replace("{y}", Math.round(uv[1] * size[1])),
  ].filter(Boolean).join(", ");
}

// ---------- the layout of one atlas ----------

function stretchAndDensity(job, S, F, set, mark, place) {
  if (job.on("stretch")) {
    const s = job.of("stretch"), bad = F.skew.map((k, t) => (F.area[t] > 0 && k > s.skew ? 1 : 0));
    const found = groups(S, bad, F.area).filter((g) => g.share >= s.least);
    found.forEach((g) => {
      const typical = middle(Float64Array.from(g.tris, (t) => F.skew[t]), Float64Array.from(g.tris, (t) => F.area[t]));
      g.tris.forEach((t) => mark.tris.stretch.add(t));
      mark.rings.push(["stretch", ...g.uv]);
      job.find("stretch", { measured: Number.isFinite(typical) ? round(typical) : 999, limit: s.skew, vars: { share: round(g.share, 2) }, where: { part: S.whose(g.tris[0]), point: g.at, uv: g.uv.map((v) => round(v, 4)) }, place: place([S.whose(g.tris[0])], g.at, g.uv, [set.sw, set.sh]), shot: set.shot });
    });
  }
  if (job.on("density")) {
    const s = job.of("density"), med = middle(F.dens, F.area);
    if (!(med > 0)) return;
    const bad = F.dens.map((d, t) => (F.area[t] > 0 && d > 0 && (d < med / s.apart || d > med * s.apart) ? 1 : 0));
    const found = groups(S, bad, F.area).filter((g) => g.share >= s.least);
    found.forEach((g) => {
      const d = g.tris.reduce((a, t) => a + F.dens[t] * F.area[t], 0) / g.tris.reduce((a, t) => a + F.area[t], 0), times = d > med ? d / med : med / d;
      g.tris.forEach((t) => mark.tris.density.add(t));
      mark.rings.push(["density", ...g.uv]);
      job.find("density", { measured: round(times), limit: s.apart, unit: "×", vars: { share: round(g.share, 2), way: set.W[d > med ? "w.denser" : "w.sparser"] }, where: { part: S.whose(g.tris[0]), point: g.at, uv: g.uv.map((v) => round(v, 4)) }, place: place([S.whose(g.tris[0])], g.at, g.uv, [set.sw, set.sh]), shot: set.shot });
    });
  }
}

function overlapAndPadding(job, S, F, set, mark, place) {
  const island = join(S, true), skip = inside(S, island, set.axes), all = new Set(island);
  if (skip.size) job.fact("tiled", undefined, undefined, { n: skip.size, of: all.size, file: set.label });
  if (skip.size === all.size) return;
  // one cell a point of the texture at the size it is shown at, or a few of them on a large texture; as wide and high as the texture
  const scale = Math.min(1, 2048 / Math.max(set.sw, set.sh)), GW = Math.max(1, Math.round(set.sw * scale)), GH = Math.max(1, Math.round(set.sh * scale));
  const C = cover(S, island, F.side, skip, GW, GH), uvOf = (at) => [(at[0] + 0.5) / GW, (at[1] + 0.5) / GH];
  const pointAt = (cell) => { const t = C.tri[cell]; return t < 0 ? null : [0, 1, 2].map((c) => (S.P[t * 9 + c] + S.P[t * 9 + 3 + c] + S.P[t * 9 + 6 + c]) / 3); };
  if (job.on("overlap")) {
    const s = job.of("overlap"), mask = stray(C, s.same), least = s.least * scale * scale;
    const found = blobs(mask, GW, GH).filter((b) => b.cells.length >= least);
    Object.assign(mark, { mask, GW, GH });
    found.forEach((b) => {
      const uv = uvOf(b.at), cell = b.cells[b.cells.length >> 1], at = pointAt(cell), parts = [S.whose(C.tri[cell]), S.whose(C.other[cell] >> 1)];
      mark.rings.push(["overlap", ...uv]);
      job.find("overlap", { measured: Math.round(b.cells.length / scale / scale), limit: s.least, unit: "px²", where: { parts, point: at, uv: uv.map((v) => round(v, 4)) }, place: place(parts, at, uv, [set.sw, set.sh]), shot: set.shot });
    });
  }
  if (job.on("padding")) {
    const px = job.of("padding").px, found = gaps(C, px * scale, skip.size ? [false, false] : set.axes, touching(C), wrapped(S, island)).sort((a, b) => a.gap - b.gap);
    found.forEach((f) => {
      const uv = uvOf(f.at), cell = f.at[1] * GW + f.at[0], at = pointAt(cell) ?? S.P.slice(f.a * 9, f.a * 9 + 3), parts = [f.a, f.b].filter((t) => t >= 0).map(S.whose);
      mark.rings.push(["padding", ...uv]);
      job.find("padding", { measured: round(f.gap / scale), limit: px, unit: "px", vars: { what: set.W[f.b < 0 ? "w.border" : "w.island"], size: set.label2 }, where: { parts, uv: uv.map((v) => round(v, 4)) }, place: place(parts, at, uv, [set.sw, set.sh]), shot: set.shot });
    });
  }
}

async function layout(job, model, textures, W) {
  const sets = new Map();
  for (const part of model.parts) {
    const m = model.materials[part.material], slot = m && (m.slots.base ?? m.slots.normal ?? Object.values(m.slots)[0]);
    const key = slot ? `${slot.image}|${slot.uv}|${JSON.stringify(slot.move)}` : "plain";
    if (!sets.has(key)) sets.set(key, { slot, parts: [] });
    sets.get(key).parts.push(part);
  }
  let any = false, k = 0, done = 0, all = 0;
  const bare = [], shown = [];
  for (const { slot, parts } of sets.values()) {
    for (const p of parts) { all += p.index.length / 3; if (!uvsFor(p, slot)) bare.push(p.name); }
    const S = gather(parts, (p) => uvsFor(p, slot));
    if (!S.n) continue;
    any = true; k++; done += S.n;
    const tex = slot ? textures.find((t) => t.index === slot.image) : textures.find((t) => t.loose);
    const img = tex?.img ?? null, tw = img ? img.width : 1024, th = img ? img.height : 1024, z = job.set.size ? job.set.size / Math.max(tw, th) : 1;
    const sw = Math.round(tw * z), sh = Math.round(th * z);
    const set = { size: Math.max(sw, sh), sw, sh, label2: sw === sh ? `${sw}` : `${sw}×${sh}`, W, label: tex?.name ?? W["w.no-texture"],
      axes: [!slot || slot.wrapS === REPEAT, !slot || slot.wrapT === REPEAT], shot: job.set.shots ? `layout-${k}.png` : undefined };
    const F = shape(S, tw, th), place = placer(S, W);
    const mark = { tris: { stretch: new Set(), density: new Set() }, rings: [], mask: null, GW: 0, GH: 0 };
    stretchAndDensity(job, S, F, set, mark, place);
    overlapAndPadding(job, S, F, set, mark, place);
    if (set.shot) await job.image(set.shot, await job.io.png(layoutPicture(S, img, mark, sw / sh, W)));
    const met = new Map();
    shown.push({ name: set.label, S, island: join(S, true), number: (i) => met.get(i) ?? met.set(i, met.size).get(i), w: sw, h: sh, dense: middle(F.dens, F.area) * z, area: F.area.reduce((s, v) => s + v, 0), parts: parts.flatMap((p) => (uvsFor(p, slot) ? [{ ...p, uv: uvsFor(p, slot) }] : [])) });
  }
  await look(job, model.parts, shown, { ...(await facing(job)), sharp: SHARP, hard: HARD, close: job.set.close, at: job.set.at, png: (w, h, at) => job.io.png(drawn(w, h, at)) }, W);
  if (!any) for (const id of LAYOUT) job.unchecked(id, "no-uv");
  else if (bare.length) {  // parts without a layout are not looked at: say how much of the model was
    for (const id of LAYOUT) job.seen(id, done, all);
    job.fact("bare", undefined, undefined, { names: [...new Set(bare)].slice(0, 8).join(", ") });
  }
}

/** A picture given point by point as a canvas. */
function drawn(w, h, at) {
  const c = new OffscreenCanvas(w, h), g = c.getContext("2d"), d = g.createImageData(w, h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, s, b] = at(x, y); d.data[i++] = r; d.data[i++] = s; d.data[i++] = b; d.data[i++] = 255; }
  g.putImageData(d, 0, 0);
  return c;
}

/** For each picture of the model: does the model repeat it across u, across v (its UVs leave 0..1 there and its sampler repeats). */
function repeats(model) {
  const out = new Map(), eps = 1e-4;
  for (const part of model.parts) {
    const m = model.materials[part.material];
    for (const s of Object.values(m?.slots ?? {})) {
      const uv = uvsFor(part, s);
      if (!uv) continue;
      const got = out.get(s.image) ?? [false, false];
      for (let k = 0; k < uv.length; k++) if (uv[k] < -eps || uv[k] > 1 + eps) got[k % 2] = got[k % 2] || [s.wrapS, s.wrapT][k % 2] === REPEAT;
      out.set(s.image, got);
    }
    if (!m || !Object.keys(m.slots).length) {  // the loose texture lies under such parts, repeated as glTF does by default
      const uv = part.uvs[0], got = out.get("loose") ?? [false, false];
      if (uv) for (let k = 0; k < uv.length; k++) if (uv[k] < -eps || uv[k] > 1 + eps) got[k % 2] = true;
      out.set("loose", got);
    }
  }
  return out;
}

// ---------- each texture by itself ----------

function guessSlot(name, img) {
  if (/normal|nrm|_n(\.|$)/i.test(name) || looksNormal(img)) return "normal";
  if (/orm|rough|metal/i.test(name)) return "orm";
  return "loose";
}

async function textureChecks(job, t, W) {
  const { img, name } = t, file = name, normal = t.slots.has("normal");
  if (job.on("channels")) {
    for (const slot of t.slots) for (const c of flatChannels(img, slot, job.of("channels").flat, t.alpha)) {
      job.find("channels", { vars: { file, channel: c.name, means: W[`w.${c.means}`] ?? c.means, level: c.level }, where: { file }, key: `${file} · ${c.name}` });
    }
  }
  if (normal && job.on("green")) {
    const c = curl(img), ratio = job.of("green").ratio, want = job.set.normal === "down" ? "down" : "up";
    const found = c.relief / Math.max(1, c.cells) < 1e-3 ? null : c.up * ratio < c.down ? "up" : c.down * ratio < c.up ? "down" : null;
    if (!found) job.unchecked("green", "no-relief");
    else if (found !== want) job.find("green", { measured: round(Math.max(c.up, c.down) / Math.max(1e-9, Math.min(c.up, c.down)), 2), limit: ratio, vars: { file, found: W[`w.green-${found}`], want: W[`w.green-${want}`] }, where: { file } });
  }
  if (normal && job.on("space")) {
    const L = lengths(img), slack = job.of("space").slack / 100, off = (v) => Math.abs(v - 1);
    if (off(L.stored) > slack && Math.min(off(L.decoded), off(L.encoded)) <= slack) {
      job.find("space", { measured: round(L.stored, 3), limit: round(1 + slack, 2), vars: { file, how: W[off(L.decoded) < off(L.encoded) ? "w.was-encoded" : "w.was-decoded"] }, where: { file } });
    }
  }
  if (t.alpha && job.on("edge")) {
    const s = job.of("edge"), r = hiddenEdge(img, s.reach, s.apart, Math.round((t.cutoff ?? 0.5) * 255));
    const share = r && r.rim ? (r.dirty / r.rim) * 100 : 0;
    if (r && share > s.share) {
      const shot = job.set.shots ? await job.image(`edge-${t.k}.png`, await job.io.png(crop(img, r.worst[0], r.worst[1], [W["w.stored"], W["w.shown"]]))) : undefined;
      job.find("edge", { measured: round(share), limit: s.share, unit: "%", vars: { file }, where: { file, pixel: r.worst }, place: `${file}: ${r.worst[0]}, ${r.worst[1]} px`, shot });
    }
  }
  const tiled = job.set.tiled === true ? [true, true] : job.set.tiled === "auto" ? t.tiled ?? [false, false] : [false, false];
  if ((tiled[0] || tiled[1]) && job.on("tiling")) {
    const jw = wrapJump(img), k = job.of("tiling").jump, seam = (a) => a.edge > k * Math.max(a.usual, 0.5) && a.edge > 1.25 * a.high;
    const axes = [tiled[0] && seam(jw.across) && "across", tiled[1] && seam(jw.down) && "down"].filter(Boolean);
    if (axes.length) {
      const worst = Math.max(...axes.map((a) => jw[a].edge / Math.max(jw[a].usual, 0.5)));
      const shot = job.set.shots ? await job.image(`tiling-${t.k}.png`, await job.io.png(tiles(img, axes))) : undefined;
      job.find("tiling", { measured: round(worst), limit: k, unit: "×", vars: { file, edges: axes.map((a) => W[`w.${a}`]).join(", ") }, where: { file }, shot });
    }
  }
  if (job.on("upscale") && ["base", "emissive", "loose"].some((s) => t.slots.has(s))) {
    const b = blowup(img, job.of("upscale").drop);
    if (b.factor >= 2) job.find("upscale", { measured: b.factor, unit: "×", worse: "more", vars: { file, real: `${Math.round(img.width / b.factor)}×${Math.round(img.height / b.factor)}`, how: W[b.blocks ? "w.blocks" : "w.smooth"] }, where: { file } });
  }
}

// ---------- the run ----------

async function texturesOf(job, model, W) {
  const out = [];
  if (model) {
    const used = new Map();
    for (const m of model.materials) for (const [slot, s] of Object.entries(m.slots)) {
      const u = used.get(s.image) ?? { slots: new Set(), alpha: false, cutoff: 0.5, mirrors: true };
      u.slots.add(slot);
      if (slot === "base" && m.alpha !== "OPAQUE") { u.alpha = true; u.cutoff = m.alpha === "MASK" ? m.cutoff : 0.5; }
      u.mirrors = u.mirrors && s.wrapS === MIRROR && s.wrapT === MIRROR;
      used.set(s.image, u);
    }
    const rep = repeats(model);
    for (const [index, u] of used) {
      const im = model.images[index];
      let img = null;
      try { img = im ? await job.io.pixels(await im.bytes(), { raw: true }) : null; } catch { img = null; }  // a missing or broken picture stops only itself
      const name = im?.name ?? W["w.image"].replace("{n}", index + 1);
      if (img) out.push({ index, name, img, tiled: rep.get(index), ...u });
      else { job.fact("unread", undefined, undefined, { file: name }); out.unread = (out.unread ?? 0) + 1; }
    }
  }
  const rep = model ? repeats(model) : new Map();
  for (const path of job.files.textures ?? []) {
    let img = null;
    try { img = await job.io.pixels(path, { raw: true }); } catch { img = null; }
    if (!img) { job.fact("unread", undefined, undefined, { file: baseOf(path) }); out.unread = (out.unread ?? 0) + 1; continue; }
    let alpha = false;
    for (let i = 3; i < img.data.length && !alpha; i += 4) if (img.data[i] < 255) alpha = true;
    const slot = guessSlot(baseOf(path), img);
    out.push({ loose: true, name: baseOf(path), img, slots: new Set([slot === "loose" ? "loose" : slot]), alpha: alpha && slot === "loose", cutoff: 0.5, mirrors: false, tiled: rep.get("loose") });
  }
  out.forEach((t, k) => { t.k = k + 1; });
  return out;
}

export async function run(job) {
  const W = await wordsOf(job), path = job.files.model?.[0];
  if (!path && !(job.files.textures ?? []).length) throw new Error("give a model, textures, or both");
  let model = null;
  if (path) {
    let glb = null, why = null;
    try { glb = await job.io.toGlb(path); } catch (e) { why = e.message || "no-open"; }  // Blender's words come in the user's language
    if (glb) try { model = await readModel(job.io, glb); } catch (e) { why = e instanceof Unreadable ? e.message : "no-open"; }
    if (!model) {
      for (const id of LAYOUT) job.unchecked(id, why);
      if (!(job.files.textures ?? []).length) { for (const id of MAPS) job.unchecked(id, why); return; }
    }
  } else for (const id of LAYOUT) job.unchecked(id, "no-model");
  const textures = await texturesOf(job, model, W);
  if (model) {
    job.fact("tris", model.parts.reduce((s, p) => s + p.index.length / 3, 0));
    await layout(job, model, textures, W);
  }
  if (!textures.length) { for (const id of MAPS) job.unchecked(id, textures.unread ? "unread-all" : "no-texture"); return; }
  if (textures.unread) for (const id of MAPS) job.seen(id, textures.length, textures.length + textures.unread);
  for (const t of textures) {
    job.fact("texture", undefined, undefined, { file: t.name, w: t.img.width, h: t.img.height, use: [...t.slots].map((s) => W[`w.slot-${s}`] ?? s).join(", ") });
    await textureChecks(job, t, W);
  }
}
