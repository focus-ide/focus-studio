import { png } from "../_lib/png.js";
import { halo } from "./mask.js";

const clear = [0,0,0,0], solid = [32,96,160,255], soft = [32,96,160,128];
const white = [143,175,207,128], black = [16,48,80,128], green = [16,175,80,128];
const body = (x,y) => x >= 16 && x < 80 && y >= 16 && y < 80;
const rect = (x,y) => body(x,y) ? solid : clear;
export function ring(edge) {
  return (x,y) => {
    const d = Math.max(Math.abs(x-47.5),Math.abs(y-47.5));
    return d < 31 ? solid : d < 32 ? edge : clear;
  };
}
const one = (name,f,set,expect,dim = [96,96]) => ({
  name, make: async kit => [await kit.file("shape.png",png(...dim,f))], set, expect
});
const clean = { verdict: "clean" };
const hit = (id,n = 1) => ({ verdict: "look", finds: { [id]: n } });

export function feather(x,y) {
  const d = Math.max(Math.abs(x-47.5),Math.abs(y-47.5))-25.5;
  if (d <= 0) return solid;
  if (d > 6) return clear;
  if (x === 16 && y === 32) return [228,30,125,1];
  const a = [200,154,100,24,10,1][d-1];
  const rgb = [0,255,0].map((c,k) => Math.round(c+(solid[k]-c)*a/255));
  return [...rgb,a];
}

// Verify the repair bytes as well as the report, including pixels below clear.
function checkFaint(kit) {
  const n = 96*96, alpha = new Uint8Array(n), rgba = new Uint8Array(4*n);
  for (let i = 0; i < n; i++) {
    const color = feather(i%96,Math.floor(i/96));
    alpha[i] = color[3];
    rgba.set(color,4*i);
  }
  const ctx = {w:96,h:96,mask:new Uint8Array(n),queue:new Int32Array(n),alpha,rgba,clear:8,solid:247,scale:1};
  const fixed = rgba.slice();
  halo(ctx,{reach:3,shift:12,residual:10,least:4},[[0,255,0]],fixed);
  for (let i = 0; i < n; i++) {
    const expected = alpha[i] && i !== 32*96+16 ? solid : rgba.subarray(4*i,4*i+4);
    if (fixed[4*i+3] !== alpha[i] || [0,1,2].some(k => fixed[4*i+k] !== expected[k]))
      throw new Error("Faint matte, unrelated colour or opacity mismatch at "+i);
  }
  return [kit.file("feather.png",png(96,96,feather))];
}

