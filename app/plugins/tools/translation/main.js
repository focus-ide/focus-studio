// Localization checker for JSON, PO, RESX, CSV, and Markdown: missing keys, placeholders, unit-aware numbers, plurals, untranslated strings, names, glossary, and expansion.

import { plainText } from "../_lib/text.js";

const extOf = (p) => { const i = p.lastIndexOf("."); return i < 0 ? "" : p.slice(i).toLowerCase(); };
const baseOf = (p) => p.replace(/^.*[\\/]/, "");

const unescapeXml = (s) => s
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, "&");

// ---------- Format parsers ----------

function formatJsonPath(parts) {
  return parts.map((p) => (typeof p === "number" ? `[${p}]` : p.includes(".") ? `[${JSON.stringify(p)}]` : p)).join(".").replace(/\.\[/g, "[");
}

function flattenJson(obj, parts = [], out = new Map()) {
  if (typeof obj === "string") {
    out.set(parts.length ? formatJsonPath(parts) : "root", obj);
    return out;
  }
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => flattenJson(v, [...parts, i], out));
    return out;
  }
  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (v === null || v === undefined) continue;
      flattenJson(v, [...parts, k], out);
    }
  }
  return out;
}

function parseJson(text) {
  const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  if (!parsed || typeof parsed !== "object") throw new Error("JSON must be an object or array");
  return { entries: flattenJson(parsed), lang: null };
}

function unquotePo(s) {
  return s.replace(/\\([nrt"\\])/g, (_, c) => (c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c));
}

function parsePo(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const items = [];
  let cur = null, activeField = null, activeIdx = null;
  const flush = () => {
    if (cur && (cur.msgid !== null)) items.push(cur);
    cur = null; activeField = null; activeIdx = null;
  };
  const ensure = () => {
    if (!cur) cur = { msgctxt: "", msgid: null, msgidPlural: null, msgstr: "", plurals: new Map(), fuzzy: false, line: 1 };
  };
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) { flush(); return; }
    if (line.startsWith("#")) {
      ensure();
      if (line.startsWith("#,") && /\bfuzzy\b/.test(line)) cur.fuzzy = true;
      return;
    }
    const mCtx = /^msgctxt\s+"(.*)"$/.exec(line);
    const mId = /^msgid\s+"(.*)"$/.exec(line);
    const mPl = /^msgid_plural\s+"(.*)"$/.exec(line);
    const mStr = /^msgstr\s+"(.*)"$/.exec(line);
    const mStrN = /^msgstr\[(\d+)\]\s+"(.*)"$/.exec(line);
    const mCont = /^"(.*)"$/.exec(line);
    if (mCtx) { ensure(); cur.msgctxt = unquotePo(mCtx[1]); activeField = "msgctxt"; }
    else if (mId) { if (cur && cur.msgid !== null) flush(); ensure(); cur.line = idx + 1; cur.msgid = unquotePo(mId[1]); activeField = "msgid"; }
    else if (mPl) { ensure(); cur.msgidPlural = unquotePo(mPl[1]); activeField = "msgidPlural"; }
    else if (mStr) { ensure(); cur.msgstr = unquotePo(mStr[1]); activeField = "msgstr"; }
    else if (mStrN) { ensure(); activeIdx = Number(mStrN[1]); cur.plurals.set(activeIdx, unquotePo(mStrN[2])); activeField = "plural"; }
    else if (mCont && cur && activeField) {
      const part = unquotePo(mCont[1]);
      if (activeField === "plural") cur.plurals.set(activeIdx, (cur.plurals.get(activeIdx) ?? "") + part);
      else cur[activeField] += part;
    }
  });
  flush();

  // Extract header Language: and Plural-Forms: nplurals=N if present
  let lang = null, nplurals = null;
  const header = items.find((x) => x.msgid === "");
  if (header) {
    const mLang = /^Language:\s*([a-zA-Z_-]+)/m.exec(header.msgstr);
    if (mLang) lang = mLang[1].toLowerCase();
    const mNp = /^Plural-Forms:[^\n]*\bnplurals\s*=\s*(\d+)/m.exec(header.msgstr);
    if (mNp) nplurals = Number(mNp[1]);
  }
  const list = items.filter((x) => x.msgid !== "").map((x) => ({
    key: x.msgctxt ? `${x.msgctxt}::${x.msgid}` : x.msgid,
    src: x.msgid,
    srcPlural: x.msgidPlural,
    dst: x.msgidPlural !== null ? (x.plurals.get(0) ?? "") : x.msgstr,
    plurals: x.plurals,
    fuzzy: x.fuzzy,
    line: x.line,
  }));
  return { list, lang, nplurals };
}

