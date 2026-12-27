import { settle, inspect } from "./inspect.js";

const ids = ["clip","truncate","overlap","small","contrast","blank","scroll","external","errors"];
function cases(set) {
  const { sizes,themes,languages,grow,ignore } = set;
  if (!sizes.length || !themes.length || !languages.length || sizes.length*themes.length*languages.length > 24)
    throw new Error("Choose 1 to 24 combinations of sizes, themes and languages");
  if (ignore.some(x => typeof x !== "string" || !x.trim())) throw new Error("ignore needs CSS selectors");
  const views = [];
  for (const pair of sizes) {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(n => Number.isInteger(n) && n >= 128 && n <= 4096))
      throw new Error("sizes must contain integer [width, height] pairs from 128 to 4096");
    const [width,height] = pair;
    for (const theme of themes) for (const lang of languages) {
      if (typeof lang !== "string" || !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(lang)) throw new Error("languages needs locale names");
      const label = `${width}×${height} · ${theme} · ${lang}${grow ? " · +"+grow+"%" : ""}`;
      views.push({width,height,theme,lang,grow,label});
    }
  }
  return views;
}

const call = (w,fn,...args) => w.eval(`(${fn.toString()})(...${JSON.stringify(args)})`);

function logIssues(messages,check,record) {
  if (!check.external && !check.errors) return;
  const seen = new Set();
  for (const m of messages) {
    const url = /(?:https?|wss?):\/\/[^\s"']+/i.exec(m.text)?.[0];
    if (m.level === "request" && url && check.external) {
      let host;
      try { host = new URL(url).origin; } catch { continue; }
      if (!seen.has(host)) record.hits.push({ id:"external",detail:host,selector:"document" });
      seen.add(host);
    }
    const fail = m.level === "error" || (m.level === "request" && /^net::ERR_/.test(m.text) && !url);
    if (!check.errors || !fail || /ERR_BLOCKED_BY_CLIENT|ERR_INTERNET_DISCONNECTED/.test(m.text)) continue;
    const detail = m.text.slice(0,200);
    if (seen.has(detail)) continue;
    seen.add(detail);
    record.hits.push({ id:"errors",detail,selector:m.at || "document" });
  }
  if (messages.length >= 2000) {
    for (const id of ["errors","external"]) if (check[id]) record.unable[id] = "logLimit";
  }
}

async function observe(job,view,check) {
  const { width,height,lang,theme } = view;
  // Offline before the page or any of its scripts load: workers, sockets and calls of WebRTC with it.
  const w = await job.io.window({url:"about:blank",width,height,lang,dark:theme === "dark",still:true,scale:1,offline:true});
  try {
    await w.go(job.io.url(job.files.page[0]));
    const state = await call(w,settle,job.set.wait,view.grow,job.set.ignore);
    if (state === "selector") throw new Error("Invalid CSS selector in ignore");
    if (state !== "ok") return null;
    const data = await call(w,inspect,check,job.set.ignore);
    if (data.address !== "file:") return null;
    const whole = job.set.full && data.height <= 16000 && data.width*data.height <= 18000000 && data.width <= 10000;
    const bytes = await w.shot(whole);
    logIssues(await w.log(),check,data);
    return { ...data,bytes,whole };
  } finally { await w.close(); }
}

function mark(g,rect,n,used) {
  const [x,y,w,h] = rect;
  const left = Math.max(2,Math.min(x-2,g.canvas.width-6)), top = Math.max(2,Math.min(y-2,g.canvas.height-6));
  const width = Math.min(Math.max(4,w+4),g.canvas.width-left-2);
  const height = Math.min(Math.max(4,h+4),g.canvas.height-top-2);
  g.lineWidth = 4;
  g.strokeStyle = "#fff"; g.strokeRect(left,top,width,height);
  g.lineWidth = 2;
  g.strokeStyle = "#cd1646"; g.strokeRect(left,top,width,height);
  g.font = "700 15px sans-serif";
  const label = String(n), box = g.measureText(label).width+12;
  const beside = left+width+box+2 <= g.canvas.width || left >= box+2;
  let bx = !beside ? Math.min(left,g.canvas.width-box) : left+width+box+2 <= g.canvas.width ? left+width+1 : left-1-box;
  let by = beside ? Math.min(top,g.canvas.height-20) : top >= 21 ? top-20 : Math.min(top+height,g.canvas.height-20);
  // Several findings on one element: the next number stands beside the one before it, or under it at the edge.
  for (let hit; (hit = used.find((u) => bx < u[0]+u[2] && u[0] < bx+box && by < u[1]+20 && u[1] < by+20));) {
    if (hit[0]+hit[2]+box+1 <= g.canvas.width) bx = hit[0]+hit[2]+1;
    else if (hit[1]+41 <= g.canvas.height) by = hit[1]+21;
    else break;
  }
  used.push([bx,by,box]);
  g.fillStyle = "#b40536"; g.fillRect(bx,by,box,20);
  g.fillStyle = "white"; g.fillText(label,bx+6,by+15);
}

function contact(count) {
  const cols = Math.min(3,count), tile = 360, height = 366;
  const canvas = new OffscreenCanvas(12+(tile+12)*cols,12+(height+12)*Math.ceil(count/cols));
  const g = canvas.getContext("2d");
  g.fillStyle = "#101824"; g.fillRect(0,0,canvas.width,canvas.height);
  return { canvas, put(i,src,view,total,ru) {
    const x = 12+(i%cols)*(tile+12), y = 12+Math.floor(i/cols)*(height+12);
    g.fillStyle = "#263549"; g.fillRect(x,y,tile,height);
    g.fillStyle = "#f4f7fa"; g.font = "600 17px sans-serif";
    const tag = ru ? view.label.replace("light","светлая").replace("dark","тёмная") : view.label;
    g.fillText(`${i+1}   ${tag}`,x+10,y+25,tile-20);
    const heightShown = Math.min(src.height,view.height);
    const scale = Math.min((tile-12)/src.width,282/heightShown,1);
    const width = src.width*scale, h = heightShown*scale;
    g.drawImage(src,0,0,src.width,heightShown,x+(tile-width)/2,y+36+(282-h)/2,width,h);
    g.fillStyle = total ? "#ffb1a7" : "#c2cfde";
    g.fillText((ru ? "Отметок  " : "Findings  ")+total,x+10,y+350);
  }};
}

async function record(job,page,view,i,sheet) {
  const bitmap = await createImageBitmap(new Blob([page.bytes],{type:"image/png"}));
  const canvas = new OffscreenCanvas(bitmap.width,bitmap.height), g = canvas.getContext("2d");
  g.drawImage(bitmap,0,0);
  bitmap.close();
  const shot = `screen-${i+1}.png`;
  const used = [];
  for (const [k,p] of page.hits.entries()) {
    const onShot = p.rect && p.rect[1] < canvas.height && p.rect[1]+p.rect[3] > 0 &&
      p.rect[0] < canvas.width && p.rect[0]+p.rect[2] > 0;
    if (onShot) mark(g,p.rect,k+1,used);
    const where = { screen:i+1, ...view, selector:p.selector, other:p.other, rect:p.rect, mark:onShot ? k+1 : undefined };
    job.find(p.id,{ measured:p.value, limit:p.limit, unit:p.unit, where, vars:{detail:p.detail,other:p.other},
      place:`${view.label} · ${p.selector}${onShot ? " #"+(k+1) : ""}`,shot:onShot || !p.rect ? shot : undefined });
  }
  sheet.put(i,canvas,view,page.hits.length,job.lang === "ru");
  await job.image(shot,await job.io.png(canvas));
  if (job.set.full && !page.whole) job.fact("short",undefined,undefined,{shot});
}

export async function run(job) {
  const views = cases(job.set);
  const check = Object.fromEntries(ids.filter(id => job.on(id)).map(id => [id,job.of(id)]));
  const sheet = contact(views.length), coverage = new Map(), missing = new Map();
  let success = 0;
  for (const [i,view] of views.entries()) {
    const page = await observe(job,view,check);
    if (!page) {
      for (const id of Object.keys(check)) missing.set(id,"unavailable");
      continue;
    }
    success++;
    for (const [id,why] of Object.entries(page.unable)) missing.set(id,why);
    for (const id of Object.keys(check)) {
      const row = coverage.get(id) ?? {done:0,of:0};
      row.done += page.measured[id]?.done ?? 1;
      row.of += page.measured[id]?.of ?? 1;
      coverage.set(id,row);
    }
    await record(job,page,view,i,sheet);
  }
  for (const [id,why] of missing) job.unchecked(id,why);
  for (const [id,{done,of}] of coverage) job.seen(id,done,of+views.length-success);
  if (success) await job.image("sheet.png",await job.io.png(sheet.canvas));
  job.fact("count",success,undefined,{total:views.length});
  if (job.set.grow) job.fact("grown",job.set.grow,"%");
}
