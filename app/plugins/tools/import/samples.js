import path from "node:path";
import { glb,box } from "../_lib/glb.js";
import { defaultsFor,editor,metadata,modelFiles,launch } from "./engine.js";
import { diagnose,report } from "./main.js";

const ready = !!await editor({engine:"godot"});
const clean = {verdict:"clean"};
const missing = (...ids) => ({verdict:"partly",unchecked:ids});
const bad = (key,n=1) => ({verdict:"fault",finds:{[key]:n}});
const look = key => ({verdict:"look",finds:{[key]:1}});
export const block = () => glb([
  {name:"Base",...box([1,0.5,0.25])},
  {name:"Top",...box([0.5,0.5,0.25]),at:[0,1,0]}
]);
function skinned() {
  const shape = box([1,1,1]);
  const joints = [], weights = [];
  for (let i=0;i<shape.positions.length;i+=3) {
    joints.push(shape.positions[i+1]>0?1:0,0,0,0);
    weights.push(1,0,0,0);
  }
  return glb([{...shape,name:"Wall",joints,weights}],
    [{name:"Base",at:[0,0,0]},{name:"Tip",at:[0,1,0],parent:0}]);
}
const make = async kit=>[await kit.file("shape.glb",block())];
const item = (name,key,options,expect,maker=make)=>({
  name, make:maker,set:{only:[key],[key]:options},expect:ready?expect:missing(key)
});
const unavailable = path.join(path.parse(process.cwd()).root,"no-such-focus-editor","godot4");
// Simulate other engine versions and failure paths without installing packages or launching Unity.
async function failures(kit) {
  const found = [], missed = [];
  const job = {
    set:{engine:"godot"}, on:id=>!["scale","materials"].includes(id),
    of:id=>({warnings:{ignore:[]},axes:{angle:5,lines:[["Hand.L","mix:Hips","+Y"]]},
      bones:{least:1,names:["mix:Hips"]}})[id],
    file(){},fact(){},seen(){},unchecked(id,why){missed.push(id+" "+why);}, find(id){found.push(id);}
  };
  const meta = {file:"Model/shape.glb"};
  const result = {root:kit.dir,runs:[{code:1,log:"ERROR: res://Model/shape.glb\nWARNING: res://Model/shape.glb"}],
    meta,data:null};
  await report(job,result);
  if (!found.includes("accepted") || !found.includes("warnings") || missed.some(s=>/^(accepted|warnings)/.test(s)))
    throw new Error("Missing capture lost the failure or warning");
  found.length=missed.length=0;
  result.runs = [{code:0,log:"WARNING: A Thread object is being destroyed"},
    {code:0,log:'FOCUS_IMPORT_CAPTURE_COMPLETE\nERROR: Parameter "singleton" is null.'}];
  result.data = {importer:false};
  await report(job,result);
  if (found.length || !missed.includes("accepted noImporter")) throw new Error("Missing importer");
  found.length=missed.length=0;
  result.data = {importer:true,triangles:2,meshCount:1,size:[1,1,1],slots:1,missing:0,
    bones:["Hand_L","mix_Hips"],points:[{name:"Hand_L",at:[0,0,0]},{name:"mix_Hips",at:[0,1,0]}]};
  meta.joints=2;
  await report(job,result);
  if (found.length || missed.length) throw new Error("Unexpected teardown failure or missed renamed bone");
  meta.joints=65;
  await report(job,result);
  if (found.join()!=="bones") throw new Error("Lost skeleton");
  const settings = defaultsFor('[importer_defaults]\nscene={\n"scale": 2,\n"import_script/path": "res://fix.gd"\n}\n[other]\na=5',meta);
  if (settings.includes("res://") || !settings.includes('"scale": 2') || !meta.omitted) throw new Error("Script defaults");
  await report(job,result);
  if (!missed.includes("axes omitted")) throw new Error("Axes depend on the missing script");
  job.set.engine="unity";
  const log = "Stuff.cs: warning CS0618\nStuff.cs: error CS0246\nImportFBX Warnings:\nImportFBX Errors:";
  const parsed = diagnose(job,[{log}],kit.dir,meta);
  if (!parsed.compiler || parsed.background!==2 || parsed.warnings.length!==1 || parsed.errors.length!==1)
    throw new Error("Project compiler messages mixed with model diagnostics");
  return make(kit);
}