function parseResx(text) {
  const entries = new Map();
  for (const m of text.matchAll(/<data\b([^>]*)>([\s\S]*?)<\/data>/g)) {
    const attrs = m[1], body = m[2];
    // Skip non-string resources (type/mimetype attributes pointing to binary/file refs)
    if (/\b(?:type|mimetype)=/i.test(attrs)) continue;
    const name = /\bname="([^"]+)"/.exec(attrs)?.[1];
    const val = /<value\b[^>]*>([\s\S]*?)<\/value>/.exec(body)?.[1];
    if (name !== undefined && val !== undefined) entries.set(unescapeXml(name), unescapeXml(val));
  }
  return { entries, lang: null };
}

function parseCsvRows(rawText, forceTab = false) {
  const text = rawText.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const delim = forceTab ? "\t" : (firstLine.split(";").length > firstLine.split(",").length ? ";" : ",");
  const rows = [];
  let row = [], cell = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) { row.push(cell); if (row.some((v) => v !== "")) rows.push(row); }
  return rows;
}

function parseCsv(text) {
  const rows = parseCsvRows(text, false);
  const entries = new Map();
  if (!rows.length) return { entries, lang: null };
  const start = /^(?:key|id|name|msgid|term)$/i.test(rows[0][0].trim()) ? 1 : 0;
  for (let i = start; i < rows.length; i++) {
    const k = rows[i][0]?.trim();
    if (k) entries.set(k, rows[i][1] ?? "");
  }
  return { entries, lang: null };
}

function parseMarkdown(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const entries = new Map();
  let inFence = false, secIdx = 0, buf = [];
  const flush = () => {
    const body = buf.join("\n").trim();
    if (body) entries.set(`section_${secIdx}`, body);
    buf = [];
  };
  for (const line of lines) {
    if (/^```/.test(line.trim())) { inFence = !inFence; buf.push(line); continue; }
    if (!inFence && /^#{1,6}\s+/.test(line)) {
      flush();
      secIdx++;
      entries.set(`heading_${secIdx}`, line.replace(/^#{1,6}\s+/, "").trim());
      continue;
    }
    buf.push(line);
  }
  flush();
  return { entries, lang: null };
}

function parseKeyedFile(text, ext) {
  if (ext === ".json") return parseJson(text);
  if (ext === ".resx") return parseResx(text);
  if (ext === ".csv") return parseCsv(text);
  if (ext === ".md") return parseMarkdown(text);
  if (ext === ".po" || ext === ".pot") {
    const po = parsePo(text);
    const entries = new Map();
    for (const item of po.list) entries.set(item.key, item.dst);
    return { entries, lang: po.lang, nplurals: po.nplurals, poList: po.list };
  }
  throw new Error(`unsupported format "${ext}"`);
}

/** Count structural Markdown elements (list items, fenced code blocks, Markdown links) in a section. */
function mdStructure(text) {
  const lines = text.split(/\r?\n/);
  let inFence = false, fences = 0, listItems = 0, links = 0;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (/^```/.test(trimmed)) {
      if (!inFence) fences++;
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^\s*(?:[-*+]|\d+[.)])\s+\S/.test(raw)) listItems++;
    for (const _ of raw.matchAll(/\[[^\]]+\]\([^)]+\)/g)) links++;
  }
  return { listItems, fences, links };
}

// ---------- Linguistic & structural extractors ----------

