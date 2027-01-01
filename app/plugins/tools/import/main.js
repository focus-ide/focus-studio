import { capture, Skip } from "./engine.js";

const checks = ["accepted","warnings","scale","axes","bones","materials"];
const strings = a => a.every(n => typeof n==="string" && n.trim());
const xyz = ["X","Y","Z"];

function validate(job) {
  if (job.on("warnings") && !strings(job.of("warnings").ignore))
    throw new Error("warnings.ignore expects nonempty text fragments");
  if (job.on("scale")) {
    const {size} = job.of("scale");
    if (size.length && (size.length!==3 || size.some(v => v!==null && (!Number.isFinite(v) || v<=0)) || !size.some(Boolean)))
      throw new Error("scale.size expects [width,height,depth] in metres, null skips an axis");
  }
  for (const id of ["bones","materials"]) if (job.on(id)) {
    const {names,least} = job.of(id);
    if (!strings(names) || !Number.isInteger(least)) throw new Error(id+" needs names and an integer minimum");
  }
  if (job.on("axes")) for (const line of job.of("axes").lines)
    if (!Array.isArray(line) || line.length!==3 || !strings(line) || !/^[+-][XYZ]$/.test(line[2]))
      throw new Error("axes.lines expects [from,to,+Y] triples");
}

export function diagnose(job,runs,root,meta={}) {
  const ignore = job.on("warnings") ? job.of("warnings").ignore : [];
  const errors = new Set(), warnings = new Set();
  const unity = job.set?.engine==="unity";
  const file = meta.file?.toLowerCase();
  let background=0,compiler=false;
  for (const [phase,{log,cut}] of runs.entries()) {
    if (cut) {
      job.unchecked("warnings","shortLog");
      job.unchecked("accepted","shortLog");
    }
    const lines = log.replaceAll(root,"<copy>").replaceAll(root.replaceAll("\\","/"),"<copy>").split(/\r?\n/);
    let done = false;
    for (const [i,raw] of lines.entries()) {
      if (raw.trim()==="FOCUS_IMPORT_CAPTURE_COMPLETE") { done=true; continue; }
      const location = lines[i+1]?.trim();
      const line = raw.trim() + (location?.startsWith("at: ") ? " "+location : "");
      const error = /^(?:SCRIPT ERROR|ERROR|FATAL|EXCEPTION):|:\s*error CS\d+|^Error importing|^Asset import failed|^ImportFBX Errors?\b/i.test(line);
      const warning = /^(?:WARNING:|Warning importing|ImportFBX Warnings?\b)|:\s*warning CS\d+/i.test(line);
      if (!error && !warning) continue;
      const text = line.replaceAll("\\","/").toLowerCase();
      const compilerLine = /:\s*(error|warning) CS\d+/i.test(line);
      if (compilerLine && error) compiler=true;
      const scoped = !file || text.includes(file) || (unity && /^ImportFBX\b/i.test(line) &&
                     (!text.includes("assets/") || text.includes(file)));
      if (done || compilerLine || ((unity || phase===0) && !scoped)) {
        background++;
        continue;
      }
      if (error) errors.add(line);
      else if (!ignore.some(s=>line.includes(s))) warnings.add(line);
    }
  }
  return {errors:[...errors],warnings:[...warnings],background,compiler};
}

function renamed(job,name) {
  return job.set.engine==="godot" ? name.replace(/[.:/\\]/g,"_") : name;
}

function compareSize(job,m) {
  const {size,tolerance} = job.of("scale");
  if (!size.length) return job.unchecked("scale","noSize");
  for (let k=0;k<3;k++) {
    if (size[k]===null) continue;
    const delta = Math.abs(m.size[k]/size[k]-1)*100;
    const axis = xyz[k], expected = size[k], actual = m.size[k];
    if (delta > tolerance+1e-5) job.find("scale",{measured:delta,limit:tolerance,unit:"%",
      vars:{axis,expected,actual},where:{axis,expected,actual},place:axis});
  }
}

function compareAxes(job,m) {
  const {lines,angle} = job.of("axes");
  if (!lines.length) return job.unchecked("axes","noAxes");
  const point = name => {
    let matches = m.points.filter(p => p.name===name);
    if (!matches.length) matches = m.points.filter(p=>renamed(job,p.name)===renamed(job,name));
    return matches.length===1 ? matches[0].at : null;
  };
  let done = 0;
  for (const [from,to,wanted] of lines) {
    const p = point(from), q = point(to);
    const v = p && q && q.map((x,k)=>x-p[k]);
    if (!v || Math.hypot(...v)<1e-9) {
      job.fact("unresolved",undefined,undefined,{from,to});
      continue;
    }
    const cos = v[xyz.indexOf(wanted[1])]/Math.hypot(...v)*(wanted[0]==="+" ? 1 : -1);
    const degrees = 180/Math.PI*Math.acos(Math.max(-1,Math.min(1,cos)));
    if (degrees > angle+1e-5) job.find("axes",{measured:degrees,limit:angle,unit:"°",
      place:from+" → "+to,where:{from,to,p,q,wanted},vars:{from,to,wanted}});
    done++;
  }
  job.seen("axes",done,lines.length);
  if (done<lines.length) job.unchecked("axes","missingPoint");
}