async function deps(kit) {
  const shape = await kit.file("shape.gltf",'{"asset":{"version":"2.0"},"buffers":[{"uri":"Tex.bin"}]}');
  const buf = await kit.file("Tex.bin","data");
  const meta = await metadata(shape);
  const copies = [];
  await modelFiles({files:{model:[shape],assets:[process.platform==="win32"?buf.slice(0,-7)+"tex.bin":buf]}},
                   kit.dir,async (_,to)=>copies.push(to),meta);
  if (copies.length!==2) throw new Error("Duplicated glTF sidecar");
  const before = process.listenerCount("exit");
  for (const [ms,why] of [[-1,"expired"],[5000,"cannotStart"]]) {
    const outcome = await launch(unavailable,[],kit.dir,Date.now()+ms).catch(e=>e.message);
    if (outcome!==why || process.listenerCount("exit")!==before) throw new Error("Editor shutdown handlers leaked");
  }
  const rig = await kit.file("skeleton.glb",skinned());
  if ((await metadata(rig)).joints!==2) throw new Error("Expected two joints from the GLB header");
  return [rig];
}
export default [
  item("editor diagnostics and missing importer","accepted",true,clean,failures),
  item("case folded sidecars and editor lifecycle","bones",true,clean,deps),
  item("broken glTF JSON","accepted",true,bad("accepted"),async kit=>[await kit.file("corrupt.gltf","{!")]),
  item("measured nonempty scene","accepted",true,clean),
  item("no triangles in a corrupt model","accepted",true,bad("accepted"),async kit=>[await kit.file("broken.glb",new Uint8Array(32))]),
  item("expected metre size","scale",{size:[1,1.5,0.25]},clean),
  item("centimetres imported as metres","scale",{size:[0.01,null,null]},bad("scale")),
  item("up points to top","axes",{lines:[["Base","Top","+Y"]]},clean),
  item("axis reversed","axes",{lines:[["Base","Top","-Y"]]},bad("axes")),
  item("missing landmark","axes",{lines:[["Base","Unknown","+Y"]]},missing("axes")),
  item("rig missing","bones",{least:1},bad("bones")),
  item("weighted bones imported","bones",{least:2,names:["Base","Tip"]},clean,async kit=>[await kit.file("wall.glb",skinned())]),
  item("expected material","materials",{names:["plain"]},clean),
  item("lost material","materials",{names:["Missing"]},look("materials")),
  item("warnings disabled by filter","warnings",{ignore:["Example"]},clean,async kit=>{
    const log = "WARNING: Example\nWARNING: Example\nERROR: Empty";
    for (const ignore of [[],["Example"]]) {
      const o = diagnose({on:()=>true,of:()=>({ignore})},[{log}],kit.dir);
      if (o.warnings.length!==1-ignore.length || o.errors.length!==1)
        throw new Error("Warning filtering must preserve errors and merge repeated messages");
    }
    return make(kit);
  }),
  {name:"missing editor",make,set:{editor:unavailable,only:["accepted"]},expect:missing("accepted")},
  {name:"disabled scale with mismatched expectation",make,set:{only:["accepted"],scale:{on:false,size:[9,9,9]}},
    expect:ready?clean:missing("accepted")},
  {name:"mistyped axis",make,set:{only:["axes"],axes:{lines:[["Base","Top","Y"]]}},expect:{wrong:"axes.lines"}},
  {name:"missing sidecar",make:async kit=>[await kit.file("missing.gltf",JSON.stringify({
    asset:{version:"2.0"},buffers:[{uri:"missing.bin",byteLength:32}]}))],
    set:{only:["accepted"]},expect:missing("accepted")}
];