/** Find top-level balanced ICU plural/select blocks {var, plural|select|selectordinal, ...}. */
function findIcuBlocks(str) {
  const blocks = [];
  const headRe = /\{([a-zA-Z0-9_]+)\s*,\s*(plural|select|selectordinal)\s*,/g;
  let m;
  while ((m = headRe.exec(str))) {
    let depth = 1, i = m.index + m[0].length;
    while (i < str.length && depth > 0) {
      if (str[i] === "'") { i++; while (i < str.length && str[i] !== "'") i++; }
      else if (str[i] === "{") depth++;
      else if (str[i] === "}") depth--;
      i++;
    }
    if (depth === 0) {
      blocks.push({ start: m.index, end: i, varName: m[1], kind: m[2], body: str.slice(m.index + m[0].length, i - 1) });
      headRe.lastIndex = i;
    }
  }
  return blocks;
}

/** Extract placeholders: named tokens, positional/reordered printf slots (%s/%2$s unified by slot index), and HTML/XML tag nesting. */
function extractPlaceholders(str) {
  const named = [], printfSlots = [], tagStack = [];
  let badNesting = false;

  // Replace ONLY balanced ICU blocks individually so tokens between two ICU blocks are preserved
  const icu = findIcuBlocks(str);
  let cleaned = "", cursor = 0;
  for (const b of icu) {
    cleaned += str.slice(cursor, b.start);
    named.push(`{${b.varName}}`);
    cursor = b.end;
  }
  cleaned += str.slice(cursor);

  for (const m of cleaned.matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g)) named.push(`{{${m[1]}}}`);
  const noMustache = cleaned.replace(/\{\{\s*[a-zA-Z0-9_.-]+\s*\}\}/g, " ");
  for (const m of noMustache.matchAll(/\{([a-zA-Z0-9_.-]+(?::[^}]+)?)\}/g)) named.push(`{${m[1]}}`);

  // Strip escaped literal %% before scanning printf specifiers; disallow space flag so "50% on" / "100% done" are never misread
  const noEscPct = noMustache.replace(/%%/g, " ");
  let autoIdx = 0;
  for (const m of noEscPct.matchAll(/%(?:(\d+)\$)?([-+#0]*(?:\d+)?(?:\.\d+)?[diuoxXfFeEgGaAcspn])/g)) {
    const slot = m[1] ? Number(m[1]) : ++autoIdx;
    printfSlots.push(`%${slot}$${m[2]}`);
  }

  const tags = [];
  for (const m of noMustache.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:\s+[^>]*)?(\/?)>/g)) {
    const close = m[1] === "/", name = m[2].toLowerCase(), selfClose = m[3] === "/";
    tags.push(close ? `</${name}>` : selfClose ? `<${name}/>` : `<${name}>`);
    if (!selfClose && !["br", "hr", "img", "input"].includes(name)) {
      if (!close) tagStack.push(name);
      else if (tagStack.length && tagStack[tagStack.length - 1] === name) tagStack.pop();
      else badNesting = true;
    }
  }
  if (tagStack.length) badNesting = true;

  named.sort();
  printfSlots.sort();
  tags.sort();
  const signature = `N:${named.join(",")}|P:${printfSlots.join(",")}|T:${tags.join(",")}|B:${badNesting ? "bad" : "ok"}`;
  const display = [...named, ...printfSlots, ...tags, ...(badNesting ? ["[mismatched tags]"] : [])];
  return { signature, display, badNesting };
}

// Physical unit conversion table to canonical SI/base units (so "1.5 m" == "150 cm" == "1500 mm")
const UNIT_TABLE = {
  // Length -> metres
  mm: ["len", 1e-3], "мм": ["len", 1e-3],
  cm: ["len", 1e-2], "см": ["len", 1e-2],
  m: ["len", 1], "м": ["len", 1],
  km: ["len", 1e3], "км": ["len", 1e3],
  // Mass -> grams
  mg: ["mass", 1e-3], "мг": ["mass", 1e-3],
  g: ["mass", 1], "г": ["mass", 1], "гр": ["mass", 1],
  kg: ["mass", 1e3], "кг": ["mass", 1e3],
  // Volume -> litres
  ml: ["vol", 1e-3], "мл": ["vol", 1e-3],
  l: ["vol", 1], "л": ["vol", 1],
  // Time -> seconds
  ms: ["time", 1e-3], "мс": ["time", 1e-3],
  s: ["time", 1], sec: ["time", 1], "с": ["time", 1], "сек": ["time", 1],
  min: ["time", 60], "мин": ["time", 60],
  h: ["time", 3600], hr: ["time", 3600], "ч": ["time", 3600],
  // Data -> bytes (binary/decimal normalized cleanly via powers of 1024 for matching KB/MB/GB)
  kb: ["data", 1024], "кб": ["data", 1024],
  mb: ["data", 1024 ** 2], "мб": ["data", 1024 ** 2],
  gb: ["data", 1024 ** 3], "гб": ["data", 1024 ** 3],
  // Percent
  "%": ["pct", 1],
};

const COMMA_DECIMAL_LANGS = new Set([
  "ru", "uk", "be", "pl", "cs", "sk", "de", "fr", "es", "it", "pt", "nl", "sv", "da", "no", "nb", "nn", "fi", "tr", "vi", "sr", "hr", "bs", "sl", "hu", "el", "ro", "lt", "lv", "bg",
]);

function isCommaDecimalLang(lang) {
  const code = String(lang || "").toLowerCase().split(/[-_]/)[0];
  return COMMA_DECIMAL_LANGS.has(code);
}