function inventory(job,id,items,count,empty=0,expected=0) {
  const options = job.of(id);
  const least = Math.max(options.least,expected);
  const missing = options.names.filter(n=>!items.includes(n) &&
    (id!=="bones" || !items.some(v=>renamed(job,v)===renamed(job,n))));
  if (missing.length || empty || count<least) job.find(id,{key:id,measured:count,limit:least,worse:"less",
    vars:{missing:missing.join(", ")||"-",count,empty},where:{missing,count,empty,file:"import.json"}});
}

export async function run(job) {
  if (!checks.some(k => job.on(k))) return;
  validate(job);
  let result;
  try { result = await capture(job); }
  catch (e) {
    for (const key of checks) job.unchecked(key,e instanceof Skip ? e.message : "cannotRead");
    return;
  }
  return report(job,result);
}

export async function report(job,{runs,data:m,root,meta}) {
  const {errors,warnings,background,compiler} = diagnose(job,runs,root,meta);
  const codes = runs.map(r=>r.code);
  if (job.set.engine==="unity") job.fact("untried");
  await job.file("import.json",JSON.stringify({engine:job.set.engine,codes,errors,warnings,background,compiler,meta,observed:m},null,2));
  if (background) job.fact("unrelated",background);
  if (meta.omitted) job.fact("omitted");
  if (m?.importer===false && !meta.damaged && !errors.some(s=>!/(?:no loader|no importer|not supported|unsupported format)/i.test(s))) {
    for (const key of checks) job.unchecked(key,"noImporter");
    return;
  }
  if (job.on("warnings") && warnings.length) job.find("warnings",{n:warnings.length,measured:warnings.length,
    limit:0,vars:{message:warnings[0].slice(0,200)},where:{file:"import.json",section:"warnings"},key:"warnings"});
  if (!m) {
    const rejected = meta.damaged || errors.length>0 || (!compiler && codes.some(c=>c!==0) &&
      job.set.engine==="godot" && runs.length===1);
    if (rejected) job.find("accepted",{vars:{message:errors[0]?.slice(0,220) || codes.join(", ")},
      where:{file:"import.json",section:"errors",codes},key:"accepted"});
    else job.unchecked("accepted",compiler?"compile":"probeFailed");
    if (!warnings.length && !rejected) job.unchecked("warnings","probeFailed");
    for (const key of checks.slice(2)) job.unchecked(key,"probeFailed");
    job.fact("reason",undefined,undefined,{message:(errors[0] || runs.at(-1).log.trim().split("\n").at(-1) || "-").slice(0,250)});
    return;
  }
  const valid = !meta.damaged && m.triangles>0 && m.meshCount>0 && m.size.length===3 && m.size.every(Number.isFinite) && m.size.some(x=>x>0);
  const failed = errors.length>0 || codes.some(c=>c!==0);
  // A model that came in whole while the editor grumbled about something else, or left with a code of its own, is not rejected: somebody looks
  const named = !meta.file || errors.some(s=>s.replaceAll("\\","/").toLowerCase().includes(meta.file.toLowerCase()) || /^ImportFBX/i.test(s));
  if (!valid || failed) job.find("accepted",{key:"accepted",...(valid && !named ? {as:"look"} : {}),measured:m.triangles,limit:1,worse:"less",
    vars:{message:errors[0]?.slice(0,220) || (valid ? codes.join(", ") : "0 △")},
    where:{file:"import.json",section:"errors",codes}});
  if (!valid) {
    for (const key of checks.slice(2)) job.unchecked(key,"empty");
    return;
  }
  job.fact("measured",m.triangles,undefined,{engine:job.set.engine,version:m.version,count:m.meshCount,
    size:m.size.map(v=>Number(v.toPrecision(6))).join(" × "),bones:m.bones.length,materials:m.slots});
  if (meta.omitted) {
    for (const key of ["scale","axes"]) job.unchecked(key,"omitted");
  } else {
    if (job.on("scale")) compareSize(job,m);
    if (job.on("axes")) compareAxes(job,m);
  }
  if (job.on("bones")) inventory(job,"bones",m.bones,m.bones.length,0,meta.joints||0);
  if (job.on("materials")) inventory(job,"materials",m.materials,m.slots-m.missing,m.missing);
}
