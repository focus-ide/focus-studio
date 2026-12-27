// These functions execute in the inspected document. They must be self-contained.
export async function settle(wait, grow, ignore) {
  const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
  for (const selector of ignore) {
    try { document.querySelector(selector); } catch { return "selector"; }
  }
  await sleep(wait);
  if (!document.body) return "body";
  if (grow) {
    const walker = document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    const skip = ["script","style","pre","code","textarea","svg","noscript",...ignore].join(",");
    const segmenter = new Intl.Segmenter(undefined,{ granularity:"grapheme" });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || node.parentElement.closest(skip)) continue;
      const str = node.data.trim(), units = Array.from(segmenter.segment(str),s => s.segment);
      const n = Math.ceil(units.length*grow/100);
      node.data = node.data.replace(/\S(?:[\s\S]*\S)?/,() => str+units.slice(-n).join(""));
    }
  }
  const styles = document.createElement("style");
  styles.textContent = "*, *::before, *::after { animation-play-state: paused !important; transition-duration: 0s !important; caret-color: transparent !important; }";
  document.head.append(styles);
  await Promise.race([document.fonts.ready,sleep(1000)]);
  return "ok";
}

export function inspect(check, ignore) {
  const root = document.documentElement, body = document.body, width = root.clientWidth;
  const style = e => getComputedStyle(e);
  const hits = [], unable = {}, measured = {}, seen = new Map();
  const selectors = new Map(), skip = ["script","style","template","noscript",...ignore].join(",");
  const selector = e => {
    if (selectors.has(e)) return selectors.get(e);
    const parts = [];
    for (let p = e; p && p !== root; p = p.parentElement) {
      if (p.id && document.querySelectorAll("#"+CSS.escape(p.id)).length === 1) {
        parts.unshift("#"+CSS.escape(p.id));
        break;
      }
      let n = 1;
      for (let a = p.previousElementSibling; a; a = a.previousElementSibling) if (a.localName === p.localName) n++;
      parts.unshift(p.localName+":nth-of-type("+n+")");
    }
    const result = parts.join(" > ") || "html";
    selectors.set(e,result);
    return result;
  };
  const enabled = e => !e.closest(skip) && e.checkVisibility({opacityProperty:true,visibilityProperty:true});
  const account = (id,ok) => {
    const s = measured[id] ??= {done:0,of:0};
    s.of++;
    if (ok) s.done++;
  };
  function caption(e) {
    if (!e || e===root || e===body) return "";
    // Prefer what the reader sees. Never use a typed value as a field's label.
    const visible = e.matches("input[type=button],input[type=submit],input[type=reset]") ? e.value :
      e.matches("input,textarea,select") ? e.labels?.[0]?.innerText : e.innerText;
    const raw = visible?.trim() || e.getAttribute("aria-label") || e.getAttribute("alt") ||
      e.getAttribute("placeholder") || e.title || "";
    const s = String(raw).trim().replace(/\s+/g," ");
    return s.length>76 ? s.slice(0,75)+"…" : s;
  }
  // An element without words is told from another one on the same path by its class and source.
  const sign = e => e ? caption(e) || [e.getAttribute("class"),e.getAttribute("src")].filter(Boolean).join(" ") : "";
  // how: which fault it is when one check can find several in an element (cut at the side or below, these two colours).
  const report = (id,e,r,value,limit,unit,other,how = "",detail) => {
    const mark = selector(e), pair = [mark,other && selector(other)], signs = [sign(e),sign(other)];
    if (id==="overlap") { pair.sort(); signs.sort(); }
    const key = JSON.stringify([id,...pair,how]);
    // Several lines can fail in the same element. Mark the one furthest past the limit.
    const i = seen.get(key) ?? hits.length, old = hits[i];
    if (old && Math.abs(old.value-old.limit) >= Math.abs(value-limit)) return;
    seen.set(key,i);
    hits[i] = { id,selector:mark,other:other && selector(other),text:caption(e),otherText:caption(other),
      sign:signs.join("\n"),how,detail,
      rect:[r.left+scrollX,r.top+scrollY,r.width,r.height],value,limit,unit };
  };

  function color(raw) {
    if (!raw.startsWith("rgb")) return null;
    const c = raw.match(/[\d.]+/g).map(Number);
    return c.length === 4 ? c : [...c,1];
  }
  function over(top,base) {
    const a = top[3]+base[3]*(1-top[3]);
    if (a === 0) return [0,0,0,0];
    const c = [0,1,2].map(k => (top[k]*top[3]+base[k]*base[3]*(1-top[3]))/a);
    return [...c,a];
  }
  function luminance(c) {
    const v = c.map(x => x/255).map(x => x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4);
    return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2];
  }
  function ratioAt(layers,ink) {
    let bg = [0,0,0,0];
    for (const p of layers) {
      const cs = style(p);
      if (Number(cs.opacity) < 1 || cs.filter !== "none" || cs.mixBlendMode !== "normal") return null;
      if (bg[3] === 1) break;
      if (p.matches(media)) return null;
      const layer = color(cs.backgroundColor);
      if (!layer || cs.backgroundImage !== "none") return null;
      bg = over(bg,layer);
    }
    if (bg[3] < 1 && style(root).colorScheme !== "normal") return null;
    const paper = over(bg,[255,255,255,1]);
    const shown = over(ink,paper), a = luminance(shown), b = luminance(paper);
    const hex = c => "#"+c.slice(0,3).map(x => Math.round(x).toString(16).padStart(2,"0")).join("");
    return { ratio:(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05), colors:hex(shown)+" / "+hex(paper) };
  }
  function contrast(e,line) {
    const text = style(e), ink = color(text.webkitTextFillColor || text.color);
    if (!ink || text.textShadow !== "none") return null;
    const parents = [];
    for (let p = e; p; p = p.parentElement) {
      if (Number(style(p).opacity) < 1 || style(p).filter !== "none") return null;
      parents.push(p);
    }
    const ratios = [];
    for (const u of [0.15,0.5,0.85]) {
      const x = line.left+u*line.width, y = line.top+line.height/2;
      if (x < 0 || y < 0 || x >= width || y >= innerHeight) continue;
      const layers = document.elementsFromPoint(x,y).filter(p => p.checkVisibility({opacityProperty:true,visibilityProperty:true}));
      if (layers[0] !== e) return null;
      const at = ratioAt(layers,ink);
      if (at === null) return null;
      ratios.push(at);
    }
    return ratios.length ? ratios.reduce((a,b) => b.ratio < a.ratio ? b : a) : ratioAt(parents,ink);
  }
  function visibleLine(e,r,isText = true) {
    let l = r.left, t = r.top, hi = r.right, bottom = r.bottom;
    for (let p = isText ? e : e.parentElement; p; p = p.parentElement) {
      const s = style(p), box = p === root ? new DOMRect(0,0,width,root.clientHeight) : p.getBoundingClientRect();
      if (s.display === "inline" || s.display === "contents") continue;
      const hidden = x => x === "hidden" || x === "clip";
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const x0 = box.left + parseFloat(s.borderLeftWidth), x1 = box.right - parseFloat(s.borderRightWidth);
      const y0 = box.top + parseFloat(s.borderTopWidth), y1 = box.bottom - parseFloat(s.borderBottomWidth);
      const dx = hidden(s.overflowX) && s.textOverflow !== "ellipsis" ?
        Math.max(x0-l,hi-x1) : 0;
      const dy = hidden(s.overflowY) && !(parseInt(s.webkitLineClamp) > 0) ?
        Math.max(y0-t,bottom-y1) : 0;
      const amount = Math.max(dx,dy);
      if (isText && check.clip && amount > check.clip.slack && box.width && box.height) {
        const side = dx >= dy ? (x0-l > hi-x1 ? "left" : "right") : y0-t > bottom-y1 ? "top" : "bottom";
        report("clip",e,p === root ? r : box,amount,check.clip.slack,"px",p,dx >= dy ? "across" : "down",side);
      }
      if (s.overflowX !== "visible" && (p !== root || hidden(s.overflowX))) { l = Math.max(l,x0); hi = Math.min(hi,x1); }
      if (s.overflowY !== "visible" && (p !== root || hidden(s.overflowY))) { t = Math.max(t,y0); bottom = Math.min(bottom,y1); }
      if (hi <= l || bottom <= t) return null;
    }
    return new DOMRect(l,t,hi-l,bottom-t);
  }

  function overlaps(boxes) {
    boxes.sort((a,b) => a.r.top-b.r.top);
    for (let i = 0; i < boxes.length; i++) {
      const {e,r} = boxes[i];
      for (let j = i+1; j < boxes.length && boxes[j].r.top < r.bottom; j++) {
        const { e:b,r:s } = boxes[j];
        if (e.contains(b) || b.contains(e) || (boxes[i].media && boxes[j].media)) continue;
        const w = Math.min(r.right,s.right)-Math.max(r.left,s.left);
        const h = Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top);
        if (w <= 0 || h <= 0) continue;
        if (boxes[i].media || boxes[j].media) {
          const x = Math.max(r.left,s.left)+w/2, y = Math.max(r.top,s.top)+h/2;
          const top = document.elementFromPoint(x,y);
          const obstacle = boxes[i].media ? e : b;
          if (top && !obstacle.contains(top)) continue;
        }
        const pct = 100*w*h/Math.min(r.width*r.height,s.width*s.height);
        if (pct > check.overlap.share) report("overlap",e,r,pct,check.overlap.share,"%",b);
      }
    }
  }

  function checkText() {
    const walker = document.createTreeWalker(body,NodeFilter.SHOW_TEXT);
    const range = document.createRange(), boxes = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const e = node.parentElement;
      if (!node.data.trim() || !enabled(e)) continue;
      const control = e.closest(controls);
      if (control && !visibleLine(control,control.getBoundingClientRect(),false)) continue;
      range.setStart(node,node.data.length-node.data.trimStart().length);
      range.setEnd(node,node.data.trimEnd().length);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        const line = visibleLine(e,rect);
        if (!line) continue;
        if (check.overlap && !control) boxes.push({e,r:line});
        if (!check.contrast || e.closest(":disabled")) continue;
        const found = contrast(e,line);
        account("contrast",found !== null);
        const s = style(e), size = parseFloat(s.fontSize);
        const large = size >= 24 || (Number(s.fontWeight) >= 700 && size >= 56/3);
        const limit = large ? check.contrast.large : check.contrast.text;
        if (found === null) unable.contrast = "complex";
        else if (found.ratio < limit) report("contrast",e,line,found.ratio,limit,"",undefined,found.colors,found.colors);
      }
    }
    if (check.overlap) {
      for (const e of body.querySelectorAll(controls+","+media)) {
        if (!enabled(e)) continue;
        const r = visibleLine(e,e.getBoundingClientRect(),false);
        if (r?.width && r.height) boxes.push({e,r,media:e.matches(media)});
      }
      overlaps(boxes);
    }
  }

  function canvases() {
    for (const e of body.querySelectorAll("canvas")) {
      if (!enabled(e)) continue;
      const rect = visibleLine(e,e.getBoundingClientRect(),false);
      if (!rect?.width || !rect.height) continue;
      let ratio = 0;
      try {
        if (e.width && e.height) {
          const ctx = e.getContext("2d");
          if (!ctx) throw new Error("Opaque context");
          const pixels = ctx.getImageData(0,0,e.width,e.height).data;
          let n = 0;
          for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) n++;
          ratio = 400*n/pixels.length;
        }
      } catch {
        account("blank",false);
        unable.blank = "canvas";
        continue;
      }
      account("blank",true);
      if (ratio < check.blank.fill) report("blank",e,rect,ratio,check.blank.fill,"%");
    }
  }
  const controls = "button,input,select,textarea,a[href],[role=button],[role=link],[role=checkbox]";
  const media = "img,svg,video,canvas";
  if (check.clip || check.contrast || check.overlap) checkText();
  if (check.truncate) for (const e of body.querySelectorAll("*")) {
    if (!enabled(e) || !e.closest(controls+",label") || style(e).textOverflow !== "ellipsis" ||
        !["hidden","clip"].includes(style(e).overflowX) || !e.clientWidth || !e.scrollWidth) continue;
    const r = visibleLine(e,e.getBoundingClientRect(),false), pct = 100*e.clientWidth/e.scrollWidth;
    if (r && pct < check.truncate.visible) report("truncate",e,r,pct,check.truncate.visible,"%");
  }
  if (check.small) for (const e of body.querySelectorAll(controls)) {
    if (!enabled(e) || e.matches(":disabled,[aria-disabled=true]") || (e.localName === "a" && style(e).display === "inline")) continue;
    const r = visibleLine(e,e.getBoundingClientRect(),false);
    if (!r) continue;
    let size = Math.min(r.width,r.height);
    if (e.matches("input[type=checkbox],input[type=radio]")) for (const label of e.labels) {
      if (!enabled(label) || style(label).pointerEvents === "none") continue;
      const region = visibleLine(label,label.getBoundingClientRect(),false);
      if (region) size = Math.max(size,Math.min(region.width,region.height));
    }
    if (size > 0 && size < check.small.least) report("small",e,r,size,check.small.least,"px");
  }
  const scroll = root.scrollWidth-width;
  if (check.scroll && scroll > check.scroll.slack && !["hidden","clip"].includes(style(root).overflowX)) {
    let edge = width, culprit = root;
    for (const e of body.querySelectorAll("*")) {
      if (!enabled(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.right > edge) { culprit = e; edge = r.right; }
    }
    report("scroll",culprit,culprit.getBoundingClientRect(),scroll,check.scroll.slack,"px");
  }
  if (check.blank) canvases();
  // Scripts the page waits for, and those that come when they come (counters and the like put themselves in so).
  const scripts = [...document.scripts].filter(s => s.src).map(s => ({url:s.src,late:s.async}));
  const empty = !body.innerText.trim() && ![...body.querySelectorAll(media)].some(e => enabled(e) && e.getBoundingClientRect().width > 0);
  return { hits, unable, measured, scripts, empty, width:root.scrollWidth, height:root.scrollHeight,
    address:location.protocol, origin:location.origin, language:navigator.language, title:document.title };
}
