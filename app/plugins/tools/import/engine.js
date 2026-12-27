import fs from "node:fs/promises";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

export class Skip extends Error {}

async function exists(name) {
  try { return await fs.stat(name); } catch (e) {
    if (e.code==="ENOENT" || e.code==="ENOTDIR") return null;
    throw e;
  }
}

export async function editor(settings) {
  const suggested = settings.editor || (settings.engine==="godot" ? process.env.FOCUS_GODOT : "");
  if (suggested) {
    if (!path.isAbsolute(suggested)) throw new Error("editor needs an absolute path");
    if (!(await exists(suggested))?.isFile()) return null;
    const base = path.basename(suggested);
    if (settings.engine==="unity" ? !/^unity(?:\.[a-z]+)?$/i.test(base) : !/^godot(?:[._\d-].*)?$/i.test(base))
      throw new Error("editor must point to the selected engine");
    return suggested;
  }
  if (settings.engine==="unity") return null;
  const suffix = process.platform==="win32" ? (process.env.PATHEXT || "").split(path.delimiter) : [""];
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    for (const n of ["godot4","godot"]) for (const ext of suffix) {
      const file = path.join(dir,n+ext);
      if ((await exists(file))?.isFile()) return file;
    }
  }
  return null;
}

function below(parent,file) {
  const rel = path.relative(parent,file);
  return rel!=="" && !path.isAbsolute(rel) && rel!==".." && !rel.startsWith(".."+path.sep);
}

async function closed(dir) {
  if (await exists(path.join(dir,"Temp","UnityLockfile")) || await exists(path.join(dir,"Library","EditorInstance.json")))
    throw new Skip("openProject");
}

async function projectRoot(job) {
  const unity = job.set.engine==="unity";
  if (!job.set.project && !unity) return null;
  if (!path.isAbsolute(job.set.project)) throw new Skip("noProject");
  if (!(await exists(job.set.project))?.isDirectory()) throw new Skip("noProject");
  const source = await fs.realpath(job.set.project), out = await fs.realpath(job.out);
  if (source===out || below(source,out)) throw new Skip("nested");
  if (unity) {
    if (!(await exists(path.join(source,"ProjectSettings","ProjectVersion.txt")))?.isFile() ||
        !(await exists(path.join(source,"Assets")))?.isDirectory()) throw new Skip("noProject");
    await closed(source);
  } else if (!(await exists(path.join(source,"project.godot")))?.isFile()) throw new Skip("noProject");
  return source;
}

function copier(limit,deadline) {
  let total = 0;
  async function copy(source,target) {
    const stat = await fs.lstat(source);
    if (stat.isSymbolicLink() || !(stat.isFile() || stat.isDirectory())) throw new Skip("links");
    if (Date.now()>=deadline) throw new Skip("expired");
    if (stat.isDirectory()) {
      await fs.mkdir(target,{recursive:true});
      for (const child of await fs.readdir(source))
        await copy(path.join(source,child),path.join(target,child));
    } else {
      total += stat.size;
      if (total > limit) throw new Skip("oversize");
      await fs.mkdir(path.dirname(target),{recursive:true});
      await fs.copyFile(source,target,fs.constants.COPYFILE_EXCL);
    }
  }
  return copy;
}

// Read just the glTF metadata. A damaged header still goes to the engine for a verdict.
export async function metadata(file) {
  const ext = path.extname(file).toLowerCase();
  if (![".glb",".gltf"].includes(ext)) return {};
  const input = await fs.open(file,"r");
  try {
    let start = 0, length = (await input.stat()).size;
    if (ext===".glb") {
      const header = Buffer.alloc(20);
      if ((await input.read(header,0,20,0)).bytesRead!==20 || header.toString("ascii",0,4)!=="glTF" ||
          header.readUInt32LE(4)!==2 || header.readUInt32LE(16)!==0x4e4f534a) return {damaged:true};
      start = 20;
      length = header.readUInt32LE(12);
    }
    if (length>32*1024*1024) throw new Skip("largeHeader");
    const bytes = Buffer.alloc(length);
    if ((await input.read(bytes,0,length,start)).bytesRead!==length) return {damaged:true};
    const doc = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/,""));
    if (!doc?.asset?.version) return {damaged:true};
    const joints = new Set((doc.skins??[]).flatMap(s=>s.joints??[]));
    const assets = [...doc.buffers??[],...doc.images??[]].map(a=>a.uri)
      .filter(uri=>uri && !uri.startsWith("data:")).map(uri=>decodeURIComponent(uri));
    return {joints:joints.size,assets};
  } catch(e) {
    if (e instanceof SyntaxError || e instanceof URIError || e instanceof TypeError) return {damaged:true};
    throw e;
  } finally { await input.close(); }
}