export default [
  one("white matte",ring(white),{},hit("halo")),
  one("black matte",ring(black),{},hit("halo")),
  one("green matte with repair",ring(green),{ matte: "#00ff00", repair:true },hit("halo")),
  {name:"repair to alpha one without changing a different colour",make:async kit => Promise.all(checkFaint(kit)),
    set:{matte:"#00ff00",repair:true},expect:hit("halo")},
  one("green feather counted once",feather,{matte:"#00ff00"},hit("halo")),
  one("same feather with colour check off",feather,{halo:false},hit("haze")),
  one("haze away from the fringe",(x,y) => x >= 42 && x < 54 && y >= 42 && y < 54 ? soft : feather(x,y),
    {matte:"#00ff00"},{verdict:"look",finds:{halo:1,haze:1}}),
  one("green screen in auto",ring(green),{},hit("halo")),
  one("blue screen in auto",ring([16,48,207,128]),{},hit("halo")),
  one("white wall attached at the boundary",
    (x,y) => y >= 32 && y < 52 && x >= 16 && x < 36 ? [255,255,255,255] : rect(x,y),
    { matte:"#ffffff",attached:true },hit("attached")),
  one("white button inside the subject",
    (x,y) => y >= 32 && y < 52 && x >= 36 && x < 56 ? [255,255,255,255] : rect(x,y),
    { matte:"#ffffff",attached:true },clean),
  one("no known matte for opaque patches",rect,{only:["attached"]},{verdict:"partly",unchecked:["attached"]}),
  ...[512,4096].map(w => one("same pinhole at "+w,
    (x,y) => x>w/8 && x<7*w/8 && y>8 && y<120 && !(x>=w/2 && x<w/2+6*w/4096 && y>=64 && y<64+6*w/4096) ? solid : clear,
    {},hit("holes"),[w,128])),
  one("green edge and an unrelated translucent interior",
    (x,y) => x >= 43 && x <= 52 && y >= 43 && y <= 52 ? soft : ring(green)(x,y),
    { matte: "#00ff00", repair:true, haze:false },hit("halo")),
  one("correctly antialiased edge",ring(soft),{},clean),
  one("intentional red rim",ring([250,16,40,128]),{},clean),
  one("halo check off",ring(white),{halo:false},clean),
  one("repair needs an explicit matte",ring(white),{repair:true},{wrong:"explicit matte"}),
  one("two pinholes",(x,y) => y === 30 && (x === 38 || x === 54) ? clear : rect(x,y),{},hit("holes",2)),
  one("intentional opening",(x,y) => x >= 40 && x < 45 && y >= 40 && y < 45 ? clear : rect(x,y),{},clean),
  one("same opening reduced for an icon",(x,y) => x >= 40 && x < 45 && y >= 40 && y < 45 ? clear : rect(x,y),
    {display:48},hit("holes")),
  one("cut to the outside",(x,y) => x === 17 && y <= 21 ? clear : rect(x,y),{},clean),
  one("tiny detached piece",(x,y) => (x === 4 && y === 4) || (x === 5 && y === 5) ? solid : rect(x,y),{},hit("specks")),
  one("diagonal touch belongs to the subject",(x,y) => x === 15 && y === 15 ? solid : rect(x,y),{},clean),
  one("two equal small subjects",(x,y) => y === 48 && (x === 10 || x === 20) ? solid : clear,{},clean),
  one("sawtooth",(x,y) => x >= 16+(y%2) && x < 80 && y >= 16 && y < 80 ? solid : clear,{},hit("jagged")),
  one("double pixel sawtooth",(x,y) => x >= 16+2*((y>>1)&1) && x < 80 && y >= 16 && y < 80 ? solid : clear,{},hit("jagged")),
  one("quadruple pixel sawtooth at display size",(x,y) => x >= 64+4*((y>>2)&1) && x < 320 && y >= 64 && y < 320 ? solid : clear,
    {display:96},hit("jagged"),[384,384]),
  one("translucent 7 by 7 speck",(x,y) => x >= 3 && x < 10 && y >= 3 && y < 10 ? [64,80,40,100] : rect(x,y),
    {halo:false},hit("specks")),
  one("smooth diagonal",(x,y) => body(x,y) && x >= y ? solid : clear,{},clean),
  one("wide translucent patch",(x,y) => body(x,y) && x < 28 ? soft : rect(x,y),{halo:false},hit("haze")),
  one("intentional glass",(x,y) => body(x,y) && x < 28 ? soft : rect(x,y),{preset:"glass"},clean),
  one("no solid reference",(x,y) => body(x,y) ? soft : clear,{only:["halo"]},{verdict:"partly",unchecked:["halo"]}),
  one("flattened alpha",() => solid,{}, {verdict:"partly",unchecked:["halo","holes","jagged","haze","specks"]}),
  one("no subject",() => clear,{}, {verdict:"partly",unchecked:["halo","holes"]}),
  one("inconsistent alpha limits",rect,{clear:150},{wrong:"clear < cut"}),
  one("4k smooth circle",(x,y) => {
    const r = Math.hypot(x-1919.5,y-1079.5);
    return r < 890 ? solid : r < 891 ? soft : clear;
  },{},clean,[3840,2160])
];