function parseLocaleNumber(raw, lang) {
  const s = raw.replace(/[\u00A0\u202F ]/g, "").replace(/\u2212/g, "-");
  const sign = s.startsWith("-") ? -1 : 1;
  const body = s.replace(/^[+-]/, "");
  const commaDec = isCommaDecimalLang(lang);
  if (commaDec) {
    // In comma-decimal locales (ru, de, fr...), "1,500" is 1.5, while "1.500" or "1.500,25" uses dot for thousands
    if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(body)) return sign * Number(body.replace(/\./g, "").replace(",", "."));
    if (/^\d+,\d+$/.test(body)) return sign * Number(body.replace(",", "."));
    if (/^[1-9]\d{0,2}(?:,\d{3})+\.\d+$/.test(body)) return sign * Number(body.replace(/,/g, ""));
    return sign * Number(body.replace(",", "."));
  }
  // In dot-decimal locales (en, ja, zh...), "1,500" is 1500, while "1.500" is 1.5
  if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(body)) return sign * Number(body.replace(/,/g, ""));
  if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(body)) return sign * Number(body.replace(/\./g, "").replace(",", "."));
  if (/^\d+\.\d+$/.test(body)) return sign * Number(body);
  return sign * Number(body.replace(",", "."));
}

const NUMBER_WORDS = new Map([
  ["zero", 0], ["one", 1], ["two", 2], ["three", 3], ["four", 4], ["five", 5], ["six", 6], ["seven", 7], ["eight", 8], ["nine", 9], ["ten", 10],
  ["eleven", 11], ["twelve", 12], ["thirteen", 13], ["fourteen", 14], ["fifteen", 15], ["sixteen", 16], ["seventeen", 17], ["eighteen", 18], ["nineteen", 19], ["twenty", 20],
  ["ноль", 0], ["нуль", 0], ["один", 1], ["одна", 1], ["одно", 1], ["одну", 1], ["одного", 1], ["два", 2], ["две", 2], ["двух", 2], ["три", 3], ["трёх", 3], ["трех", 3],
  ["четыре", 4], ["четырёх", 4], ["четырех", 4], ["пять", 5], ["пяти", 5], ["шесть", 6], ["шести", 6], ["семь", 7], ["семи", 7], ["восемь", 8], ["восьми", 8],
  ["девять", 9], ["девяти", 9], ["десять", 10], ["десяти", 10], ["одиннадцать", 11], ["двенадцать", 12], ["тринадцать", 13], ["четырнадцать", 14],
  ["пятнадцать", 15], ["шестнадцать", 16], ["семнадцать", 17], ["восемнадцать", 18], ["девятнадцать", 19], ["двадцать", 20],
]);

function extractNumberWords(str) {
  const out = [];
  for (const m of str.toLowerCase().matchAll(/\p{L}+/gu)) {  // (\b knows only Latin letters)
    const v = NUMBER_WORDS.get(m[0]);
    if (v !== undefined) out.push({ dim: "num", val: v, raw: m[0] });
  }
  return out;
}

