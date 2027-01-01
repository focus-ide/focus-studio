import { readGLB, writeGLB } from "../_lib/vertices.js";
import { scene, reducer } from "./geometry.js";
import { measure, sheet } from "./silhouette.js";

const count = indices => indices.reduce((n,ids) => n + ids.length/3, 0);
const checks = ["silhouette","depth","reduction"];

function optionsFor(job) {
  const { sizes } = job.set, silhouette = job.on("silhouette"), depth = job.on("depth");
  const options = silhouette || depth ? { ...(silhouette ? job.of("silhouette") : { views:7, samples:1 }), silhouette, depth } : null;
  if (depth) options.radius = job.of("depth").radius;
  if (!sizes.length || sizes.length > 8 || sizes.some((x,i) => !Number.isInteger(x) || x < 1 ||
      x > 1536 || (i > 0 && x >= sizes[i-1]))) throw new Error("sizes must contain 1 to 8 decreasing integer pixel sizes in [1, 1536]");
  if (options && (!Number.isInteger(options.samples) || !Number.isInteger(options.views) ||
    sizes[0]*options.samples > 1536)) throw new Error("silhouette needs integer views and samples, sizes[0] * samples <= 1536");
  return options;
}

function unavailable(job, reason) {
  if (!checks.some(k => job.on(k))) throw new Error(`No LOD generated (${reason})`);
  for (const id of checks) job.unchecked(id,reason);
}

async function input(job) {
  let path = job.files.model[0];
  try { path = await job.io.toGlb(path); }
  catch (e) { return unavailable(job,e.message); }
  const bytes = await job.io.read(path);
  const T = await import(`${job.views}/compare/vendor/three/three.module.min.js`);
  try {
    const source = readGLB(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const model = scene(source,T);
    return { source, model };
  } catch (e) {
    const known = ["format","sparse","external","empty","invalid"];
    return unavailable(job,known.includes(e.message) ? e.message : "invalid");
  }
}

// Meshoptimizer's error also accounts for attributes. Only the sampled masks
// tell us how far the actual silhouette moved at the chosen switch size.
function choose(model, reduce, size, error, options, previous) {
  let attempt = error;
  for (let pass = 0; ; pass++) {
    let ids = reduce(attempt / size);
    if (previous && count(previous) < count(ids)) ids = previous;
    const { outline: mask, depth } = options ? measure(model,ids,size,options) : {};
    if (!mask || !options.retry || mask.error <= options.pixels || attempt === 0) return { ids, mask, depth, pass };
    // Two smaller budgets, then the unchanged original. Do not retry the same
    // previous level if the new sampling grid has exposed a missed gap.
    previous = null;
    attempt = pass >= 2 ? 0 : attempt * Math.min(0.5, options.pixels / mask.error * 0.8);
  }
}

async function reportMask(job, mask, options, info, pass) {
  if (!mask) { job.unchecked("silhouette","empty"); return; }
  const { level, size, before, after } = info, ru = job.lang === "ru";
  const picture = sheet(mask,level,before,after,ru);
  const shot = await job.image(`lod-${level}.png`, await job.io.png(picture));
  const view = `[${mask.dir.join(", ")}]`;
  const vars = { level, size, view, pass, views: mask.total, visible: mask.visible, samples: options.samples };
  const where = { level, size, direction: mask.dir, sample: mask.at, side: mask.side, samples: options.samples };
  if (mask.empty) {
    job.find("silhouette", { say: "lost", vars, measured: mask.changed, limit: 0, unit: "samples", where, shot, key: `LOD${level} · lost` });
    return;
  }
  job.fact("distance",mask.error,"px",vars);
  if (pass) job.fact("retries",pass,undefined,vars);
  if (mask.error > options.pixels) job.find("silhouette", { vars, measured: mask.error, limit: options.pixels,
    unit: "px", where, shot, place: `${view} · (${mask.at.join(", ")}) / ${mask.side}`, key: `LOD${level}` });
}

async function reportDepth(job, depth, info) {
  if (!depth) { job.unchecked("depth","noCommon"); return; }
  const { level, size, before, after } = info, limit = job.of("depth").pixels;
  const picture = sheet(depth,level,before,after,job.lang === "ru");
  const shot = await job.image(`depth-${level}.png`,await job.io.png(picture));
  const view = `[${depth.dir.join(", ")}]`;
  const vars = { level, size, view, visible:depth.visible, views:depth.total };
  job.fact("depthShift",depth.error,"px",vars);
  if (depth.error > limit) job.find("depth",{ vars, measured:depth.error, limit, unit:"px", shot, key: `LOD${level}`,
    place:`${view} · (${depth.at.join(", ")}) / ${depth.side}`,
    where:{ level, size, direction:depth.dir, sample:depth.at, side:depth.side, radius:job.of("depth").radius } });
}

export async function run(job) {
  const options = optionsFor(job), data = await input(job);
  if (!data) return;
  const { source, model } = data;
  let reduce;
  try { reduce = await reducer(model,job.set); }
  catch (e) {
    if (e.message === "wasm" || e.message === "format") return unavailable(job,e.message);
    throw e;
  }
  const before = count(model.parts.map(p => p.indices));
  job.fact("original",before);
  if (model.parts.some(p => !p.scale)) job.fact("unused");
  if (options) job.fact("pose");
  let previous, checked = 0, depthChecks = 0;
  for (const [i,size] of job.set.sizes.entries()) {
    const { ids, mask, depth, pass } = choose(model,reduce,size,job.set.error,options,previous);
    const after = count(ids), saved = (before-after)*100/before, level = i+1;
    const file = `lod-${level}.glb`, info = { level, size, file, before, after };
    const output = writeGLB(source,ids);
    await job.file(file,output);
    job.fact("output",saved,"%",info);
    if (ids.guarded) job.fact("guarded",ids.guarded,undefined,info);
    if (options?.depth) {
      await reportDepth(job,depth,info);
      if (depth) depthChecks++;
    }
    if (options?.silhouette) {
      await reportMask(job,mask,options,info,pass);
      if (mask) checked++;
    }
    if (job.on("reduction")) {
      const limit = job.of("reduction").least;
      if (saved < limit) job.find("reduction", { measured: saved, limit, unit: "%", vars: info, where: { file, level, size }, place: file, key: `LOD${level}` });
    }
    previous = ids;
  }
  if (options?.depth) job.seen("depth",depthChecks,job.set.sizes.length);
  if (options?.silhouette) job.seen("silhouette",checked,job.set.sizes.length);
  if (job.on("reduction")) job.seen("reduction",job.set.sizes.length,job.set.sizes.length);
}
