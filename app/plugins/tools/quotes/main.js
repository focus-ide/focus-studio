// Verify verbatim quotes, unit-aware numbers, and local file/line/anchor links against local source files, showing nearest passages beside mismatches.
import { plainText } from "../_lib/text.js";

const extOf = (p) => { const i = p.lastIndexOf("."); return i < 0 ? "" : p.slice(i).toLowerCase(); };
const baseOf = (p) => p.replace(/^.*[\\/]/, "");
const dirOf = (p) => p.replace(/[^\\/]*$/, "");
const normPath = (p) => {
  const parts = p.replace(/\\/g, "/").split("/");
  const out = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === ".." && out.length && out[out.length - 1] !== "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
};
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Split text into physical lines without counting a trailing final newline as an extra phantom line. */
const splitLines = (text) => {
  if (!text) return [];
  return text.replace(/\r?\n$/, "").split(/\r?\n/);
};

// ---------- Text, HTML & GitHub-slug helpers ----------

const collapseWs = (s) => s.replace(/\s+/g, " ").trim();
const wordsOf = (s) => (s.toLowerCase().replace(/ё/g, "е").match(/[\p{L}\p{N}]+/gu) ?? []);

const decodeEntities = (s) => s
  .replace(/&nbsp;/gi, " ")
  .replace(/&amp;/gi, "&")
  .replace(/&lt;/gi, "<")
  .replace(/&gt;/gi, ">")
  .replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&mdash;|&ndash;/gi, "-")
  .replace(/&hellip;/gi, "...");

const MARKUP_EXTS = new Set([".md", ".html", ".htm", ""]);

/** Clean markdown/HTML/comment syntax uniformly on one line. Strips HTML tags only for markup files (not C#/TS generics like List<int>) and replaces tags with space on both sides. */
function cleanQuoteLine(raw, stripMarkup = true, stripLinePrefix = true) {
  let s = stripMarkup ? decodeEntities(raw) : raw;
  // Strip line-start blockquote (> + space, never >5 ms) or code-comment prefixes (//, #, * )
  if (stripLinePrefix) {
    s = s.replace(/^\s*(?:>+\s+|\/\/+\s*|#+\s+|\*(?=\s)\s*)+/, "");
  }
  if (stripMarkup) {
    // Replace HTML tags with a single space uniformly so "Line one<br>line two" stays two words on both sides
    s = s.replace(/<\/?[a-zA-Z][^>]*>/g, " ");
    // Unwrap markdown links [text](url) -> text
    s = s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
    // Strip emphasis/code wrappers **x**, __x__, *x*, _x_, `x`
    s = s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1")
      .replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, "$1").replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, "$1")
      .replace(/`([^`\n]+)`/g, "$1");
  }
  s = s.replace(/\u00AD/g, "");
  return s;
}

/** Normalize a quote string identically to buildNormIndex (quotes, dashes, ellipsis, ё->е, soft hyphens, markdown/HTML). */
function normQuoteText(s, exactCase, stripMarkup = true) {
  // Join hyphenated line breaks ("пере-\nнос" -> "перенос")
  const joined = s.replace(/(\p{L})-\r?\n\s*(\p{L})/gu, "$1$2");
  const lines = joined.split(/\r?\n/).map((ln) => cleanQuoteLine(ln, stripMarkup, true));
  let t = collapseWs(lines.join(" "))
    .replace(/[«»“”„‟"‘’]/g, "'")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/ё/g, "е")
    .replace(/Ё/g, "Е");
  return exactCase ? t : t.toLowerCase();
}

/** Build normalized text + char-index->1-based-line map + paragraph-index map using the exact same normalization as normQuoteText. */
function buildNormIndex(text, exactCase, fileExt = ".md") {
  const stripMarkup = MARKUP_EXTS.has(fileExt);
  const rawLines = splitLines(text);
  let norm = "";
  const lineMap = [];
  const paraMap = [];
  let pendingSpace = false, paraId = 0;

  for (let li = 0; li < rawLines.length; li++) {
    const lineNum = li + 1;
    if (!rawLines[li].trim()) { paraId++; continue; }
    let cleaned = cleanQuoteLine(rawLines[li], stripMarkup, true);
    const nextCleaned = li + 1 < rawLines.length ? cleanQuoteLine(rawLines[li + 1], stripMarkup, true) : "";
    const hyphenJoin = /\p{L}-$/u.test(cleaned.trimEnd()) && /^\s*\p{L}/u.test(nextCleaned);
    if (hyphenJoin) cleaned = cleaned.trimEnd().slice(0, -1);

    for (let i = 0; i < cleaned.length; i++) {
      let ch = cleaned[i];
      if (/\s/.test(ch)) { if (norm.length > 0) pendingSpace = true; continue; }
      if (pendingSpace) { norm += " "; lineMap.push(lineNum); paraMap.push(paraId); pendingSpace = false; }
      if ("«»“”„‟\"‘’".includes(ch)) ch = "'";  // which marks a quote inside of a quote has is the typesetter's choice
      else if (ch === "\u2013" || ch === "\u2014") ch = "-";
      else if (ch === "\u2026") {
        for (let k = 0; k < 3; k++) { norm += "."; lineMap.push(lineNum); paraMap.push(paraId); }
        continue;
      } else if (ch === "ё") ch = "е";
      else if (ch === "Ё") ch = "Е";
      if (!exactCase) ch = ch.toLowerCase();
      norm += ch;
      lineMap.push(lineNum);
      paraMap.push(paraId);
    }
    if (!hyphenJoin && norm.length > 0) pendingSpace = true;
  }
  return { norm, lineMap, paraMap };
}

/** GitHub-accurate heading slug: keeps interior underscores (max_retries), strips emphasis (_Note_), preserves double hyphens (Install & run -> install--run). */
function slugify(s) {
  return s.toLowerCase().trim()
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(^|\s)_([^_]+)_(?=\s|$)/g, "$1$2")
    .replace(/[`*~]/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/ /g, "-");
}

/** Extract ATX headings (#), Setext headings (===/---), HTML id="...", and <a name="..."> anchors from a source file. */
function extractAnchors(text) {
  const anchors = [];
  const slugCounts = new Map();
  const lines = splitLines(text);
  let inFence = false;

  const pushHeading = (title, lineNum) => {
    const base = slugify(title);
    if (!base) return;
    const c = slugCounts.get(base) ?? 0;
    slugCounts.set(base, c + 1);
    anchors.push({ slug: c ? `${base}-${c}` : base, title, line: lineNum });
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx], line = raw.trim();
    if (/^```/.test(line)) { inFence = !inFence; continue; }
    if (!inFence) {
      const mh = /^#{1,6}\s+(.+?)(?:\s+#+\s*)?$/.exec(line);
      if (mh) {
        pushHeading(mh[1].trim(), idx + 1);
      } else if (idx > 0 && /^(?:={3,}|-{3,})$/.test(line) && lines[idx - 1].trim() && !/^[>\s*+-]/.test(lines[idx - 1])) {
        pushHeading(lines[idx - 1].trim(), idx);
      }
    }
    for (const mi of raw.matchAll(/\bid=["']([^"']+)["']/gi)) {
      anchors.push({ slug: mi[1].toLowerCase(), title: `#${mi[1]}`, line: idx + 1 });
    }
    for (const mn of raw.matchAll(/<a\b[^>]*\bname=["']([^"']+)["']/gi)) {
      anchors.push({ slug: mn[1].toLowerCase(), title: `#${mn[1]}`, line: idx + 1 });
    }
  }
  return anchors;
}

// ---------- CSV line splitter (RFC 4180, supports "," and ";") ----------

function splitCsvLine(line, delim) {
  const out = [];
  let cell = "", inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') { if (line[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === delim) { out.push(cell); cell = ""; }
    else cell += ch;
  }
  out.push(cell);
  return out;
}

// ---------- Unit-aware numbers, currencies & metric context ----------

const UNIT_TABLE = {
  mm: ["len", 1e-3], "мм": ["len", 1e-3], cm: ["len", 1e-2], "см": ["len", 1e-2], m: ["len", 1], "м": ["len", 1], km: ["len", 1e3], "км": ["len", 1e3],
  mg: ["mass", 1e-3], "мг": ["mass", 1e-3], g: ["mass", 1], "г": ["mass", 1], kg: ["mass", 1e3], "кг": ["mass", 1e3],
  ml: ["vol", 1e-3], "мл": ["vol", 1e-3], l: ["vol", 1], "л": ["vol", 1],
  ms: ["time", 1e-3], "мс": ["time", 1e-3], s: ["time", 1], sec: ["time", 1], "с": ["time", 1], "сек": ["time", 1], min: ["time", 60], "мин": ["time", 60], h: ["time", 3600], "ч": ["time", 3600],
  kb: ["data", 1024], "кб": ["data", 1024], mb: ["data", 1024 ** 2], "мб": ["data", 1024 ** 2], gb: ["data", 1024 ** 3], "гб": ["data", 1024 ** 3],
  hz: ["freq", 1], "гц": ["freq", 1], khz: ["freq", 1e3], "кгц": ["freq", 1e3], mhz: ["freq", 1e6], "мгц": ["freq", 1e6], ghz: ["freq", 1e9], "ггц": ["freq", 1e9],
  "%": ["pct", 1],
};

