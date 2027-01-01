import { topology, jagged, haze, halo, attached } from "./mask.js";
import { pixels, encode } from "./rgba.js";

const ids = ["holes","specks","jagged","halo","haze","attached"];
const names = {
  en: ["Small holes", "Stray pieces", "Jagged edge", "Matte fringe", "Translucent haze", "Attached background"],
  ru: ["Мелкие отверстия", "Обрывки", "Рваный край", "Цветная кайма", "Полупрозрачная дымка", "Прилипший фон"]
};

function settings(job) {
  const { clear, cut, solid, repair, matte } = job.set;
  if (!(clear < cut && cut <= solid)) throw new Error("Expected clear < cut <= solid");
  if (job.on("jagged") && !Number.isInteger(job.of("jagged").turns)) throw new Error("jagged.turns must be an integer");
  if (repair && (!job.on("halo") || matte === "auto")) throw new Error("repair requires halo and an explicit matte #RRGGBB");
  if (!Number.isInteger(job.set.display)) throw new Error("display must be an integer");
  if (!job.on("halo") && !job.on("attached")) return [];
  if (matte === "auto") return [[255,255,255],[0,0,0],[0,255,0],[0,0,255]];
  if (!/^#[a-f0-9]{6}$/i.test(matte)) throw new Error("matte must be auto or #RRGGBB");
  return [matte.slice(1).match(/../g).map(s => parseInt(s,16))];
}

function prepare(job,picture) {
  const { width:w,height:h,data:rgba } = picture, { clear,cut,solid,display } = job.set;
  const n = w*h, alpha = new Uint8Array(n), longer = Math.max(w,h);
  const target = display < 0 ? Math.min(1024,longer) : display || longer, scale = target/longer;
  let empty = 0, visible = 0, opaque = 0, inside = 0;
  for (let i = 0; i < n; i++) {
    const a = alpha[i] = rgba[i*4+3];
    if (a <= clear) empty++; else visible++;
    if (a >= solid) opaque++;
    if (a >= cut) inside++;
  }
  if (!empty || !visible) {
    for (const id of ids) job.unchecked(id, !visible ? "empty" : "opaque");
    return;
  }
  job.fact("size",undefined,undefined,{ w,h,display:target });
  return { w,h,rgba,clear,cut,solid,alpha,scale,opaque,inside,mask:new Uint8Array(n),queue:new Int32Array(n) };
}

function canvasFor(picture) {
  const canvas = new OffscreenCanvas(picture.width,picture.height);
  canvas.getContext("2d").putImageData(picture,0,0);
  return canvas;
}

// Overview with marked regions and a magnified view of the strongest one.
function sheet(src,ctx,id,parts,lang) {
  const c = new OffscreenCanvas(984,552), g = c.getContext("2d"), { w,h } = ctx;
  const ru = lang === "ru", lead = parts[0], [x0,y0,x1,y1] = lead.box;
  const cx = lead.seed%w, cy = Math.floor(lead.seed/w);
  g.fillStyle = "#101923"; g.fillRect(0,0,c.width,c.height);
  g.fillStyle = "#f4f6fb"; g.font = "600 19px sans-serif";
  g.fillText(`${names[ru ? "ru":"en"][ids.indexOf(id)]}    ·    ${parts.length}`,16,32);
  g.fillText(`(${cx}, ${cy})    ·    ${x1-x0+1} × ${y1-y0+1} px`,500,32);
  function panel(x,scale,mx,my,detail) {
    const y = 52, size = 468;
    g.save();
    g.beginPath(); g.rect(x,y,size,size); g.clip();
    for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) {
      g.fillStyle = (i+j)%2 ? "#445160" : "#6e7985";
      g.fillRect(x+18*i,y+18*j,18,18);
    }
    const l = x+size/2 - mx*scale, t = y+size/2 - my*scale;
    g.imageSmoothingEnabled = scale < 1;
    g.drawImage(src,l,t,w*scale,h*scale);
    if (!detail) for (const p of parts.slice(0,64)) {
      const [a,b,u,v] = p.box;
      g.beginPath();
      g.roundRect(l+a*scale-5,t+b*scale-5,(u-a+1)*scale+10,(v-b+1)*scale+10,5);
      g.lineWidth = 4; g.strokeStyle = "#162636"; g.stroke();
      g.lineWidth = 2; g.strokeStyle = p === lead ? "#ffdc66" : "#ff725b"; g.stroke();
    }
    if (detail) {
      g.beginPath(); g.arc(x+size/2,y+size/2,Math.max(14,scale),0,Math.PI*2);
      g.lineWidth = 5; g.strokeStyle = "#142130"; g.stroke();
      g.lineWidth = 2.5; g.strokeStyle = "#ffdc66"; g.stroke();
    }
    g.restore();
  }
  panel(16,438/Math.max(w,h),w/2,h/2,false);
  panel(500,420/Math.max(24,Math.min(56,Math.max(x1-x0,y1-y0))),cx+0.5,cy+0.5,true);
  g.fillStyle = "#b8c5d5"; g.font = "14px sans-serif";
  g.fillText(ru ? "Исходник. Отмечено до 64 участков" : "Source with up to 64 marked regions",16,541);
  g.fillText(ru ? "Увеличенный фрагмент" : "Magnified source pixels",500,541);
  return c;
}