export async function modelFiles(job,root,copy,meta) {
  const src = job.files.model[0], base = await fs.realpath(path.dirname(src));
  const folder = path.join(root,"Model");
  const file = path.basename(src);
  await copy(src,path.join(folder,file));
  const deps = new Set(meta.assets);
  for (const f of job.files.assets??[]) deps.add(path.relative(base,f));
  const used = new Set();
  for (const name of deps) {
    const source = path.resolve(base,name), to = path.resolve(folder,name);
    if (!below(base,source) || !below(folder,to) || /[:?#]/.test(name) ||
        !/\.(bin|png|jpe?g|webp|tga|mtl|bmp|hdr|exr)$/i.test(name)) throw new Skip("outside");
    if (!(await exists(source))?.isFile() || !below(base,await fs.realpath(source))) throw new Skip("dependency");
    const key = process.platform==="win32" ? to.toLowerCase() : to;
    if (!used.has(key)) await copy(source,to);
    used.add(key);
  }
  return "Model/"+file;
}

export function defaultsFor(project,meta) {
  const section = project.split(/(?=^\[[\w./-]+\]\s*$)/m).find(s=>s.startsWith("[importer_defaults]"));
  if (!section) return "";
  const lines = section.split(/\r?\n/);
  const kept = lines.filter(line=>{
    if (!/(?:res|uid):\/\//i.test(line)) return true;
    meta.omitted = true;
    return false;
  });
  if (!meta.omitted) return section;
  // Avoid leaving a partial compound value or a trailing comma in the copied settings.
  if (lines.some(line=>/(?:res|uid):\/\//i.test(line) &&
       !/^\s*"[^"]+"\s*:\s*"(?:res|uid):\/\/[^"]*"\s*,?\s*$/i.test(line))) return "";
  return kept.join("\n").replace(/,\s*\n\s*}/g,"\n}");
}

async function setupGodot(job,source,dir,copy,meta) {
  let config = 'config_version=5\n[application]\nconfig/name="Import Probe"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n';
  if (source) {
    // Only importer defaults. Do not copy autoloads, plug-ins or application code.
    const project = await fs.readFile(path.join(source,"project.godot"),"utf8");
    const defaults = defaultsFor(project,meta);
    if (defaults) config += "\n"+defaults+"\n";
  }
  await fs.writeFile(path.join(dir,"project.godot"),config);
  await copy(path.join(job.dir,"capture.gd"),path.join(dir,"capture.gd"));
  const file = await modelFiles(job,dir,copy,meta);
  meta.file = file;
  const base = ["--headless","--path",dir];
  return [[...base,"--import","--log-file",path.join(dir,".read.log")],
          [...base,"--script","capture.gd","--log-file",path.join(dir,".probe.log"),"--",file]];
}

async function setupUnity(job,source,dir,copy,meta) {
  for (const name of ["Assets","ProjectSettings","Packages"]) {
    if (await exists(path.join(source,name))) await copy(path.join(source,name),path.join(dir,name));
  }
  await closed(source);
  const assets = path.join(dir,"Assets");
  const probe = await fs.mkdtemp(path.join(assets,"FocusProbe"));
  await copy(path.join(job.dir,"Capture.cs"),path.join(probe,"Editor","FocusImportCapture.cs"));
  const original = await fs.realpath(job.files.model[0]);
  const relative = below(path.join(source,"Assets"),original) ? path.relative(source,original) :
    path.relative(dir,path.join(probe,await modelFiles(job,probe,copy,meta)));
  meta.file = relative.split(path.sep).join("/");
  return [["-batchmode","-nographics","-quit","-projectPath",dir,"-logFile",path.join(dir,".unity.log"),
           "-executeMethod","FocusImportCapture.Read","-focusModel",relative.split(path.sep).join("/")]];
}

function terminate(child) {
  if (!child.pid || child.exitCode!==null || child.signalCode!==null) return;
  try {
    if (process.platform==="win32") {
      const kill = path.join(process.env.SystemRoot,"System32","taskkill.exe");
      if (spawnSync(kill,["/PID",String(child.pid),"/T","/F"],{
        windowsHide:true,stdio:"ignore",timeout:3500
      }).status===0) return;
    } else {
      process.kill(-child.pid,"SIGKILL");
      return;
    }
  } catch { /* The group may already have exited. */ }
  try { child.kill("SIGKILL"); } catch { /* already stopped */ }
}

export function launch(program,args,cwd,deadline) {
  return new Promise((resolve,reject) => {
    const left = deadline-Date.now();
    if (left<=0) return reject(new Skip("expired"));
    const child = spawn(program,args,{cwd,windowsHide:true,shell:false,detached:process.platform!=="win32",
      stdio:["ignore","pipe","pipe"]});
    let log="", cut=false, expired=false;
    const collect = chunk => {
      log += chunk;
      if (log.length>1000000) { log = log.slice(-1000000); cut=true; }
    };
    for (const pipe of [child.stdout,child.stderr]) {
      pipe.setEncoding("utf8");
      pipe.on("data",collect);
    }
    const stop = () => terminate(child);
    process.once("exit",stop);
    let grace;
    const timer = setTimeout(()=>{ expired=true; stop(); finish(); },left);
    function finish(code,failed=false) {
      clearTimeout(timer);
      clearTimeout(grace);
      process.removeListener("exit",stop);
      child.stdout.destroy();
      child.stderr.destroy();
      if (expired) return reject(new Skip("expired"));
      if (failed) return reject(new Skip("cannotStart"));
      resolve({code,log,cut});
    }
    child.once("error",()=>finish(null,true));
    child.once("exit",code=>{ if (!expired) grace=setTimeout(()=>finish(code),250); });
    child.once("close",code=>finish(code));
  });
}

export async function capture(job) {
  const program = await editor(job.set);
  if (!program) throw new Skip("noEditor");
  const source = await projectRoot(job);
  const out = await fs.realpath(job.out);
  const dir = await fs.mkdtemp(path.join(out,".probe-"));
  try {
    const deadline = Date.now()+1000*job.set.seconds;
    const copy = copier(job.set.copyMB*1048576,deadline);
    const unity = job.set.engine==="unity";
    const meta = await metadata(job.files.model[0]);
    const steps = await (unity ? setupUnity : setupGodot)(job,source,dir,copy,meta);
    const runs = [];
    for (const args of steps) {
      const result = await launch(program,args,dir,deadline);
      runs.push(result);
      if (result.code!==0) break;
    }
    if (unity && await exists(path.join(dir,".unity.log"))) {
      const log = path.join(dir,".unity.log");
      if ((await fs.stat(log)).size>5000000) runs[0].cut = true;
      else runs[0].log += "\n"+await fs.readFile(log,"utf8");
    }
    const file = path.join(dir,"capture.json");
    const data = (await exists(file))?.isFile() ? JSON.parse(await fs.readFile(file,"utf8")) : null;
    delete meta.assets;
    return {data,runs,root:dir,meta};
  } finally {
    if (path.dirname(dir)===out && path.basename(dir).startsWith(".probe-"))
      await fs.rm(dir,{recursive:true,force:true,maxRetries:5}).catch(()=>job.fact("locked",undefined,undefined,
        {name:path.basename(dir)}));
  }
}