const CURRENCY_NORM = {
  "$": "USD", usd: "USD", "€": "EUR", eur: "EUR", "£": "GBP", gbp: "GBP", "₽": "RUB", rub: "RUB", "руб": "RUB", "¥": "JPY", jpy: "JPY",
};

/** "руб.", "рублей", "dollars" as the sign of the same money; undefined: not money. */
const currencyOf = (word) => CURRENCY_NORM[word] ?? (word.startsWith("рубл") ? "RUB" : /^(доллар|dollar)/.test(word) ? "USD" : /^(евро|euro)/.test(word) ? "EUR" : undefined);
/** 1.25M, $3B, 10K, written close to the number: how many noughts. A capital M is never metres; "4K" and "3B" alone are names, not numbers. */
const shortMag = (word, num, money) => (word === "M" ? 6 : word === "B" && (money || /[.,]/.test(num)) ? 9 : /^[Kk]$/.test(word) && (money || num.length > 1) ? 3 : 0);

const MAG_TABLE = {
  "тыс": 3, "тысяч": 3, "тысяча": 3, "тысячи": 3, "тысяче": 3, "тысячу": 3, "тысячей": 3,
  "млн": 6, "миллион": 6, "миллиона": 6, "миллионов": 6, "миллиону": 6, "миллионом": 6, "миллионе": 6, "миллионам": 6, "миллионами": 6, "миллионах": 6,
  "млрд": 9, "миллиард": 9, "миллиарда": 9, "миллиардов": 9, "миллиарду": 9, "миллиардом": 9, "миллиарде": 9, "миллиардам": 9, "миллиардами": 9, "миллиардах": 9,
  "трлн": 12, "триллион": 12, "триллиона": 12, "триллионов": 12, "триллиону": 12, "триллионом": 12, "триллионе": 12, "триллионам": 12, "триллионами": 12, "триллионах": 12,
  thousand: 3, thousands: 3, million: 6, millions: 6, mln: 6, mn: 6, billion: 9, billions: 9, bln: 9, bn: 9, trillion: 12, trillions: 12,
};

function scaleDecStr(decStr, exp10) {
  if (!exp10 || decStr === "0") return decStr;
  const sign = decStr.startsWith("-") ? "-" : "";
  const body = sign ? decStr.slice(1) : decStr;
  const dot = body.indexOf(".");
  const digits = (dot >= 0 ? body.slice(0, dot) + body.slice(dot + 1) : body).replace(/^0+/, "") || "0";
  if (digits === "0") return "0";
  const fracLen = dot >= 0 ? body.length - dot - 1 : 0;
  const shift = exp10 - fracLen;
  let plain;
  if (shift >= 0) plain = digits + "0".repeat(shift);
  else {
    const pos = digits.length + shift;
    plain = pos > 0 ? `${digits.slice(0, pos)}.${digits.slice(pos)}` : `0.${"0".repeat(-pos)}${digits}`;
  }
  return toDecStr(sign, plain);
}

const EXTRA_UNITS = new Set(["px", "pt", "fps", "db", "dbfs", "dbtp", "lufs", "rpm", "dpi", "ppi", "v", "mv", "kv", "a", "ma", "w", "kw", "mw", "bps", "kbps", "mbps", "gbps", "°c", "°f"]);

// Disjoint semantic metric categories using Unicode-safe boundaries (applied only to plain counts dim==="num" within the same clause)
const METRIC_CATS = [
  ["error", /(?<![\p{L}\p{N}_])(?:error|errors|err|fault|faults|ошиб(?:к|ок)\p{L}*|сбо\p{L}*)/iu],
  ["timeout", /(?<![\p{L}\p{N}_])(?:timeout|timeouts|таймаут\p{L}*)/iu],
  ["warning", /(?<![\p{L}\p{N}_])(?:warning|warnings|warn|предупрежден\p{L}*)/iu],
  ["user", /(?<![\p{L}\p{N}_])(?:user|users|пользовател\p{L}*)/iu],
  ["file", /(?<![\p{L}\p{N}_])(?:file|files|файл\p{L}*)/iu],
];

function metricCategoryOf(win) {
  const hits = METRIC_CATS.filter(([, re]) => re.test(win)).map(([id]) => id);
  return hits.length === 1 ? hits[0] : null;
}

/** Detect file-wide numeric separator style ("us" = dot decimal, "eu" = comma decimal, "unknown") to resolve 1,250 / 1.250 without guessing. */
function detectTextNumStyle(text) {
  let us = 0, eu = 0;
  for (const m of text.matchAll(/(?<![\p{L}\d_.])([1-9]\d{0,2}(?:,\d{3})+\.\d+|\d+\.(?:\d{1,2}|\d{4,})|0\.\d+)(?![\p{L}\d_.])/gu)) { us++; if (us >= 4) break; }
  for (const m of text.matchAll(/(?<![\p{L}\d_.])([1-9]\d{0,2}(?:\.\d{3})+,\d+|\d+,(?:\d{1,2}|\d{4,})|0,\d+)(?![\p{L}\d_.])/gu)) { eu++; if (eu >= 4) break; }
  if (us > 0 && eu === 0) return "us";
  if (eu > 0 && us === 0) return "eu";
  // Cyrillic prose defaults to comma-decimal when no opposing US pattern exists
  if (us === 0 && /[\u0400-\u04FF]/.test(text)) return "eu";
  return "unknown";
}

function toDecStr(sign, clean) {
  let [intP, fracP = ""] = clean.split(".");
  intP = intP.replace(/^0+/, "") || "0";
  fracP = fracP.replace(/0+$/, "");
  if (intP === "0" && !fracP) return "0";
  return `${sign}${intP}${fracP ? `.${fracP}` : ""}`;
}

/** Parse numeric string into exact canonical decimal string decStr (plus altDecStr when d,ddd / d.ddd is genuinely ambiguous). */
function parseLocaleNum(raw, style = "unknown") {
  const s = raw.replace(/[ \u00A0\u202F]/g, "").replace(/\u2212/g, "-");
  const sign = s.startsWith("-") ? "-" : "";
  const body = s.replace(/^[+-]/, "");
  let clean, altClean = null;
  if (/^[1-9]\d{0,2},\d{3}$/.test(body)) {
    if (style === "us") clean = body.replace(",", "");
    else if (style === "eu") clean = body.replace(",", ".");
    else { clean = body.replace(",", ""); altClean = body.replace(",", "."); }
  } else if (/^[1-9]\d{0,2}\.\d{3}$/.test(body)) {
    if (style === "eu") clean = body.replace(".", "");
    else if (style === "us") clean = body;
    else { clean = body; altClean = body.replace(".", ""); }
  } else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(body)) {
    clean = body.replace(/,/g, "");
  } else if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(body)) {
    clean = body.replace(/\./g, "").replace(",", ".");
  } else {
    clean = body.replace(",", ".");
  }
  const decStr = toDecStr(sign, clean);
  const altDecStr = altClean !== null ? toDecStr(sign, altClean) : null;
  const isInt = !decStr.includes(".");
  const val = Number(decStr);
  return { val, isInt, decStr, altDecStr, ambiguous: altDecStr !== null };
}

/** Convert a JSON numeric literal (arbitrary precision integer, decimal, or scientific notation) to exact canonical decimal string without float64 precision loss. */
function jsonNumToDecStr(rawTok) {
  const s = rawTok.trim();
  const sign = s.startsWith("-") ? "-" : "";
  const body = s.replace(/^[+-]/, "");
  const [mant, expStr] = body.split(/[eE]/);
  const exp = expStr ? parseInt(expStr, 10) : 0;
  const dot = mant.indexOf(".");
  const digits = (dot >= 0 ? mant.slice(0, dot) + mant.slice(dot + 1) : mant).replace(/^0+/, "") || "0";
  if (digits === "0") return "0";
  const fracLen = dot >= 0 ? mant.length - dot - 1 : 0;
  const shift = exp - fracLen;
  if (Math.abs(shift) > 1000) return String(Number(rawTok));
  let plain;
  if (shift >= 0) {
    plain = digits + "0".repeat(shift);
  } else {
    const pos = digits.length + shift;
    plain = pos > 0 ? `${digits.slice(0, pos)}.${digits.slice(pos)}` : `0.${"0".repeat(-pos)}${digits}`;
  }
  return toDecStr(sign, plain);
}

