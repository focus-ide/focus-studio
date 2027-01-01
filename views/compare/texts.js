// A text (Markdown laid out, code by lines) or a table. What is new against the window before is marked; all of them scroll together.

const el = (tag, cls = "", text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const MOST = 1.5e6; // characters shown

/** Which lines of now are not in was (the longest common run of lines is kept): their numbers. */
function fresh(was, now) {
  const a = was.split("\n"), b = now.split("\n"), out = new Set();
  let i = 0, j = a.length, k = b.length;
  while (i < j && i < k && a[i] === b[i]) i++;
  while (j > i && k > i && a[j - 1] === b[k - 1]) { j--; k--; }
  const n = j - i, m = k - i;
  if (n * m > 9e6) { const has = new Set(a.slice(i, j)); for (let y = i; y < k; y++) if (!has.has(b[y])) out.add(y); return out; }
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) L[x][y] = a[i + x] === b[i + y] ? L[x + 1][y + 1] + 1 : Math.max(L[x + 1][y], L[x][y + 1]);
  for (let x = 0, y = 0; y < m;) if (x < n && a[i + x] === b[i + y]) { x++; y++; } else if (x < n && L[x + 1][y] >= L[x][y + 1]) x++; else out.add(i + y++);
  return out;
}

export async function show(box, file, { t, before }) {
  const get = async (u) => (await (await fetch(u)).text()).replace(/\r\n?/g, "\n").slice(0, MOST);
  const text = await get(file.url), was = before ? await get(before.url).catch(() => undefined) : undefined, view = el("div", "text");
  view.tabIndex = 0;
  box.append(view);
  if (/\.(csv|tsv)$/i.test(file.name)) table(view, text, was); else if (/\.(md|markdown)$/i.test(file.name)) laidOut(view, text); else lines(view, text, was);
  if (text.length === MOST) view.append(el("p", "say", t.cutText));
}

function lines(view, text, was) {
  const news = was === undefined ? new Set() : fresh(was, text), pre = el("pre");
  text.split("\n").forEach((s, i) => { const l = el("div", `l${news.has(i) ? " new" : ""}`); l.append(el("i", "", i + 1), el("span", "", s || " ")); pre.append(l); });
  view.append(pre);
}

function cells(text) {
  const head = text.slice(0, text.indexOf("\n") >>> 0), sep = [";", "\t", ","].map((c) => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0], rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; } else cell += c; } else if (c === '"' && !cell) quoted = true;
    else if (c === sep || c === "\n") { row.push(cell); cell = ""; if (c === "\n") { rows.push(row); row = []; } } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function table(view, text, was) {
  const rows = cells(text).slice(0, 3000), old = was === undefined ? undefined : new Map(cells(was).map((r) => [r[0], r])), tb = el("table");
  rows.forEach((r, y) => {
    const o = old?.get(r[0]), tr = el("tr", old && !o ? "new" : "");
    r.forEach((c, x) => tr.append(el(y ? "td" : "th", y ? `${/^-?[\d\s.,]+%?$/.test(c) && c ? "num" : ""}${o && o[x] !== c ? " new" : ""}`.trim() : "", c)));
    tb.append(tr);
  });
  view.append(tb);
}

/** Markdown: headings, lists, tables, quotes, code, emphasis; a link is its words. */
function laidOut(view, text) {
  const out = el("article"), all = text.split("\n");
  const inline = (to, s) => {
    for (const m of s.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)]+\))/)) {
      if (/^`.+`$/.test(m)) to.append(el("code", "", m.slice(1, -1))); else if (/^\*\*.+\*\*$/.test(m)) to.append(el("b", "", m.slice(2, -2)));
      else if (/^\*.+\*$/.test(m)) to.append(el("i", "", m.slice(1, -1))); else if (/^\[.+\]\(.+\)$/.test(m)) { const a = el("u", "", m.slice(1, m.indexOf("]("))); a.title = m.slice(m.indexOf("](") + 2, -1); to.append(a); } else to.append(m);
    }
    return to;
  };
  for (let i = 0; i < all.length; i++) {
    const s = all[i], h = /^(#{1,6})\s+(.*)/.exec(s);
    if (/^\s*```/.test(s)) { const code = []; while (++i < all.length && !/^\s*```/.test(all[i])) code.push(all[i]); out.append(el("pre", "", code.join("\n"))); }
    else if (h) out.append(inline(el(`h${h[1].length}`), h[2]));
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(s)) out.append(el("hr"));
    else if (/^\s*\|.*\|\s*$/.test(s)) {
      const tb = el("table");
      for (; i < all.length && /^\s*\|.*\|\s*$/.test(all[i]); i++) { if (/^[\s|:-]+$/.test(all[i])) continue; const tr = el("tr"), first = !tb.childElementCount; for (const c of all[i].trim().slice(1, -1).split("|")) tr.append(inline(el(first ? "th" : "td"), c.trim())); tb.append(tr); }
      i--;
      out.append(tb);
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(s)) {
      const list = el(/^\s*\d/.test(s) ? "ol" : "ul");
      for (; i < all.length && (/^\s*([-*+]|\d+[.)])\s+/.test(all[i]) || (/^\s+\S/.test(all[i]) && list.lastChild)); i++) {
        if (/^\s*([-*+]|\d+[.)])\s+/.test(all[i])) { const li = inline(el("li"), all[i].replace(/^\s*([-*+]|\d+[.)])\s+/, "")); li.style.marginLeft = `${/^\s*/.exec(all[i])[0].length * 7}px`; list.append(li); } else { list.lastChild.append(" "); inline(list.lastChild, all[i].trim()); }
      }
      i--;
      out.append(list);
    } else if (/^\s*>/.test(s)) { const q = el("blockquote"); for (; i < all.length && /^\s*>/.test(all[i]); i++) q.append(inline(el("div"), all[i].replace(/^\s*>\s?/, ""))); i--; out.append(q); }
    else if (s.trim()) { const p = [s]; while (i + 1 < all.length && all[i + 1].trim() && !/^\s*(#{1,6}\s|```|>|\||[-*+]\s|\d+[.)]\s)/.test(all[i + 1])) p.push(all[++i]); out.append(inline(el("p"), p.join(" "))); }
  }
  view.append(out);
}
