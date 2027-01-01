import { settle, inspect } from "./inspect.js";

const ids = ["clip","truncate","overlap","small","contrast","blank","scroll","external","errors"];
/** These speak of how the page looks: without its styles or scripts they would only describe what is left of it. */
const LOOKS = ids.slice(0,7);
/** Sheets of these servers bring typefaces and nothing else. */
const FONTS = /^(fonts?\.|use\.typekit\.net$)/i;
/** What a page says when the closed network is all that is wrong. */
const CUT_OFF = /failed to fetch|load failed|networkerror|network error|err_network|websocket|importing a module|dynamically imported/i;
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

export function logIssues(messages,check,record,origin) {
  if (!check.external && !check.errors) return;
  const seen = new Set();
  for (const m of messages) {
    const url = /^\S+\s+((?:https?|wss?):\/\/\S+)/i.exec(m.text)?.[1];
    let remote = false;
    if (m.level === "request" && url) {
      let host;
      try { host = new URL(url).origin; } catch { continue; }
      // The host also permits ws beside http and wss beside https on that port.
      remote = host.replace(/^ws(s?):/,"http$1:")!==origin;
      if (remote && check.external && !seen.has(host)) {
        record.hits.push({ id:"external",detail:host,selector:"document" });
        seen.add(host);
      }
    }
    const fail = m.level === "error" || (m.level === "request" && !remote && /^(?:net::ERR_|[45]\d\d\s)/.test(m.text));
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

/** What the page asked of other servers in vain, and whether it can be judged without that. */
export function withheld(messages,data,origin,unneeded = []) {
  const asked = messages.filter(m => m.level === "request" && m.kind).flatMap(m => {
    const url = /^net::ERR_\S+\s+((?:https?|wss?):\/\/\S+)/i.exec(m.text)?.[1];
    if (!url) return [];
    try {
      const at = new URL(url), from = at.origin.replace(/^ws(s?):/,"http$1:");
      return from===origin || unneeded.some(x => x==="*" || x===at.host || x===at.hostname) ? [] : [{url,host:at.host,name:at.hostname,kind:m.kind}];
    } catch { return []; }
  });
  const broken = data.empty || messages.some(m => m.level === "error" && /^uncaught/i.test(m.text) && !CUT_OFF.test(m.text));
  // A script without a tag was imported by another one. One that comes when it comes is missed only if something broke.
  const needed = x => { const tag = data.scripts.find(s => s.url===x.url); return !tag || !tag.late || broken; };
  const hosts = list => [...new Set(list.map(x => x.host))];
  const scripts = asked.filter(x => x.kind === "script" && needed(x));
  const styles = asked.filter(x => x.kind === "stylesheet" && !FONTS.test(x.name));
  return { needed:hosts([...styles,...scripts]), scripts:scripts.length>0,
    fonts:hosts(asked.filter(x => x.kind === "font" || (x.kind === "stylesheet" && FONTS.test(x.name)))),
    data:asked.some(x => ["xhr","webSocket"].includes(x.kind)) };
}

/** A page without its styles or scripts is not judged by its looks; what it says of a server that could not answer is no fault of its own. */
function partial(record,check,away) {
  const skip = away.needed.length ? [...LOOKS,...(away.scripts ? ["errors"] : [])] : [];
  record.hits = record.hits.filter(x => !skip.includes(x.id));
  for (const id of skip) if (check[id]) { record.unable[id] = "notAll"; record.measured[id] = {done:0,of:1}; }
  if (!check.errors || skip.includes("errors") || !away.data) return;
  const own = record.hits.filter(x => x.id !== "errors" || !CUT_OFF.test(x.detail));
  if (own.length < record.hits.length) record.unable.errors = "cutOff";
  record.hits = own;
}

function address(job) {
  const raw=job.set.url.trim();
  if (!!raw===!!job.files.page.length) throw new Error("Supply one HTML file or set url, exclusively");
  if (!raw) return null;
  let url;
  try { url = new URL(raw); } catch { /* reported below */ }
  if (!url || !/^https?:\/\/[^/\s\\]/i.test(raw) || url.username || url.password)
    throw new Error("url requires an absolute HTTP(S) address without credentials");
  return url;
}

async function observe(job,view,check,url) {
  const { width,height,lang,theme } = view;
  // Keep the host's network filter in place from the first request.
  const w = await job.io.window({url:url?.href ?? "about:blank",width,height,lang,dark:theme==="dark",
    still:true,scale:1,offline:true});
  try {
    if (!url) await w.go(job.io.url(job.files.page[0]));
    if (url) {
      // A refused navigation can leave the window without a document to evaluate in.
      const log = await w.log(), entry = url.href.split("#")[0];
      if (log.some(m => m.level === "error" && !m.at && m.text.startsWith("not loaded (") &&
        m.text.split("#")[0].endsWith("): "+entry))) return null;
      if (await w.eval("location.origin")!==url.origin) return null;
    }
    const state = await call(w,settle,job.set.wait,view.grow,job.set.ignore);
    if (state === "selector") throw new Error("Invalid CSS selector in ignore");
    if (state !== "ok") return null;
    const data = await call(w,inspect,check,job.set.ignore);
    if (url ? data.address!==url.protocol || data.origin!==url.origin : data.address!=="file:") return null;
    const whole = job.set.full && data.height <= 16000 && data.width*data.height <= 18000000 && data.width <= 10000;
    const bytes = await w.shot(whole);
    const log = await w.log(), away = withheld(log,data,url?.origin,job.set.unneeded);
    logIssues(log,check,data,url?.origin);
    partial(data,check,away);
    return { ...data,bytes,whole,away };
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

const caption = (view,words) => view.label.replace(view.theme,words[view.theme]);

function contact(count,words) {
  const cols = Math.min(3,count), tile = 360, height = 366;
  const canvas = new OffscreenCanvas(12+(tile+12)*cols,12+(height+12)*Math.ceil(count/cols));
  const g = canvas.getContext("2d");
  g.fillStyle = "#101824"; g.fillRect(0,0,canvas.width,canvas.height);
  return { canvas, put(i,src,view,total,partly) {
    const x = 12+(i%cols)*(tile+12), y = 12+Math.floor(i/cols)*(height+12);
    g.fillStyle = "#263549"; g.fillRect(x,y,tile,height);
    g.fillStyle = "#f4f7fa"; g.font = "600 17px sans-serif";
    const tag = caption(view,words);
    g.fillText(`${i+1}   ${tag}`,x+10,y+25,tile-20);
    const heightShown = Math.min(src.height,view.height);
    const scale = Math.min((tile-12)/src.width,282/heightShown,1);
    const width = src.width*scale, h = heightShown*scale;
    g.drawImage(src,0,0,src.width,heightShown,x+(tile-width)/2,y+36+(282-h)/2,width,h);
    g.fillStyle = total || partly ? "#ffb1a7" : "#c2cfde";
    g.fillText(partly ? words.notAll : words.marks+"  "+total,x+10,y+350,tile-20);
  }};
}

/** Is it the thing that was found in the views before? A path may lead to another element where the page is built otherwise for
 *  another width: then its words in the same language differ. Where no view in that language is at hand, the same window tells. */
function same(item,{p,where}) {
  if (/^#[^ ]+$/.test(p.selector) && !p.other) return true;
  const peers=item.views.filter(v=>v.lang===where.lang);
  return peers.length ? peers.some(v=>v.sign===p.sign) : item.views.some(v=>v.width===where.width && v.height===where.height);
}

function save(groups,issue) {
  const {p,where}=issue;
  const pair=[p.selector,p.other];
  if (p.id==="overlap") pair.sort();
  const key=JSON.stringify([p.id,...pair,p.how ?? p.detail]);
  if (!groups.has(key)) groups.set(key,[]);
  const list=groups.get(key);
  let item=list.find(x=>same(x,issue));
  if (!item) list.push(item={views:[],score:-1});
  // The representative is the worst shortfall or excess in the rule's own units.
  const score=Math.abs((p.value??0)-(p.limit??0));
  item.views.push({...where,sign:p.sign,measured:p.value,limit:p.limit,unit:p.unit});
  if (score>item.score || (score===item.score && !item.shot && issue.shot))
    Object.assign(item,issue,{score});
}

/** By what the same thing is known in the next version of the page: its words where it was seen first, else its path without numbers. */
function lasting(p,first) {
  if (p.id==="external") return p.detail;
  if (p.id==="errors") return p.detail.replace(/(?:https?|file):\S+/g,"").replace(/\d+/g,"").replace(/\s+/g," ").trim();
  if (p.id==="scroll") return p.id;
  const name=(text,path)=>text || path?.replace(/:nth-of-type\(\d+\)/g,"");
  const names=[name(first.text,p.selector),p.id==="overlap" ? name(first.otherText,p.other) : ""].filter(Boolean).sort();
  return [...names,...(p.id==="clip" ? [p.how] : [])].join(" · ");
}

function summary(job,groups,words) {
  const plural = new Intl.PluralRules(job.lang);
  for (const {p,where,shot,views} of [...groups.values()].flat()) {
    const n=views.length;
    const count = (plural.select(n)==="one" ? words.oneView : words.manyViews).replace("{n}",String(n));
    const title = p.text ? words.quoted.replace("{text}",()=>p.text) : p.selector;
    const other=p.otherText && p.id==="overlap" ? p.otherText+" ("+p.other+")" : p.other;
    const label=caption(where,words);
    const location=[title,n>1?count:"",label+(where.mark ? " #"+where.mark : "")].filter(Boolean).join(" · ");
    job.find(p.id,{measured:p.value,limit:p.limit,unit:p.unit,key:lasting(p,views[0]),
      where:{...where,views:views.map(({sign,...v})=>v)},
      vars:{detail:p.id==="clip" ? words["side."+p.detail] : p.detail,other},place:location,shot});
  }
}

async function record(job,page,view,i,sheet,groups) {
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
    const where = { screen:i+1, ...view, selector:p.selector, text:p.text, other:p.other, otherText:p.otherText,
      rect:p.rect, mark:onShot ? k+1 : undefined };
    save(groups,{p,where,shot:onShot || !p.rect ? shot : undefined});
  }
  sheet.put(i,canvas,view,page.hits.length,page.away.needed.length>0);
  await job.image(shot,await job.io.png(canvas));
  if (job.set.full && !page.whole) job.fact("short",undefined,undefined,{shot});
}

export async function run(job) {
  const url=address(job), views = cases(job.set);
  const check = Object.fromEntries(ids.filter(id => job.on(id)).map(id => [id,job.of(id)]));
  if (url && !job.io.can?.offlineUrl) {
    for (const id of Object.keys(check)) {
      job.unchecked(id,"urlUnsupported");
      job.seen(id,0,views.length);
    }
    job.fact("count",0,undefined,{total:views.length});
    return;
  }
  const texts = JSON.parse(await job.io.text(job.dir+"/texts.json")), words = texts[job.lang] ?? texts.en;
  const sheet = contact(views.length,words), coverage = new Map(), missing = new Map();
  const groups = new Map(), needed = new Set(), fonts = new Set();
  let success = 0;
  for (const [i,view] of views.entries()) {
    const page = await observe(job,view,check,url);
    if (!page) {
      for (const id of Object.keys(check)) missing.set(id,url?"urlUnavailable":"unavailable");
      continue;
    }
    success++;
    for (const x of page.away.needed) needed.add(x);
    for (const x of page.away.fonts) fonts.add(x);
    for (const [id,why] of Object.entries(page.unable)) missing.set(id,why);
    for (const id of Object.keys(check)) {
      const row = coverage.get(id) ?? {done:0,of:0};
      row.done += page.measured[id]?.done ?? 1;
      row.of += page.measured[id]?.of ?? 1;
      coverage.set(id,row);
    }
    await record(job,page,view,i,sheet,groups);
  }
  summary(job,groups,words);
  for (const [id,why] of missing) job.unchecked(id,why);
  // (nothing at all was looked at: the reason says it)
  for (const [id,{done,of}] of coverage) if (done || !missing.has(id)) job.seen(id,done,of+views.length-success);
  if (success) await job.image("sheet.png",await job.io.png(sheet.canvas));
  job.fact("count",success,undefined,{total:views.length});
  if (needed.size) job.fact("needed",undefined,undefined,{hosts:[...needed].join(", ")});
  if (fonts.size) job.fact("fonts",undefined,undefined,{hosts:[...fonts].join(", ")});
  if (job.set.grow) job.fact("grown",job.set.grow,"%");
}