/** Extract exact numeric literals directly from JSON tokens (handles minified {"count":4500,"vals":[101,250,300]} and >53-bit decimals in O(N)). */
function extractNumbersFromJson(text, { minValue = 0, skipDocSyntax = false } = {}) {
  const out = [];
  let i = 0, line = 1, lastKey = "";
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === "\n") { line++; i++; continue; }
    if (ch === '"') {
      const start = i;
      i++;
      while (i < n) {
        if (text[i] === "\\") { i += 2; continue; }
        if (text[i] === "\n") line++;
        if (text[i] === '"') { i++; break; }
        i++;
      }
      let j = i;
      while (j < n && (text[j] === " " || text[j] === "\t" || text[j] === "\r" || text[j] === "\n")) j++;
      if (text[j] === ":") lastKey = text.slice(start + 1, i - 1);
      continue;
    }
    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      const start = i;
      if (ch === "-") i++;
      while (i < n && text[i] >= "0" && text[i] <= "9") i++;
      if (text[i] === ".") { i++; while (i < n && text[i] >= "0" && text[i] <= "9") i++; }
      if (text[i] === "e" || text[i] === "E") {
        i++;
        if (text[i] === "+" || text[i] === "-") i++;
        while (i < n && text[i] >= "0" && text[i] <= "9") i++;
      }
      const rawTok = text.slice(start, i);
      const val = Number(rawTok);
      if (Number.isFinite(val)) {
        const decStr = jsonNumToDecStr(rawTok);
        const isInt = !decStr.includes(".");
        if (!skipDocSyntax || !isInt || val < 0 || val >= minValue) {
          const snippet = lastKey ? `"${lastKey}": ${rawTok}` : rawTok;
          out.push({
            raw: rawTok,
            val,
            dim: "num",
            unitScale: 1,
            isInt,
            decStr,
            altDecStr: null,
            ambiguous: false,
            line,
            cited: [],
            metricCat: metricCategoryOf(lastKey),
            snippet: snippet.slice(0, 100),
          });
        }
      }
      continue;
    }
    if (ch === "}" || ch === "]") lastKey = "";
    i++;
  }
  return out;
}

/** Extract local file targets cited on a single line: explicit Markdown/HTML links, file:line refs, or bare names matching an actual provided source file (never "Node.js" or "package.json"). */
function extractLocalTargetsFromLine(raw, knownSourceNames = null) {
  const out = [];
  for (const m of raw.matchAll(/\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g)) {
    const t = (m[1] ?? m[2] ?? "").trim();
    if (t && !/^(?:https?|ftp|mailto):/i.test(t) && !t.startsWith("#")) out.push(t);
  }
  for (const m of raw.matchAll(/\bhref=["']([^"']+)["']/gi)) {
    const t = m[1].trim();
    if (t && !/^(?:https?|ftp|mailto):/i.test(t) && !t.startsWith("#")) out.push(t);
  }
  const stripped = raw.replace(/\[[^\]]*\]\([^)]+\)/g, " ").replace(/https?:\/\/\S+/g, " ");
  for (const m of stripped.matchAll(/(?<![\w/\\])([\w./\\-]+\.(?:md|txt|html|htm|csv|json|js|ts|py|cs|c|cpp|h|xml|yaml|yml|ini|toml))(?::(\d+)(?:-\d+)?)?(?!\w)/gi)) {
    const full = m[0], fileOnly = m[1], hasLine = Boolean(m[2]);
    // Bare filename without :line is treated as a source citation ONLY if it actually matches a known source file
    if (hasLine || (knownSourceNames && knownSourceNames.has(baseOf(fileOnly).toLowerCase()))) {
      out.push(full);
    }
  }
  return out;
}