/** Extract canonical signed numbers, dates, clock times, and compound/unit quantities from text (locale-aware). */
function extractQuantities(str, lang = "") {
  let clean = str
    .replace(/`[^`]*`/g, " ")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\{[^}]*\}/g, " ")
    .replace(/%%/g, " ")
    .replace(/%(?:\d+\$)?[-+#0]*(?:\d+)?(?:\.\d+)?[diuoxXfFeEgGaAcspn]/g, " ")
    .replace(/https?:\/\/\S+/g, " ");

  const items = [];
  const mask = (s, start, len) => s.slice(0, start) + " ".repeat(len) + s.slice(start + len);

  // 1. Dates: ISO YYYY-MM-DD, EU/RU DD.MM.YYYY, US/slash MM/DD/YYYY (or DD/MM/YYYY if first > 12)
  for (const m of [...clean.matchAll(/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g)]) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      items.push({ dim: "date", val: y * 10000 + mo * 100 + d, raw: m[0], start: m.index, end: m.index + m[0].length });
      clean = mask(clean, m.index, m[0].length);
    }
  }
  for (const m of [...clean.matchAll(/(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/g)]) {
    const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      items.push({ dim: "date", val: y * 10000 + mo * 100 + d, raw: m[0], start: m.index, end: m.index + m[0].length });
      clean = mask(clean, m.index, m[0].length);
    }
  }
  for (const m of [...clean.matchAll(/(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/g)]) {
    const a = Number(m[1]), b = Number(m[2]), y = Number(m[3]);
    const [mo, d] = a > 12 ? [b, a] : b > 12 ? [a, b] : isCommaDecimalLang(lang) ? [b, a] : [a, b];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      items.push({ dim: "date", val: y * 10000 + mo * 100 + d, raw: m[0], start: m.index, end: m.index + m[0].length });
      clean = mask(clean, m.index, m[0].length);
    }
  }

  // 2. Clock times: 3:30 PM, 9:05 AM, 15:30
  for (const m of [...clean.matchAll(/(?<!\d)(\d{1,2}):(\d{2})(?:\s*(AM|PM))?(?![\d:])/gi)]) {
    let h = Number(m[1]), mi = Number(m[2]);
    const ap = m[3]?.toUpperCase();
    if (mi > 59 || (ap ? (h < 1 || h > 12) : h > 23)) continue;
    if (ap === "PM" && h < 12) h += 12;
    if (ap === "AM" && h === 12) h = 0;
    items.push({ dim: "clock", val: h * 60 + mi, raw: m[0].trim(), start: m.index, end: m.index + m[0].length });
    clean = mask(clean, m.index, m[0].length);
  }

  // 3. Signed numbers & unit quantities (ignoring "г." after 4-digit year 1800..2200)
  const rawTokens = [];
  const re = /(?<![\p{L}\d_.])((?:(?<![\p{L}\d])[-\u2212])?(?:\d+(?:[\u00A0\u202F ,.]\d{3})*(?:[.,]\d+)?|\d+(?:[.,]\d+)?))(?:[\u00A0\u202F ]?(%|mm|cm|km|mg|kg|ml|ms|sec|min|hr|kb|mb|gb|m|g|l|s|h|мм|см|км|мг|кг|мл|мс|сек|мин|кб|мб|гб|гр|м|г|л|с|ч)(?![\p{L}\d]))?/giu;
  for (const m of clean.matchAll(re)) {
    const val = parseLocaleNumber(m[1], lang);
    if (!Number.isFinite(val)) continue;
    let rawUnit = m[2]?.toLowerCase() ?? "";
    // Russian "в 2026 г." (year abbreviation) must not be treated as 2026 grams
    if (rawUnit === "г" && Number.isInteger(val) && val >= 1800 && val <= 2200) {
      rawUnit = "";
    }
    const spec = rawUnit ? UNIT_TABLE[rawUnit] : null;
    if (spec) {
      const base = Number((val * spec[1]).toPrecision(9));
      rawTokens.push({ dim: spec[0], val: base, raw: m[0].trim(), start: m.index, end: m.index + m[0].length });
    } else {
      rawTokens.push({ dim: "num", val: Number(val.toPrecision(9)), raw: m[1].trim(), start: m.index, end: m.index + m[1].length });
    }
  }

  // Merge adjacent compound quantities of the same physical dimension (e.g. "1 ч 30 мин" -> 5400 s, "1 m 50 cm" -> 1.5 m)
  for (let i = 0; i < rawTokens.length; i++) {
    const cur = { ...rawTokens[i] };
    while (i + 1 < rawTokens.length && cur.dim !== "num" && cur.dim !== "pct" && rawTokens[i + 1].dim === cur.dim) {
      const between = clean.slice(cur.end, rawTokens[i + 1].start).trim().toLowerCase();
      if (between === "" || between === "и" || between === "and" || between === "&" || between === "+") {
        cur.val = Number((cur.val + rawTokens[i + 1].val).toPrecision(9));
        cur.raw = `${cur.raw} ${rawTokens[i + 1].raw}`;
        cur.end = rawTokens[i + 1].end;
        i++;
      } else {
        break;
      }
    }
    items.push(cur);
  }

  return items.sort((a, b) => a.dim.localeCompare(b.dim) || a.val - b.val);
}

function quantitiesMatch(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].dim !== b[i].dim) return false;
    const tol = Math.max(1e-6, Math.abs(a[i].val) * 1e-4);
    if (Math.abs(a[i].val - b[i].val) > tol) return false;
  }
  return true;
}

/** Expected CLDR plural form counts (PO nplurals) and ICU categories (always including "other") by language prefix; returns null for unknown languages. */
function pluralSpec(lang) {
  const code = String(lang || "").toLowerCase().split(/[-_]/)[0];
  if (!code) return null;
  if (["ja", "zh", "ko", "vi", "th", "id", "tr"].includes(code)) return { count: 1, icu: ["other"] };
  if (["en", "de", "nl", "sv", "da", "no", "nb", "nn", "fi", "es", "it", "pt", "fr", "el", "he", "hu"].includes(code)) return { count: 2, icu: ["one", "other"] };
  if (["ru", "uk", "be", "pl"].includes(code)) return { count: 3, icu: ["one", "few", "many", "other"] };
  if (["sr", "hr", "bs", "cs", "sk"].includes(code)) return { count: 3, icu: ["one", "few", "other"] };
  if (["sl"].includes(code)) return { count: 4, icu: ["one", "two", "few", "other"] };
  if (["ar"].includes(code)) return { count: 6, icu: ["zero", "one", "two", "few", "many", "other"] };
  return null;
}

function detectLangFromFilename(path) {
  const name = baseOf(path).replace(/\.[^.]+$/, "");
  const m = /(?:^|[._-])([a-z]{2})(?:$|[._-])/i.exec(name);
  return m ? m[1].toLowerCase() : "";
}

/** Extract protected tokens from source: inline `code` (outside fenced blocks), URLs, and explicit set.keep names present in source. */
function extractProtected(src, keepList) {
  const tokens = [];
  const noFences = src.replace(/```[\s\S]*?```/g, " ");
  for (const m of noFences.matchAll(/`([^`\n]+)`/g)) tokens.push(m[0]);
  for (const m of noFences.matchAll(/https?:\/\/[^\s)>"']+/g)) tokens.push(m[0]);
  for (const name of keepList) {
    if (!name) continue;
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![\\p{L}\\d_])${esc}(?![\\p{L}\\d_])`, "u");
    if (re.test(src)) tokens.push(name);
  }
  return [...new Set(tokens)];
}

/** Load glossary from optional file + set.terms into Map<sourceTerm, string[]>. */
async function loadGlossary(job) {
  const map = new Map();
  const add = (term, vals) => {
    const k = String(term ?? "").trim();
    if (!k) return;
    const list = (Array.isArray(vals) ? vals : [vals]).map((v) => String(v ?? "").trim()).filter(Boolean);
    if (list.length) map.set(k, list);
  };
  for (const [k, v] of Object.entries(job.set.terms ?? {})) add(k, v);
  const gPath = job.files.glossary?.[0];
  if (gPath) {
    const ext = extOf(gPath), text = await plainText(job.io, gPath);
    if (ext === ".json") {
      const obj = JSON.parse(text.replace(/^\uFEFF/, ""));
      for (const [k, v] of Object.entries(obj)) add(k, v);
    } else {
      const rows = parseCsvRows(text, ext === ".tsv");
      const start = rows.length && /^(?:source|term|en|original)$/i.test(rows[0][0].trim()) ? 1 : 0;
      for (let i = start; i < rows.length; i++) {
        const term = rows[i][0]?.trim(), targets = rows[i][1]?.split("|").map((s) => s.trim()).filter(Boolean);
        if (term && targets?.length) add(term, targets);
      }
    }
  }
  return map;
}

export async function run(job) {
  const allChecks = ["missing", "placeholders", "numbers", "plurals", "untranslated", "names", "glossary", "length"];
  const srcPath = job.files.source[0], dstPath = job.files.target?.[0];
  const srcExt = extOf(srcPath), dstExt = dstPath ? extOf(dstPath) : null;

  if (!dstPath && srcExt !== ".po") {
    throw new Error("provide both source and target files (single-file mode is only supported for .po)");
  }

  let pairs = [], extraKeys = [], detectedLang = "", poNplurals = null;
  const sourceLang = detectLangFromFilename(srcPath) || "en";
  try {
    if (srcExt === ".po" && !dstPath) {
      const po = parsePo(await plainText(job.io, srcPath));
      detectedLang = po.lang || detectLangFromFilename(srcPath);
      poNplurals = po.nplurals;
      pairs = po.list;
    } else if ((srcExt === ".pot" || srcExt === ".po") && dstExt === ".po") {
      // Pair .pot/.po source with .po target preserving empty msgstr, msgstr[1..], and fuzzy flags
      const srcPo = parsePo(await plainText(job.io, srcPath));
      const dstPo = parsePo(await plainText(job.io, dstPath));
      detectedLang = dstPo.lang || detectLangFromFilename(dstPath);
      poNplurals = dstPo.nplurals;
      const dstMap = new Map(dstPo.list.map((item) => [item.key, item]));
      const srcKeys = new Set();
      for (const sItem of srcPo.list) {
        srcKeys.add(sItem.key);
        const dItem = dstMap.get(sItem.key);
        pairs.push({
          key: sItem.key,
          src: sItem.src,
          srcPlural: sItem.srcPlural ?? dItem?.srcPlural ?? null,
          dst: dItem ? dItem.dst : null,
          plurals: dItem ? dItem.plurals : new Map(),
          fuzzy: dItem ? dItem.fuzzy : false,
        });
      }
      for (const dItem of dstPo.list) {
        if (!srcKeys.has(dItem.key)) extraKeys.push(dItem.key);
      }
    } else {
      const srcParsed = parseKeyedFile(await plainText(job.io, srcPath), srcExt);
      const dstParsed = parseKeyedFile(await plainText(job.io, dstPath), dstExt);
      detectedLang = dstParsed.lang || detectLangFromFilename(dstPath);
      poNplurals = dstParsed.nplurals ?? null;
      for (const [key, src] of srcParsed.entries) {
        const has = dstParsed.entries.has(key);
        pairs.push({ key, src, srcPlural: null, dst: has ? dstParsed.entries.get(key) : null, plurals: new Map(), fuzzy: false });
      }
      for (const key of dstParsed.entries.keys()) {
        if (!srcParsed.entries.has(key)) extraKeys.push(key);
      }
    }
  } catch (e) {
    for (const id of allChecks) job.unchecked(id, e.why ?? "unreadable");
    return;
  }

  if (!pairs.length) {
    for (const id of allChecks) job.unchecked(id, "empty-source");
    return;
  }

  job.fact("fact.entries", undefined, undefined, { count: pairs.length, format: srcExt.slice(1).toUpperCase() });
  if (extraKeys.length) {
    job.fact("fact.extra", undefined, undefined, { count: extraKeys.length, sample: extraKeys.slice(0, 5).join(", ") });
  }

  const targetLang = String(job.set.targetLang || detectedLang || "").trim();
  const pSpec = pluralSpec(targetLang);
  const poExpectedCount = poNplurals ?? pSpec?.count ?? null;

  // Only load glossary when check is enabled so corrupt glossary files do not break runs with glossary: false
  let glossary = new Map();
  if (job.on("glossary")) {
    try {
      glossary = await loadGlossary(job);
      if (!glossary.size) job.unchecked("glossary", "no-glossary");
    } catch {
      job.unchecked("glossary", "unreadable-glossary");
    }
  }

  const hasPoPlurals = pairs.some((p) => p.srcPlural !== null);
  const hasIcuPlurals = pairs.some((p) => /\{[a-zA-Z0-9_]+\s*,\s*plural\s*,/.test(p.src));
  if (job.on("plurals")) {
    if ((hasPoPlurals && poExpectedCount === null) || (hasIcuPlurals && !pSpec)) {
      job.unchecked("plurals", targetLang ? "unknown-plural-lang" : "no-target-lang");
    }
  }

  const keepList = job.set.keep ?? [];
  const keepSet = new Set(keepList.map((s) => s.trim().toLowerCase()));
  const isMdPair = srcExt === ".md" && dstExt === ".md";

  for (const item of pairs) {
    const { key, src, dst, srcPlural, plurals, fuzzy } = item;
    if (srcPlural === null && !String(src).trim()) continue;  // nothing there to be translated
    const isEmpty = dst === null || dst === undefined || (srcPlural === null && String(dst).trim() === "");

    // 1. Missing / fuzzy / Markdown structural loss
    if (isEmpty) {
      if (job.on("missing")) job.find("missing", { vars: { key }, where: { key }, place: key, key });
      continue;
    }
    if (fuzzy && job.on("missing")) {
      job.find("missing", { say: "missing.fuzzy", vars: { key }, where: { key, fuzzy: true }, place: key, key: `${key} · fuzzy` });
    }
    if (isMdPair && job.on("missing")) {
      const sSt = mdStructure(src), dSt = mdStructure(String(dst));
      if (sSt.listItems !== dSt.listItems || sSt.fences !== dSt.fences || sSt.links !== dSt.links) {
        const fmt = (o) => `lists:${o.listItems}, code:${o.fences}, links:${o.links}`;
        job.find("missing", {
          say: "missing.structure",
          vars: { key, src: fmt(sSt), dst: fmt(dSt) },
          where: { key, source: sSt, target: dSt },
          key: `${key} · structure`,
          place: key,
        });
      }
    }

    // Collect all target text variants to check (single string or all PO plural forms)
    const dstVariants = srcPlural !== null ? [...plurals.values()] : [String(dst)];
    const dstJoined = dstVariants.join(" ");

    // 2. Plurals (PO msgstr[n] via Plural-Forms or CLDR, & ICU MessageFormat requiring "other")
    if (job.on("plurals")) {
      if (srcPlural !== null && poExpectedCount !== null) {
        const missingSlots = [];
        for (let i = 0; i < poExpectedCount; i++) {
          if (!plurals.has(i) || !String(plurals.get(i)).trim()) missingSlots.push(i);
        }
        if (missingSlots.length) {
          job.find("plurals", {
            say: "plurals.count",
            vars: { key, count: poExpectedCount, lang: targetLang || "PO", missing: missingSlots.map((i) => `msgstr[${i}]`).join(", ") },
            where: { key, lang: targetLang, missingSlots },
            place: key, key,
          });
        }
      }
      if (pSpec) {
        const srcPlurals = findIcuBlocks(src).filter((b) => b.kind === "plural");
        if (srcPlurals.length) {
          const dstPlurals = findIcuBlocks(dstJoined).filter((b) => b.kind === "plural");
          if (dstPlurals.length < srcPlurals.length) {
            job.find("plurals", {
              say: "plurals.blocks",
              vars: { key, count: srcPlurals.length, found: dstPlurals.length },
              where: { key, lang: targetLang, expected: srcPlurals.length, found: dstPlurals.length },
              place: key, key,
            });
          } else {
            for (const block of dstPlurals) {
              const missingCats = pSpec.icu.filter((cat) => !new RegExp(`\\b${cat}\\s*\\{`).test(block.body));
              if (missingCats.length) {
                job.find("plurals", {
                  say: "plurals.forms",
                  vars: { key, name: block.varName, lang: targetLang, missing: missingCats.join(", ") },
                  where: { key, lang: targetLang, varName: block.varName, missingCategories: missingCats },
                  key: `${key} · ${block.varName}`,
                  place: key,
                });
              }
            }
          }
        }
      }
    }

    // 3. Placeholders
    if (job.on("placeholders")) {
      const srcPh = extractPlaceholders(srcPlural ?? src);
      for (const variant of dstVariants) {
        if (!String(variant).trim()) continue;
        const dstPh = extractPlaceholders(variant);
        if (srcPh.signature !== dstPh.signature || dstPh.badNesting) {
          job.find("placeholders", {
            vars: { key, src: srcPh.display.join(", ") || "-", dst: dstPh.display.join(", ") || "-" },
            where: { key, source: srcPh.display, target: dstPh.display },
            place: key, key,
          });
          break;
        }
      }
    }

    // 4. Unit-aware numbers, dates, times, compound units, locale decimals, and word-number look detection
    if (job.on("numbers")) {
      const srcQ = extractQuantities(src, sourceLang);
      const dstQ = extractQuantities(String(dst), targetLang);
      if (!quantitiesMatch(srcQ, dstQ)) {
        const dstWords = extractNumberWords(String(dst));
        const srcWords = extractNumberWords(src);
        const dstPlus = [...dstQ, ...dstWords].sort((a, b) => a.dim.localeCompare(b.dim) || a.val - b.val);
        const srcPlus = [...srcQ, ...srcWords].sort((a, b) => a.dim.localeCompare(b.dim) || a.val - b.val);
        if (quantitiesMatch(srcQ, dstPlus) || quantitiesMatch(srcPlus, dstQ)) {
          job.find("numbers", {
            as: "look",
            say: "numbers.words",
            vars: { key, src: srcQ.map((q) => q.raw).join(", ") || "-", dst: (dstQ.length ? dstQ : dstWords).map((q) => q.raw).join(", ") || "-" },
            where: { key, source: srcQ, target: dstPlus },
            place: key, key,
          });
        } else {
          job.find("numbers", {
            vars: { key, src: srcQ.map((q) => q.raw).join(", ") || "-", dst: dstQ.map((q) => q.raw).join(", ") || "-" },
            where: { key, source: srcQ, target: dstQ },
            place: key, key,
          });
        }
      }
    }

    // 5. Untranslated
    if (job.on("untranslated")) {
      const minLetters = job.of("untranslated").minLetters;
      const srcTrim = src.trim(), dstTrim = String(dst).trim();
      const letters = (srcTrim.replace(/\{[^}]*\}|`[^`]*`|https?:\/\/\S+/g, "").match(/\p{L}/gu) ?? []).length;
      if (srcTrim === dstTrim && letters >= minLetters && !keepSet.has(srcTrim.toLowerCase())) {
        job.find("untranslated", {
          vars: { key, text: srcTrim.slice(0, 60) },
          where: { key },
          place: key, key,
        });
      }
    }

    // 6. Protected names, inline code and URLs
    if (job.on("names")) {
      for (const tok of extractProtected(src, keepList)) {
        if (!dstJoined.includes(tok)) {
          job.find("names", {
            vars: { key, token: tok },
            where: { key, token: tok },
            key: `${key} · ${tok}`,
            place: key,
          });
        }
      }
    }

    // 7. Glossary
    if (job.on("glossary") && glossary.size) {
      const dstLower = dstJoined.toLowerCase();
      for (const [term, allowed] of glossary) {
        const esc = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(`(?<![\\p{L}\\d_])${esc}(?![\\p{L}\\d_])`, "iu");
        if (!re.test(src)) continue;
        const ok = allowed.some((a) => dstLower.includes(a.toLowerCase()));
        if (!ok) {
          job.find("glossary", {
            vars: { key, term, expected: allowed.map((a) => `"${a}"`).join(" / ") },
            where: { key, term, expected: allowed },
            key: `${key} · ${term}`,
            place: key,
          });
        }
      }
    }

    // 8. Length expansion
    if (job.on("length")) {
      const { maxRatio, minLen } = job.of("length");
      const sLen = src.trim().length, dLen = String(dst).trim().length;
      if (sLen >= minLen && dLen / sLen > maxRatio) {
        const ratio = Number((dLen / sLen).toFixed(2));
        job.find("length", {
          vars: { key, ratio, dstLen: dLen, srcLen: sLen },
          measured: ratio,
          limit: maxRatio,
          unit: "×",
          where: { key, sourceLen: sLen, targetLen: dLen },
          place: key, key,
        });
      }
    }
  }
}