async function findings(job,ctx,id,parts,source) {
  if (!parts.length) return;
  parts.sort((a,b) => b.value-a.value || a.seed-b.seed);
  const shot = await job.image(`${id}.png`,await job.io.png(sheet(source,ctx,id,parts,job.lang)));
  const unit = id === "halo" ? "RGB" : id === "jagged" ? "" : "px²";
  for (const [k,p] of parts.slice(0,64).entries()) {
    const [x,y] = [p.seed%ctx.w,Math.floor(p.seed/ctx.w)];
    job.find(id,{ n:1, measured:p.value, limit:p.limit, worse:"more", unit, shot, vars:{ x,y },
      where:{ box:p.box, point:[x,y], rank:k+1 }, place:`(${x}, ${y})` });
  }
  if (parts.length > 64) {
    const file = `${id}.json`;
    await job.file(file,JSON.stringify(parts.slice(64).map(p => ({
      box:p.box, point:[p.seed%ctx.w,Math.floor(p.seed/ctx.w)], measured:p.value, limit:p.limit, unit
    }))));
    job.find(id,{ n:parts.length-64, say:"more", vars:{ file }, where:{ file }, key:id });
  }
}

export async function run(job) {
  const mattes = settings(job);
  if (!ids.some(id => job.on(id))) return;
  let picture;
  const path = job.files.picture[0];
  try { picture = await job.io.pixels(path); }
  catch {
    for (const id of ids) job.unchecked(id,"unreadable");
    return;
  }
  const ctx = prepare(job,picture);
  if (!ctx) return;
  let source;
  for (const id of ids) {
    if (!job.on(id)) continue;
    const o = job.of(id);
    let parts;
    if (id === "halo") {
      if (job.set.matte === "auto") job.fact("backgrounds");
      const fixed = job.set.repair ? (await pixels(await job.io.read(path))).data : null;
      if (fixed && fixed.length !== ctx.rgba.length) throw new Error("Image changed during repair");
      const r = halo(ctx,o,mattes,fixed);
      ctx.fringe = r.fringe;
      parts = r.parts;
      if (r.eligible && !r.tested) job.unchecked(id,"no-reference");
      job.seen(id,r.tested,r.eligible);
      if (r.fixed) {
        await job.file("repaired.png",await encode(fixed,ctx.w,ctx.h));
        job.fact("repaired",r.fixed,"px");
      }
    } else if (id === "attached") {
      if (job.set.matte === "auto") { job.unchecked(id,"needMatte"); continue; }
      parts = attached(ctx,o,mattes[0]);
    } else if (id === "haze") parts = haze(ctx,o);
    else if (!ctx.inside) { job.unchecked(id,"no-outline"); continue; }
    else if (id === "jagged") parts = jagged(ctx,o);
    else parts = topology(ctx,id,o);
    if (parts.length) {
      source ??= canvasFor(picture);
      await findings(job,ctx,id,parts,source);
    }
  }
}