/** Extract numeric values, currencies, and unit quantities from prose or source text with O(1) local snippet window (safe on 5 MB single-line JSON). */
function extractNumbersFromText(text, { minValue = 0, skipDocSyntax = false, isCsv = false, isJson = false, knownSourceNames = null } = {}) {
  if (isJson) return extractNumbersFromJson(text, { minValue, skipDocSyntax });
  const style = detectTextNumStyle(text);
  const lines = splitLines(text);
  const out = [];
  let inFence = false;
  const csvDelim = isCsv && (lines[0]?.split(";").length ?? 0) > (lines[0]?.split(",").length ?? 0) ? ";" : ",";
  // Space-grouped thousands ([1-9]\d{0,2}(?: \d{3})+) recognize "1 500 000" without merging 4-digit years ("2024 2026") or multi-space columns
  const re = /([$€£₽¥])?[\u00A0\u202F ]?(?<![\p{L}\d_.#:])((?:(?<![\p{L}\d)\]])[-\u2212])?(?:[1-9]\d{0,2}(?:[ \u00A0\u202F]\d{3})+(?:[.,]\d+)?|\d+(?:[\u00A0\u202F,.]\d{3})*(?:[.,]\d+)?|\d+(?:[.,]\d+)?))(?:[\u00A0\u202F ]?(тыс\.?|тысяч[аеиу]?|тысячей|млн\.?|миллион(?:а|ов|у|ом|е|ам|ами|ах)?|млрд\.?|миллиард(?:а|ов|у|ом|е|ам|ами|ах)?|трлн\.?|триллион(?:а|ов|у|ом|е|ам|ами|ах)?|thousands?|millions?|mln\.?|mn\.?|billions?|bln\.?|bn\.?|trillions?)(?![\p{L}\d]))?(?:[\u00A0\u202F ]?([$€£₽¥]|%|°[CF]|usd|eur|gbp|rub|рубл(?:ь|я|ей|ю|[её]м|ями|ям|ях|и|е)|руб\.?|доллар(?:ами|ам|ах|а|ов|у|ом|е|ы)?|dollars?|евро|euros?|jpy|ghz|mhz|khz|hz|ггц|мгц|кгц|гц|mm|cm|km|mg|kg|ml|ms|sec|min|kb|mb|gb|kbps|mbps|gbps|bps|fps|dbfs|dbtp|db|lufs|px|pt|rpm|dpi|ppi|mv|kv|ma|kw|mw|m|g|l|s|h|v|a|w|k|b|мм|см|км|мг|кг|мл|мс|сек|мин|кб|мб|гб|м|г|л|с|ч)(?![\p{L}\d]))?(?![\p{L}\d_])/giu;
  const ruMonth = "(?:январ[яье]|янв\\.?|феврал[яье]|фев\\.?|март[ае]?|мар\\.?|апрел[яье]|апр\\.?|ма[яйе]|июн[яье]|июл[яье]|август[ае]?|авг\\.?|сентябр[яье]|сент?\\.?|октябр[яье]|окт\\.?|ноябр[яье]|нояб?\\.?|декабр[яье]|дек\\.?)";
  const enMonth = "(?:january|jan\\.?|february|feb\\.?|march|mar\\.?|april|apr\\.?|may|june|jun\\.?|july|jul\\.?|august|aug\\.?|september|sept?\\.?|october|oct\\.?|november|nov\\.?|december|dec\\.?)";
  const dateDayMonthRe = new RegExp(`(?<![\\p{L}\\d])(?:[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?(?:\\s*[-–—]\\s*(?:[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?)?\\s+(?:${ruMonth}|${enMonth})(?![\\p{L}\\d])(?:\\s*,?\\s*(?:1[89]\\d{2}|2[01]\\d{2})(?:\\s*(?:г\\.?|года?|году))?(?![\\p{L}\\d]))?`, "giu");
  const dateEnMonthDayRe = new RegExp(`(?<![\\p{L}\\d])${enMonth}(?![\\p{L}\\d])\\s+(?:[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?(?:\\s*[-–—]\\s*(?:[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?)?(?:\\s*,\\s*(?:1[89]\\d{2}|2[01]\\d{2})(?![\\p{L}\\d]))?(?![\\p{L}\\d%$€£₽¥]|[.,]\\d)(?!\\s*(?:%|[$€£₽¥]|usd|eur|gbp|rub|jpy|million|billion|thousand|mm|cm|km|mg|kg|ml|ms|sec|min|kb|mb|gb|hz|khz|mhz|ghz|px|pt|fps|db|dbfs|lufs|m|g|l|s|h)(?![\\p{L}\\d]))`, "giu");
  const dateMonthYearRe = new RegExp(`(?<![\\p{L}\\d])(?:${ruMonth}|${enMonth})(?![\\p{L}\\d])\\s+(?:1[89]\\d{2}|2[01]\\d{2})(?:\\s*(?:г\\.?|года?|году)(?![\\p{L}\\d])|(?=\\s*(?:[,.;:)!?\\]»"'\\u2013\\u2014-]|$)))`, "giu");
  const docRefRe = /(?<![\p{L}\d_])(?:рис\.?|рисун(?:ок|ке|ка|ку|ком)?|табл\.?|таблиц[аеуы]?|разд\.?|раздел[аеу]?|гл\.?|глав[аеуы]?|прил\.?|приложени[еяию]|стр\.?|страниц[аеуы]?|пп?\.|пункт[аеу]?|схем[аеуы]?|слайд[аеу]?|листинг[аеу]?|формул[аеуы]?|fig\.?|figs\.?|figure|figures|tab\.?|tbl\.?|table|tables|sec\.?|sect\.?|section|sections|ch\.?|chap\.?|chapter|chapters|app\.?|appendix|eq\.?|eqn\.?|equation|equations|listing|listings|slide|slides|page|pages|pp?\.|§)\s*(?:№|#)?\s*\d+(?:\.\d+)*(?:\s*[-–—]\s*\d+(?:\.\d+)*)?(?![\p{L}\d%$€£₽¥]|[.,]\d|[ \u00A0\u202F]\d{3}(?!\d))(?!\s*(?:%|[$€£₽¥]|руб\.?|usd|eur|gbp|rub|jpy|млн|млрд|тыс|трлн|million|billion|thousand|mm|cm|km|mg|kg|ml|ms|sec|min|kb|mb|gb|hz|khz|mhz|ghz|px|pt|fps|db|dbfs|lufs|мм|см|км|мг|кг|мл|мс|сек|мин|кб|мб|гб|гц|кгц|мгц|ггц|м|г|л|с|ч)(?![\p{L}\d]))/giu;

  lines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (/^```/.test(trimmed)) { inFence = !inFence; return; }
    if (skipDocSyntax && inFence) return;

    const lineCited = skipDocSyntax ? extractLocalTargetsFromLine(raw, knownSourceNames) : [];
    const segments = isCsv ? splitCsvLine(raw, csvDelim) : [raw];

    for (const seg of segments) {
      let line = seg.replace(/(?<![\p{L}\d_])([1-9]\d*)[xX]([1-9]\d*)(?![\p{L}\d_])/gu, "$1 × $2");
      if (skipDocSyntax) {
        line = line
          .replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+|#{1,6}\s+(?:\d+(?:\.\d+)*\.?\s+)?)/, "")
          .replace(/\[([^\]]*)\]\([^)]+\)/g, "$1")
          .replace(/<[^>]+>/g, " ")
          .replace(/`[^`]*`/g, " ")
          .replace(/https?:\/\/\S+/g, " ")
          .replace(/\b[\w./-]+\.(?:md|txt|js|ts|py|cs|json|csv|html|yml|yaml)(?::\d+(?:-\d+)?|#L\d+(?:-L?\d+)?)?/gi, " ")
          .replace(/\b(?:line|lines|строк[аеиу]?)\s+\d+(?:\s*[-–]\s*\d+)?/giu, " ")
          .replace(docRefRe, " ")
          .replace(/(?<!\d)(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\.\d{1,2}\.\d{4}|\d{1,2}\/\d{1,2}\/\d{4})(?!\d)/g, " ")
          .replace(dateDayMonthRe, " ")
          .replace(dateEnMonthDayRe, " ")
          .replace(dateMonthYearRe, " ")
          .replace(/(?<!\d)\d+\.\d+\.\d+(?:\.\d+)*(?:-[\w.-]+)?/g, " ")
          .replace(/\bv\d+\.\d+(?:\.\d+)*/gi, " ");
      }
      for (const m of line.matchAll(re)) {
        const preCur = m[1] ?? "";
        const numRaw = m[2];
        const magRaw = m[3] ?? "";
        let postTok = m[4] ?? "";
        const matchEnd = m.index + m[0].length;
        const afterText = line.slice(matchEnd, matchEnd + 8);

        // Narrow Russian exceptions: "г."/"г" ONLY after 4-digit year 1800..2200 (never "500 г."); "с <digit>" is preposition "from"
        if (postTok) {
          const pl = postTok.replace(/\.$/, "").toLowerCase();
          if (pl === "г" && !magRaw && /^\d{4}$/.test(numRaw) && Number(numRaw) >= 1800 && Number(numRaw) <= 2200) {
            postTok = "";
          } else if (pl === "с" && !magRaw && /^\s+\d/.test(afterText)) {
            postTok = "";
          }
        }

        const parsed = parseLocaleNum(numRaw, style);
        if (!Number.isFinite(parsed.val)) continue;

        const short = magRaw || !m[0].endsWith(numRaw + postTok) ? 0 : shortMag(postTok, numRaw, !!preCur);
        if (!short && /^[kb]$/i.test(postTok)) continue;
        const magExp = short || (magRaw ? (MAG_TABLE[magRaw.replace(/\.$/, "").toLowerCase()] ?? 0) : 0);
        const decStr = magExp ? scaleDecStr(parsed.decStr, magExp) : parsed.decStr;
        const altDecStr = parsed.altDecStr !== null ? (magExp ? scaleDecStr(parsed.altDecStr, magExp) : parsed.altDecStr) : null;
        const isInt = !decStr.includes(".");
        const scaledVal = Number(decStr);
        if (!Number.isFinite(scaledVal)) continue;

        const postKey = postTok && !short ? postTok.replace(/\.$/, "").toLowerCase() : "";
        const curKey = preCur ? CURRENCY_NORM[preCur.toLowerCase()] : (postKey && currencyOf(postKey));
        const unitLower = !curKey && postKey ? postKey : "";
        const spec = unitLower ? UNIT_TABLE[unitLower] : null;
        const extraUnit = !curKey && !spec && unitLower && EXTRA_UNITS.has(unitLower) ? unitLower : "";

        const hasUnit = Boolean(curKey || spec || extraUnit);
        if (skipDocSyntax && !hasUnit && isInt && scaledVal >= 0 && scaledVal < minValue) continue;

        const dim = curKey ? `cur:${curKey}` : spec ? spec[0] : extraUnit ? `unit:${extraUnit}` : "num";
        const unitScale = spec ? spec[1] : 1;
        const baseVal = spec ? scaledVal * spec[1] : scaledVal;
        const rawTok = `${preCur}${numRaw}${magRaw ? ` ${magRaw}` : ""}${postTok ? (m[0].includes(" ") ? " " : "") + postTok : ""}`.trim();
        // O(1) local window around match; restrict metricCategory to the current sentence/clause and plain dim==="num"
        const winStart = Math.max(0, m.index - 50), winEnd = Math.min(line.length, matchEnd + 50);
        const localWin = collapseWs(line.slice(winStart, winEnd));
        const beforeClause = line.slice(winStart, m.index).split(/[.!?;]/).pop() ?? "";
        const afterClause = line.slice(matchEnd, winEnd).split(/[.!?;]/)[0] ?? "";
        const clauseText = `${beforeClause} ${afterClause}`;
        // Plain ASCII space-separated 3-digit groups without leading zeros (e.g. "640 480") may be either one number (640480) or separate numbers (640, 480)
        const plainParts = !hasUnit && !magExp && isInt && numRaw.includes(" ") && !/[\u00A0\u202F.,-]/.test(numRaw)
          ? numRaw.split(" ")
          : null;
        const spaceParts = plainParts && plainParts.length >= 2 && plainParts.every((pt) => /^[1-9]\d*$/.test(pt))
          ? plainParts.map((pt) => ({ raw: pt, decStr: pt, val: Number(pt), isInt: true }))
          : null;

        out.push({
          raw: rawTok,
          val: baseVal,
          dim,
          unitScale,
          isInt,
          decStr,
          altDecStr,
          ambiguous: parsed.ambiguous,
          spaceParts,
          line: idx + 1,
          cited: lineCited,
          metricCat: dim === "num" ? metricCategoryOf(clauseText) : null,
          snippet: localWin.slice(0, 100),
        });
      }
    }
  });
  return out;
}

// ---------- Document extractors (quotes & links) ----------

/** Quotes in running text, also those that go over the end of a line. A straight mark opens only before a word and closes only after one: otherwise what stands
 *  between "on" and "off" would pass for a quote. One quote inside of another is not a second one. */
const MARKS = [/„([^“”„]+)[“”]/gu, /«([^»]+)»/gu, /“([^”“]+)”/gu, /(?<![\p{L}\p{N}"])"(?=\S)([^"]+)(?<=\S)"(?![\p{L}\p{N}])/gu];
function inlineQuotes(text, minWords, minChars) {
  const all = MARKS.flatMap((re) => [...text.matchAll(re)].map((m) => ({ text: m[1].trim(), start: m.index, end: m.index + m[0].length })));
  all.sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  for (const q of all) if (!out.length || q.start >= out[out.length - 1].end) out.push(q);
  return out.filter((q) => wordsOf(q.text).length >= minWords && collapseWs(q.text).length >= minChars);
}
const lineAt = (text, pos) => text.slice(0, pos).split("\n").length - 1;

/** Extract direct quotes cleanly across .md, .txt, and .html without stripping inline code/links inside quotes or misreading HTML attributes, callouts, or list bullets. */
function extractQuotes(text, docExt, minWords, minChars, knownSourceNames) {
  if (docExt === ".json") return [];

  const quotes = [];

  if (docExt === ".html" || docExt === ".htm") {
    const blank = (t) => t.replace(/[^\n]/g, " ");
    let rest = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, blank);
    rest = rest.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (m, inner, at) => {
      const raw = splitLines(inner).map((l) => collapseWs(decodeEntities(l.replace(/<[^>]+>/g, " ")))).filter(Boolean).join("\n");
      if (wordsOf(raw).length >= minWords && collapseWs(raw).length >= minChars) quotes.push({ text: raw, line: lineAt(rest, at) + 1, kind: "blockquote", cited: [] });
      return blank(m);
    });
    // A quote does not go from one paragraph into the next one
    let line = 1;
    for (const part of rest.split(/(<\/?(?:p|div|li|ul|ol|td|th|tr|table|h[1-6]|section|article|br|hr|dd|dt|figcaption|header|footer|main|body|html|head|title)\b[^>]*>)/i)) {
      const visible = decodeEntities(part.replace(/<[^>]+>/g, blank));
      for (const q of inlineQuotes(visible, minWords, minChars)) {
        const from = lineAt(visible, q.start), to = lineAt(visible, q.end);
        quotes.push({ text: q.text, line: line + from, kind: "inline", cited: extractLocalTargetsFromLine(part.split("\n").slice(from, to + 1).join(" "), knownSourceNames) });
      }
      line += part.split("\n").length - 1;
    }
    return quotes;
  }

  // Markdown / plain text
  const lines = splitLines(text);
  let inFence = false, blockBuf = [], blockStart = 0, blockCited = [], inCallout = false, para = [], paraStart = 0;

  /** The lines of one paragraph together: a quote may begin on one and end on the next. */
  const flushPara = () => {
    if (!para.length) return;
    const text = para.join("\n"), first = paraStart, blank = (t) => t.replace(/[^\n]/g, " ");
    para = [];
    // Mask ONLY real HTML tags (known HTML tags or tags with attributes) — preserve C#/TS generics like List<int>, inline `code`, and `[text](url)` inside quotes
    const safe = text
      .replace(/<\/?(?:a|abbr|b|blockquote|br|code|div|em|h[1-6]|hr|i|img|li|ol|p|pre|s|span|strong|sub|sup|table|tbody|td|th|thead|tr|u|ul)\b[^>]*>|<[a-zA-Z][\w-]*\s+[^>]*=[^>]*>/gi, blank)
      .replace(/\b(?:href|src|alt|title|class|id|style)=["'][^"']*["']/gi, blank);
    const found = inlineQuotes(safe, minWords, minChars);
    // What a quote itself links to is not its source: only what stands around it on its lines
    let outside = text;
    for (const q of found) outside = outside.slice(0, q.start) + blank(outside.slice(q.start, q.end)) + outside.slice(q.end);
    const around = outside.split("\n");
    for (const q of found) {
      const from = lineAt(safe, q.start), to = lineAt(safe, q.end);
      quotes.push({ text: q.text, line: first + from, kind: "inline", cited: extractLocalTargetsFromLine(around.slice(from, to + 1).join(" "), knownSourceNames) });
    }
  };

  const flushBlock = () => {
    if (blockBuf.length && !inCallout) {
      // Strip ONLY a single short attribution line starting with em-dash, en-dash, "--", or "~" (never Markdown list items "- ")
      const last = blockBuf[blockBuf.length - 1];
      if (blockBuf.length > 1 && last.length <= 80 && /^(?:—|–|--|~)\s*\S/.test(last)) {
        blockBuf.pop();
      }
      // Join with "\n" so cleanQuoteLine strips per-line comment prefixes (//, #, *) on every line
      const raw = blockBuf.join("\n").trim();
      if (wordsOf(raw).length >= minWords && collapseWs(raw).length >= minChars) {
        quotes.push({ text: raw, line: blockStart, kind: "blockquote", cited: blockCited });
      }
    }
    blockBuf = [];
    blockCited = [];
    inCallout = false;
  };

  lines.forEach((raw, idx) => {
    const lineNum = idx + 1;
    if (/^```/.test(raw.trim())) { flushBlock(); flushPara(); inFence = !inFence; return; }
    if (inFence) return;
    const mb = /^\s*>\s?(.*)$/.exec(raw);
    if (mb) {
      flushPara();
      const content = mb[1].trim();
      if (!blockBuf.length && !inCallout) {
        if (/^\[![A-Z]+\]/i.test(content)) { inCallout = true; return; }
        blockStart = lineNum;
        for (let back = 1; back <= 2 && idx - back >= 0; back++) {
          const prev = lines[idx - back].trim();
          if (!prev) continue;
          if (/:$/.test(prev)) blockCited = extractLocalTargetsFromLine(prev, knownSourceNames);
          break;
        }
      }
      if (!inCallout && content) blockBuf.push(content);
      return;
    }
    flushBlock();

    // An empty line, a heading, a table row and the next item of a list end a paragraph
    if (!raw.trim() || /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|\|)/.test(raw)) flushPara();
    if (!raw.trim()) return;
    if (!para.length) paraStart = lineNum;
    para.push(raw);
    if (/^\s*(?:#{1,6}\s|\|)/.test(raw)) flushPara();
  });
  flushPara();
  flushBlock();
  return quotes;
}

const WEB = /^(?!file:)[a-z][a-z0-9+.-]*:\/\/|^\/\//i;
/** Nothing to look up behind these. */
const NO_PLACE = /^(?:mailto|tel|sms|data|javascript|about|blob|geo|magnet|urn|sip|xmpp):/i;

/** Extract Markdown links, HTML hrefs, and bare file:line references from document. */
function extractLinks(text) {
  const lines = splitLines(text);
  const links = [];
  let inFence = false;
  lines.forEach((raw, idx) => {
    const lineNum = idx + 1;
    if (/^```/.test(raw.trim())) { inFence = !inFence; return; }
    if (inFence) return;
    const seenOnLine = new Set();
    const add = (target) => {
      const t = target.trim();
      if (!t || seenOnLine.has(t)) return;
      seenOnLine.add(t);
      links.push({ target: t, line: lineNum });
    };
    const prose = raw.replace(/`[^`]*`/g, " ");  // a link in code is an example of one
    for (const m of prose.matchAll(/\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g)) add(m[1] ?? m[2]);
    const named = /^ {0,3}\[(?!\^)[^\]]+\]:\s+(?:<([^>]+)>|(\S+))/.exec(prose);  // [name]: target
    if (named) add(named[1] ?? named[2]);
    for (const m of prose.matchAll(/\bhref=["']([^"']+)["']/gi)) add(m[1]);
    const stripped = raw.replace(/\[[^\]]*\]\([^)]+\)/g, " ").replace(/https?:\/\/\S+/g, " ");
    for (const m of stripped.matchAll(/(?<![\w/\\])([\w./\\-]+\.(?:md|txt|html|htm|csv|json|js|ts|py|cs|c|cpp|h|xml|yaml|yml|ini|toml):(\d+)(?:-\d+)?)(?!\w)/gi)) {
      add(m[1]);
    }
  });
  return links;
}

// ---------- Inverted index & nearest-passage / nearest-anchor search ----------

function getWordIndex(src) {
  if (src.wordIndex) return src.wordIndex;
  const idx = new Map();
  for (let i = 0; i < src.lines.length; i++) {
    for (const w of new Set(wordsOf(src.lines[i]))) {
      if (w.length < 2) continue;
      let list = idx.get(w);
      if (!list) { list = []; idx.set(w, list); }
      if (list.length < 2000) list.push(i);
    }
  }
  src.wordIndex = idx;
  return idx;
}

/** The part of a long line that is most like the quote: a paragraph is often one line, and its beginning says nothing. */
function likest(text, qWords) {
  if (text.length <= 160) return text;
  const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ at: m.index, end: m.index + m[0].length, hit: qWords.has(m[0].toLowerCase().replace(/ё/g, "е")) }));
  const wide = Math.min(words.length, qWords.size + 4);
  let sum = 0, best = 0, from = 0;
  for (let i = 0; i < words.length; i++) {
    sum += words[i].hit - (i >= wide ? words[i - wide].hit : 0);
    if (i >= wide - 1 && sum > best) { best = sum; from = i - wide + 1; }
  }
  const a = words[from].at, b = Math.min(words[Math.min(words.length, from + wide) - 1].end, a + 240);
  return `${a ? "... " : ""}${text.slice(a, b)}${b < text.length ? " ..." : ""}`;
}

function findNearestPassage(quote, sourceDocs) {
  const qWords = new Set(wordsOf(quote));
  if (!qWords.size) return null;
  let best = null;
  for (const src of sourceDocs) {
    const wIdx = getWordIndex(src);
    const candHits = new Map();
    for (const w of qWords) {
      const lines = wIdx.get(w);
      if (!lines) continue;
      for (const li of lines) candHits.set(li, (candHits.get(li) ?? 0) + 1);
    }
    for (const [i] of candHits) {
      const win = collapseWs(src.lines[i] + (src.lines[i + 1] && src.lines[i].length < 80 ? " " + src.lines[i + 1] : ""));
      if (!win) continue;
      const wSet = new Set(wordsOf(win));
      let hit = 0;
      for (const w of qWords) if (wSet.has(w)) hit++;
      if (!hit) continue;
      const score = (2 * hit) / (qWords.size + Math.min(wSet.size, qWords.size * 2));
      if (!best || score > best.score) {
        best = { score, file: src.name, line: i + 1, win };
      }
    }
  }
  if (!best || best.score < 0.25) return null;
  const { win, ...at } = best;
  return { ...at, snippet: likest(win, qWords) };
}

function findNearestAnchor(wantSlug, anchors) {
  const bigrams = (s) => {
    const set = new Set();
    for (let i = 0; i + 1 < s.length; i++) set.add(s.slice(i, i + 2));
    return set;
  };
  const a = bigrams(wantSlug);
  let best = null;
  for (const anc of anchors) {
    const b = bigrams(anc.slug);
    let inter = 0;
    for (const x of a) if (b.has(x)) inter++;
    const score = (a.size + b.size) ? (2 * inter) / (a.size + b.size) : 0;
    if (!best || score > best.score) best = { ...anc, score };
  }
  return best && best.score >= 0.2 ? best : null;
}

const isWordChar = (ch) => Boolean(ch && /[\p{L}\p{N}]/u.test(ch));
const isDigit = (ch) => Boolean(ch && ch >= "0" && ch <= "9");

/** Find needle inside hay starting at fromPos, enforcing word & numeric boundaries (so "10" never matches "10,000" and "5%" never matches "0.5%"). */
function findBounded(hay, needle, fromPos = 0) {
  if (!needle) return -1;
  const needStart = isWordChar(needle[0]);
  const needEnd = isWordChar(needle[needle.length - 1]);
  const startsDigit = isDigit(needle[0]);
  const endsDigit = isDigit(needle[needle.length - 1]);
  let pos = fromPos;
  while (pos <= hay.length - needle.length) {
    const hit = hay.indexOf(needle, pos);
    if (hit < 0) return -1;
    let okStart = !needStart || hit === 0 || !isWordChar(hay[hit - 1]);
    if (okStart && startsDigit && hit >= 2 && (hay[hit - 1] === "." || hay[hit - 1] === ",") && isDigit(hay[hit - 2])) {
      okStart = false;
    }
    const endPos = hit + needle.length;
    let okEnd = !needEnd || endPos >= hay.length || !isWordChar(hay[endPos]);
    if (okEnd && endsDigit && endPos + 1 < hay.length && (hay[endPos] === "." || hay[endPos] === ",") && isDigit(hay[endPos + 1])) {
      okEnd = false;
    }
    if (okStart && okEnd) return hit;
    pos = hit + 1;
  }
  return -1;
}

const NEGATION_RE = /(?<![\p{L}\p{N}_])(?:not|no|never|cannot|can't|won't|don't|doesn't|didn't|without|не|нет|никогда|нельзя|без)(?![\p{L}\p{N}_])/iu;

/** Locate a verbatim quote (supporting [...] / (...) omissions within the same paragraph while rejecting omitted negations).
 *  Returns { line, negated, snippet } or null. */
function locateVerbatim(quoteRaw, src, exactCase) {
  const index = exactCase
    ? (src.idxExact ??= buildNormIndex(src.text, true, src.ext))
    : (src.idxLower ??= buildNormIndex(src.text, false, src.ext));

  const stripMarkup = MARKUP_EXTS.has(src.ext);
  const rawParts = quoteRaw.split(/\[(?:\.{3}|\u2026)\]|\((?:\.{3}|\u2026)\)/);
  const hasOmission = rawParts.length > 1;
  const parts = rawParts.map((p) => normQuoteText(p, exactCase, stripMarkup)).filter(Boolean);
  if (!parts.length) return null;

  let firstHit = findBounded(index.norm, parts[0], 0);
  let negatedHit = null;
  while (firstHit >= 0) {
    let cursor = firstHit + parts[0].length, ok = true, sawNegation = false;
    const startPara = index.paraMap[firstHit];
    for (let k = 1; k < parts.length; k++) {
      const nextHit = findBounded(index.norm, parts[k], cursor);
      if (nextHit < 0 || nextHit - cursor > 600 || index.paraMap[nextHit] !== startPara) { ok = false; break; }
      const skipped = index.norm.slice(cursor, nextHit);
      if (NEGATION_RE.test(skipped)) sawNegation = true;
      cursor = nextHit + parts[k].length;
    }
    if (ok) {
      const line = index.lineMap[firstHit] ?? 1;
      if (!sawNegation) return { line, negated: false };
      if (!negatedHit) negatedHit = { line, negated: true, snippet: index.norm.slice(firstHit, Math.min(cursor, firstHit + 120)) };
    }
    firstHit = findBounded(index.norm, parts[0], firstHit + 1);
  }
  return negatedHit;
}

/** The ways in which a quote may honestly differ from its source: it ends sooner and has the comma or stop of the sentence around it, leaves something out with bare
 *  dots, puts words of its own in [brackets], changes the case of the first letter as [t]his. */
function readings(quote) {
  const t = quote.trim().replace(/^(?:\.{3}|\u2026|\[(?:\.{3}|\u2026)\])\s*/, "").replace(/\s*(?:\[(?:\.{3}|\u2026)\]|\.{3}|\u2026|[.,;:])+$/, "");
  const cased = (up) => t.replace(/\[(\p{L})\](?=\p{L})/gu, (_m, c) => (up ? c.toUpperCase() : c.toLowerCase()));
  const gaps = (x) => x.replace(/\[[^\]]{2,60}\](?!\()/g, "[...]").replace(/(?<!\[)(?:\.{3}|\u2026)(?!\])/g, "[...]");
  return [...new Set([t, cased(false), cased(true), gaps(cased(false)), gaps(cased(true))])].filter((x) => x && x !== quote);
}
function locateQuote(quote, src, exactCase) {
  const hit = locateVerbatim(quote, src, exactCase);
  if (hit && !hit.negated) return hit;
  let negated = hit;
  for (const r of readings(quote)) {
    const other = locateVerbatim(r, src, exactCase);
    if (other && !other.negated) return other;
    negated ??= other;
  }
  return negated;
}

/** Parse a local link target into { filePart, lineStart, lineEnd, anchor }, preserving fragments on file:// URLs and safely decoding percent-escapes. */
function parseLocalTarget(target) {
  let raw = target.trim(), frag = null, filePart = raw;
  let lineStart = null, lineEnd = null, anchor = null;

  if (/^file:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      filePart = safeDecode(u.pathname).replace(/^\/([A-Za-z]:)/, "$1");
      if (u.hash && u.hash.length > 1) frag = u.hash.slice(1);
    } catch {
      const hashIdx = raw.indexOf("#");
      if (hashIdx >= 0) { frag = raw.slice(hashIdx + 1); filePart = raw.slice(0, hashIdx); }
      filePart = safeDecode(filePart.replace(/^file:\/\//i, ""));
    }
  } else {
    const hashIdx = raw.indexOf("#");
    if (hashIdx >= 0) {
      frag = raw.slice(hashIdx + 1);
      filePart = raw.slice(0, hashIdx);
    }
    const qIdx = filePart.indexOf("?");
    if (qIdx >= 0) filePart = filePart.slice(0, qIdx);
    filePart = safeDecode(filePart);
  }

  if (frag) {
    const ml = /^L(\d+)(?:-L?(\d+))?$/i.exec(frag);
    if (ml) { lineStart = Number(ml[1]); lineEnd = ml[2] ? Number(ml[2]) : lineStart; }
    else anchor = safeDecode(frag).toLowerCase();
  }

  const mc = /^(.*):(\d+)(?:-(\d+))?$/.exec(filePart);
  if (mc && !/^[A-Za-z]:/.test(filePart.slice(mc[1].length))) {
    filePart = mc[1];
    lineStart = Number(mc[2]);
    lineEnd = mc[3] ? Number(mc[3]) : lineStart;
  }
  return { filePart, lineStart, lineEnd, anchor };
}

/** Build an indexed lookup for source numbers (including tagged alternate readings for ambiguous d,ddd numbers). */
function buildNumIndex(docs) {
  const exactMap = new Map();
  const byDim = new Map();
  const pushRec = (rec) => {
    const ek = `${rec.dim}|${rec.unitScale}|${rec.decStr}`;
    let list = exactMap.get(ek);
    if (!list) { list = []; exactMap.set(ek, list); }
    list.push(rec);
    let dList = byDim.get(rec.dim);
    if (!dList) { dList = []; byDim.set(rec.dim, dList); }
    dList.push(rec);
  };
  for (const s of docs) {
    for (const n of s.numbers) {
      pushRec({ ...n, file: s.name, isAlt: false });
      if (n.ambiguous && n.altDecStr !== null) {
        const altVal = Number(n.altDecStr) * n.unitScale;
        if (Number.isFinite(altVal)) {
          pushRec({ ...n, file: s.name, decStr: n.altDecStr, val: altVal, isAlt: true });
        }
      }
    }
  }
  for (const list of byDim.values()) list.sort((a, b) => a.val - b.val);
  return { exactMap, byDim };
}

/** Binary search for matching or nearest value in a sorted same-dimension number array (uses Math.abs on both sides so values above max never falsely match). */
function searchSortedDim(sorted, val, tol) {
  if (!sorted || !sorted.length) return { matches: [], nearest: null };
  let lo = 0, hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].val < val) lo = mid + 1;
    else hi = mid;
  }
  const matches = [];
  for (let i = lo; i < sorted.length && Math.abs(sorted[i].val - val) <= tol; i++) matches.push(sorted[i]);
  for (let i = lo - 1; i >= 0 && Math.abs(val - sorted[i].val) <= tol; i--) matches.push(sorted[i]);
  let nearest = sorted[lo];
  if (lo > 0 && Math.abs(sorted[lo - 1].val - val) < Math.abs(nearest.val - val)) nearest = sorted[lo - 1];
  return { matches, nearest };
}

export async function run(job) {
  const docPath = job.files.document[0], docDir = dirOf(docPath), docName = baseOf(docPath), docExt = extOf(docPath);
  const srcPaths = job.files.sources ?? [];

  const said = new Set(), unable = (id, why) => { if (!said.has(id + why)) job.unchecked(id, why); said.add(id + why); };
  const line = (n) => (job.lang === "ru" ? `строка ${n}` : `line ${n}`);

  let docText;
  try { docText = await plainText(job.io, docPath); }
  catch (e) {
    for (const id of ["quote", "number", "link"]) unable(id, e?.why ?? "unreadable");
    return;
  }

  const needQuote = job.on("quote"), needNumber = job.on("number"), needLink = job.on("link");

  const sourceDocs = [];
  for (const p of srcPaths) {
    try {
      const text = await plainText(job.io, p);
      const ext = extOf(p);
      sourceDocs.push({
        path: p,
        name: baseOf(p),
        ext,
        normPath: normPath(p).toLowerCase(),
        text,
        lines: splitLines(text),
        idxLower: null,
        idxExact: null,
        wordIndex: null,
        numIndex: null,
        anchors: needLink ? extractAnchors(text) : null,
        numbers: needNumber ? extractNumbersFromText(text, { minValue: 0, skipDocSyntax: false, isCsv: ext === ".csv", isJson: ext === ".json" }) : null,
      });
    } catch (e) {
      for (const id of ["quote", "number", "link"]) unable(id, e?.why ?? "unreadable");
      return;
    }
  }

  const knownSourceNames = new Set(sourceDocs.map((s) => s.name.toLowerCase()));
  const docAnchors = needLink ? extractAnchors(docText) : null;
  const docLines = splitLines(docText);

  /** Strict 3-pass resolver: (1) exact full/relative path, (2) unique directory-suffix match, (3) unique bare basename match when no slash is given. */
  const resolveSourceMatch = (filePart) => {
    if (!filePart) return { name: docName, lines: docLines, anchors: docAnchors, isSelf: true };
    const needle = normPath(filePart).toLowerCase();
    const resolvedRel = normPath(`${docDir}${filePart}`).toLowerCase();
    const exact = sourceDocs.find((s) => s.normPath === needle || s.normPath === resolvedRel);
    if (exact) return exact;
    const tailHits = sourceDocs.filter((s) => s.normPath.endsWith(`/${needle}`));
    if (tailHits.length === 1) return tailHits[0];
    if (!needle.includes("/")) {
      const byBase = sourceDocs.filter((s) => s.name.toLowerCase() === needle);
      if (byBase.length === 1) return byBase[0];
    }
    return null;
  };

  const resolveDoc = async (filePart) => {
    const matched = resolveSourceMatch(filePart);
    if (matched) return matched;
    const rel = `${docDir}${filePart}`;
    if (await job.io.exists(rel)) {
      try {
        const text = await plainText(job.io, rel);
        return { name: baseOf(rel), lines: splitLines(text), anchors: extractAnchors(text) };
      } catch { return { name: baseOf(rel) }; }  // a folder, a picture: it is there, and has no lines
    }
    return null;
  };

  const qOpts = needQuote ? job.of("quote") : null;
  const quotes = qOpts ? extractQuotes(docText, docExt, qOpts.minWords, qOpts.minChars, knownSourceNames) : [];
  const nOpts = needNumber ? job.of("number") : null;
  const ignoreNums = new Set((job.set.ignoreNumbers ?? []).map((x) => String(x).trim()));
  const numbers = nOpts
    ? extractNumbersFromText(docText, { minValue: nOpts.minValue, skipDocSyntax: true, isJson: docExt === ".json", knownSourceNames }).filter((n) => !ignoreNums.has(n.raw))
    : [];
  const links = needLink ? extractLinks(docText) : [];
  const extLinks = links.filter((l) => WEB.test(l.target));
  const localLinks = links.filter((l) => !WEB.test(l.target) && !NO_PLACE.test(l.target));

  job.fact("fact.summary", undefined, undefined, {
    quotes: quotes.length,
    numbers: numbers.length,
    localLinks: localLinks.length,
    extLinks: extLinks.length,
    sources: sourceDocs.length,
  });

  const evidence = { document: docName, sources: sourceDocs.map((s) => s.name), quotes: [], numbers: [], links: [] };

  // 1. Quotes check
  if (qOpts) {
    if (docExt === ".json") {
      job.unchecked("quote", "json-no-quotes");
    } else if (!sourceDocs.length) {
      if (quotes.length) job.unchecked("quote", "no-sources");
    } else {
      for (const q of quotes) {
        const hasCitation = (q.cited?.length ?? 0) > 0;
        const citedDocs = hasCitation
          ? q.cited.map((t) => resolveSourceMatch(parseLocalTarget(t).filePart)).filter((d) => d && !d.isSelf)
          : [];
        const searchDocs = hasCitation ? citedDocs : sourceDocs;

        let found = null, negatedFound = null;
        for (const src of searchDocs) {
          const hit = locateQuote(q.text, src, qOpts.exactCase);
          if (hit && !hit.negated) { found = { file: src.name, line: hit.line }; break; }
          if (hit && hit.negated && !negatedFound) negatedFound = { file: src.name, line: hit.line, snippet: hit.snippet };
        }
        if (found) {
          evidence.quotes.push({ ...q, status: "ok", found });
          continue;
        }
        const preview = collapseWs(q.text).length > 70 ? collapseWs(q.text).slice(0, 67) + "..." : collapseWs(q.text);
        if (negatedFound) {
          evidence.quotes.push({ ...q, status: "negated-omission", nearest: negatedFound });
          job.find("quote", {
            say: "quote.negation",
            vars: { quote: preview, line: q.line, nearest: `${negatedFound.file}:${negatedFound.line} «${negatedFound.snippet}»` },
            where: { file: docPath, line: q.line, quote: q.text, nearest: negatedFound },
            place: line(q.line), key: collapseWs(q.text).slice(0, 120),
          });
          continue;
        }
        let elsewhere = null;
        if (hasCitation) {
          for (const src of sourceDocs) {
            if (citedDocs.includes(src)) continue;
            const hit = locateQuote(q.text, src, qOpts.exactCase);
            if (hit && !hit.negated) { elsewhere = { file: src.name, line: hit.line, snippet: collapseWs(src.lines[hit.line - 1] ?? q.text).slice(0, 120) }; break; }
          }
        }
        const near = elsewhere ?? findNearestPassage(q.text, searchDocs.length ? searchDocs : sourceDocs);
        evidence.quotes.push({ ...q, status: "missing", nearest: near });
        if (near) {
          job.find("quote", {
            vars: { quote: preview, line: q.line, nearest: `${near.file}:${near.line} «${near.snippet}»` },
            where: { file: docPath, line: q.line, quote: q.text, nearest: near },
            place: line(q.line), key: collapseWs(q.text).slice(0, 120),
          });
        } else {
          job.find("quote", {
            say: "quote.none",
            vars: { quote: preview, line: q.line },
            where: { file: docPath, line: q.line, quote: q.text },
            place: line(q.line), key: collapseWs(q.text).slice(0, 120),
          });
        }
      }
    }
  }

  // 2. Numbers check (pre-indexed exact decimal strings for same unit scale + O(log N) binary search for cross-unit & nearest)
  if (nOpts) {
    if (!sourceDocs.length) {
      if (numbers.length) job.unchecked("number", "no-sources");
    } else {
      const globalNumIndex = buildNumIndex(sourceDocs);
      const getIndexFor = (docs) => {
        if (docs === sourceDocs) return globalNumIndex;
        if (docs.length === 1) return (docs[0].numIndex ??= buildNumIndex(docs));
        return buildNumIndex(docs);
      };

      const lookupMatches = (num, idx) => {
        const sameScaleHits = idx.exactMap.get(`${num.dim}|${num.unitScale}|${num.decStr}`) ?? [];
        const tol = Math.max(1e-9, Math.abs(num.val) * 1e-9);
        const { matches: crossHits, nearest } = searchSortedDim(idx.byDim.get(num.dim), num.val, tol);
        // Same-scale candidates MUST match exact decimal string (so $20,000,000.01 != $20,000,000.02); cross-scale uses 1e-9 conversion tolerance
        const diffScaleHits = crossHits.filter((sn) => sn.unitScale !== num.unitScale);
        return { valueMatches: [...sameScaleHits, ...diffScaleHits], nearest };
      };

      for (const num of numbers) {
        const hasCitation = (num.cited?.length ?? 0) > 0;
        const citedDocs = hasCitation
          ? num.cited.map((t) => resolveSourceMatch(parseLocalTarget(t).filePart)).filter((d) => d && !d.isSelf)
          : [];
        const scopeDocs = hasCitation ? citedDocs : sourceDocs;
        const scopeIdx = getIndexFor(scopeDocs);

        const { valueMatches, nearest: scopeNearest } = lookupMatches(num, scopeIdx);
        const catMatches = valueMatches.filter((sn) => !num.metricCat || !sn.metricCat || sn.metricCat === num.metricCat);
        const exactUnambiguous = catMatches.find((sn) => !sn.ambiguous && !sn.isAlt);
        const anyAmbiguousMatch = catMatches.find((sn) => sn.ambiguous || sn.isAlt);

        // First prefer an unambiguous confirmation (or literally identical raw token); if verdict relies on an ambiguous d,ddd separator, report unchecked symmetrically
        if (exactUnambiguous && !num.ambiguous) {
          evidence.numbers.push({ ...num, status: "ok", found: { file: exactUnambiguous.file, line: exactUnambiguous.line, raw: exactUnambiguous.raw } });
          continue;
        }
        const literalMatch = catMatches.find((sn) => sn.raw === num.raw);
        if (literalMatch) {
          evidence.numbers.push({ ...num, status: "ok", found: { file: literalMatch.file, line: literalMatch.line, raw: literalMatch.raw } });
          continue;
        }
        let ambDep = false;
        if (num.ambiguous && num.altDecStr !== null) {
          const altNum = { ...num, decStr: num.altDecStr, val: Number(num.altDecStr) * num.unitScale };
          const altRes = lookupMatches(altNum, scopeIdx);
          const altCatMatches = altRes.valueMatches.filter((sn) => !num.metricCat || !sn.metricCat || sn.metricCat === num.metricCat);
          const altUnambiguous = altCatMatches.find((sn) => !sn.ambiguous && !sn.isAlt);
          // Ambiguous if either reading matches only an ambiguous source or only one reading matches unambiguously
          if (Boolean(exactUnambiguous) !== Boolean(altUnambiguous) || (!exactUnambiguous && !altUnambiguous && (anyAmbiguousMatch || altCatMatches.length > 0))) {
            ambDep = true;
          }
        } else if (!exactUnambiguous && anyAmbiguousMatch) {
          ambDep = true;
        }
        if (ambDep) {
          unable("number", "ambiguous-number-format");
          evidence.numbers.push({ ...num, status: "ambiguous" });
          continue;
        }
        const match = exactUnambiguous ?? anyAmbiguousMatch;
        if (match) {
          evidence.numbers.push({ ...num, status: "ok", found: { file: match.file, line: match.line, raw: match.raw } });
          continue;
        }

        // If a plain ASCII space-grouped number (e.g. "640 480") has no merged match, accept only when EVERY group (including < minValue) exists separately in sources
        if (num.spaceParts) {
          const partHits = num.spaceParts.map((sp) => {
            if (ignoreNums.has(sp.raw)) return { file: "", line: 0, raw: sp.raw };
            const pHits = lookupMatches({ dim: "num", unitScale: 1, decStr: sp.decStr, val: sp.val }, scopeIdx).valueMatches;
            return pHits.find((sn) => (!num.metricCat || !sn.metricCat || sn.metricCat === num.metricCat) && !sn.ambiguous && !sn.isAlt);
          });
          if (partHits.every(Boolean)) {
            evidence.numbers.push({ ...num, status: "ok", found: partHits.map((h) => ({ file: h.file, line: h.line, raw: h.raw })) });
            continue;
          }
        }

        let near = valueMatches[0] ?? null;
        if (!near && hasCitation) {
          const globalRes = lookupMatches(num, globalNumIndex);
          near = globalRes.valueMatches[0] ?? scopeNearest ?? globalRes.nearest;
        } else if (!near) {
          near = scopeNearest;
        }
        evidence.numbers.push({ ...num, status: "missing", nearest: near });
        if (near) {
          job.find("number", {
            vars: { value: num.raw, line: num.line, nearest: `${near.file}:${near.line} «${near.snippet ?? near.raw}»` },
            where: { file: docPath, line: num.line, value: num.raw, nearest: { file: near.file, line: near.line, raw: near.raw } },
            place: line(num.line), key: num.raw,
          });
        } else {
          job.find("number", {
            say: "number.none",
            vars: { value: num.raw, line: num.line },
            where: { file: docPath, line: num.line, value: num.raw },
            place: line(num.line), key: num.raw,
          });
        }
      }
    }
  }

  // 3. Links check (local file, line range, and heading anchor; external links -> unchecked offline)
  if (needLink) {
    if (extLinks.length) {
      job.unchecked("link", "offline");
      for (const l of extLinks) evidence.links.push({ ...l, status: "unchecked-offline" });
    }

    for (const l of localLinks) {
      const parsed = parseLocalTarget(l.target);
      const targetDoc = await resolveDoc(parsed.filePart);
      if (!targetDoc && /^[\\/]/.test(parsed.filePart)) {
        unable("link", "root-link");
        evidence.links.push({ ...l, status: "unchecked-root" });
        continue;
      }
      if (targetDoc && !targetDoc.lines && (parsed.lineStart !== null || parsed.anchor)) {
        unable("link", "unreadable");
        evidence.links.push({ ...l, status: "unreadable" });
        continue;
      }
      if (!targetDoc) {
        evidence.links.push({ ...l, status: "missing-file" });
        job.find("link", {
          say: "link.file",
          vars: { target: l.target, line: l.line },
          where: { file: docPath, line: l.line, target: l.target },
          place: line(l.line), key: l.target,
        });
        continue;
      }
      if (parsed.lineStart !== null) {
        const total = targetDoc.lines.length;
        if (parsed.lineStart < 1 || parsed.lineEnd > total || parsed.lineStart > parsed.lineEnd) {
          evidence.links.push({ ...l, status: "bad-line", totalLines: total });
          job.find("link", {
            say: "link.line",
            vars: { target: l.target, lines: total, line: l.line },
            where: { file: docPath, line: l.line, target: l.target, totalLines: total },
            place: line(l.line), key: l.target,
          });
          continue;
        }
      }
      if (parsed.anchor) {
        const hit = targetDoc.anchors.find((a) => a.slug === parsed.anchor);
        if (!hit) {
          const near = findNearestAnchor(parsed.anchor, targetDoc.anchors);
          evidence.links.push({ ...l, status: "missing-anchor", nearest: near });
          if (near) {
            job.find("link", {
              say: "link.anchor",
              vars: { target: l.target, file: targetDoc.name, line: l.line, nearest: `#${near.slug} (${near.title}, ${line(near.line)})` },
              where: { file: docPath, line: l.line, target: l.target, nearest: near },
              place: line(l.line), key: l.target,
            });
          } else {
            job.find("link", {
              say: "link.anchorNone",
              vars: { target: l.target, file: targetDoc.name, line: l.line },
              where: { file: docPath, line: l.line, target: l.target },
              place: line(l.line), key: l.target,
            });
          }
          continue;
        }
      }
      evidence.links.push({ ...l, status: "ok", resolved: targetDoc.name });
    }
  }

  await job.file("evidence.json", JSON.stringify(evidence, null, 2));
}
