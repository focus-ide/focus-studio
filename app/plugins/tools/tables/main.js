// Compare two tables (CSV, TSV, JSON, XLSX): missing, extra, duplicate, mismatched rows, column total deltas, and normalized/ambiguous key matching.
import { inflateRawSync } from "node:zlib";
import { plainText } from "../_lib/text.js";

const extOf = (p) => { const i = p.lastIndexOf("."); return i < 0 ? "" : p.slice(i).toLowerCase(); };
const baseOf = (p) => p.replace(/^.*[\\/]/, "");

// ---------- CSV / TSV parser (RFC 4180) ----------

function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).slice(0, 8).filter((l) => l.trim().length > 0);
  const candidates = [",", ";", "\t"];
  let best = ",", bestScore = -1;
  for (const delim of candidates) {
    const counts = sample.map((line) => {
      let inQ = false, c = 0;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') inQ = !inQ;
        else if (!inQ && ch === delim) c++;
      }
      return c;
    });
    const min = Math.min(...counts), max = Math.max(...counts);
    if (min > 0 && min === max && min > bestScore) { bestScore = min; best = delim; }
    else if (max > 0 && bestScore < 0) { best = delim; bestScore = 0; }
  }
  return best;
}

function parseDelimited(rawText, delimiterSetting, ext) {
  const text = rawText.replace(/^\uFEFF/, "");
  const delim = delimiterSetting !== "auto" ? delimiterSetting : ext === ".tsv" ? "\t" : detectDelimiter(text);
  const rows = [];
  let row = [], cell = "", inQ = false, lineNum = 1, rowStartLine = 1;
  const finishRow = () => {
    row.push(cell); cell = "";
    if (row.some((v) => v !== "")) rows.push({ line: rowStartLine, cells: row });
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQ = false;
      } else {
        if (ch === "\n") lineNum++;
        cell += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === delim) {
      row.push(cell); cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      finishRow();
      lineNum++;
      rowStartLine = lineNum;
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) finishRow();
  if (!rows.length) return { headers: [], dupHeaders: [], extraCellRows: [], rows: [], uncachedCols: new Set(), sheets: null };

  const rawHeaders = rows[0].cells.map((h) => h.trim());
  const seenH = new Set(), dupHeaders = [], headers = [];
  for (const h of rawHeaders) {
    if (seenH.has(h)) dupHeaders.push(h);
    seenH.add(h);
    headers.push(h);
  }
  const extraCellRows = [];
  const data = rows.slice(1).map((r) => {
    if (r.cells.length > headers.length) extraCellRows.push({ line: r.line, got: r.cells.length, expected: headers.length });
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (!(headers[c] in obj)) obj[headers[c]] = r.cells[c] ?? "";
    }
    return { line: r.line, values: obj, colCount: r.cells.length };
  });
  return { headers: [...seenH], dupHeaders, extraCellRows, rows: data, uncachedCols: new Set(), sheets: null };
}

// ---------- JSON parser ----------

function parseJsonTable(rawText) {
  const parsed = JSON.parse(rawText.replace(/^\uFEFF/, ""));
  if (!Array.isArray(parsed)) throw new Error("JSON table must be an array of row objects");
  if (!parsed.length) return { headers: [], dupHeaders: [], extraCellRows: [], rows: [], uncachedCols: new Set(), sheets: null };
  const headerSet = new Set();
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("JSON table rows must be flat objects");
    for (const k of Object.keys(item)) headerSet.add(k);
  }
  const headers = [...headerSet];
  const rows = parsed.map((item, idx) => {
    const obj = {};
    for (const h of headers) {
      const v = item[h];
      obj[h] = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    }
    return { line: idx + 1, values: obj, colCount: Object.keys(item).length };
  });
  return { headers, dupHeaders: [], extraCellRows: [], rows, uncachedCols: new Set(), sheets: null };
}

// ---------- Minimal self-contained XLSX (ZIP + XML) parser ----------

function unzipEntries(bytes) {
  const buf = Buffer.from(bytes);
  // Find End of Central Directory (PK\x05\x06)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("invalid XLSX archive");
  const total = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  let off = cdOffset;
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString("utf8");
    off += 46 + nameLen + extraLen + commentLen;

    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const slice = buf.subarray(dataStart, dataStart + compSize);
    entries.set(name, method === 0 ? slice : method === 8 ? inflateRawSync(slice, { maxOutputLength: 2 ** 29 }) : null);
  }
  return entries;
}

const unescapeXml = (s) => s
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, "&");

function colLettersToIndex(letters) {
  let idx = 0;
  for (const ch of letters.toUpperCase()) idx = idx * 26 + (ch.charCodeAt(0) - 64);
  return idx - 1;
}

function parseXlsx(bytes, sheetOpt) {
  const entries = unzipEntries(bytes);
  const wbXml = entries.get("xl/workbook.xml")?.toString("utf8") ?? "";
  const relsXml = entries.get("xl/_rels/workbook.xml.rels")?.toString("utf8") ?? "";

  const relMap = new Map();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
    const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && target) relMap.set(id, target.replace(/^\/?/, "").startsWith("xl/") ? target.replace(/^\/?/, "") : `xl/${target.replace(/^\/?/, "")}`);
  }

  const sheets = [];
  for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unescapeXml(/\bname="([^"]+)"/.exec(m[0])?.[1] ?? `Sheet${sheets.length + 1}`);
    const rid = /\br:id="([^"]+)"/.exec(m[0])?.[1];
    const path = (rid && relMap.get(rid)) || `xl/worksheets/sheet${sheets.length + 1}.xml`;
    sheets.push({ name, path });
  }
  if (!sheets.length) throw new Error("XLSX workbook has no worksheets");

  let chosen = sheets[0];
  if (sheetOpt) {
    const byName = sheets.find((s) => s.name === sheetOpt);
    const byIdx = /^\d+$/.test(sheetOpt) ? sheets[Number(sheetOpt) - 1] : null;
    chosen = byName ?? byIdx;
    if (!chosen) throw new Error(`worksheet "${sheetOpt}" not found (available: ${sheets.map((s) => s.name).join(", ")})`);
  }

  // Parse styles.xml for Excel number formats (dates, percents)
  const date1904 = /\bdate1904="(?:1|true)"/i.test(wbXml);
  const styleKinds = []; // index = xf index -> "date" | "percent" | "normal"
  const stylesXml = entries.get("xl/styles.xml")?.toString("utf8");
  if (stylesXml) {
    const customFmts = new Map();
    for (const m of stylesXml.matchAll(/<numFmt\b[^>]*>/g)) {
      const id = Number(/\bnumFmtId="(\d+)"/.exec(m[0])?.[1]);
      const code = unescapeXml(/\bformatCode="([^"]*)"/.exec(m[0])?.[1] ?? "");
      if (Number.isFinite(id)) customFmts.set(id, code);
    }
    const cellXfsBody = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? "";
    for (const m of cellXfsBody.matchAll(/<xf\b[^>]*>/g)) {
      const id = Number(/\bnumFmtId="(\d+)"/.exec(m[0])?.[1] ?? 0);
      const code = customFmts.get(id) ?? "";
      const cleanCode = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "");
      if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (code && /[ymd]/i.test(cleanCode) && !/[#0]/.test(cleanCode))) {
        styleKinds.push("date");
      } else if (id === 9 || id === 10 || cleanCode.includes("%")) {
        styleKinds.push("percent");
      } else {
        styleKinds.push("normal");
      }
    }
  }

  const excelSerialToIso = (serial) => {
    const n = Number(serial);
    if (!Number.isFinite(n)) return null;
    const baseUtc = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const seconds = Math.round(n * 86400), d = new Date(baseUtc + seconds * 1000);
    if (Number.isNaN(d.getTime())) return null;
    const [day, time] = d.toISOString().slice(0, 19).split("T");
    // a cell with a time of day: 0.5 is noon of no day at all
    return seconds % 86400 === 0 && n >= 1 ? day : n < 1 ? time : `${day} ${time}`;
  };

  // Parse shared strings table if present
  const shared = [];
  const ssXml = entries.get("xl/sharedStrings.xml")?.toString("utf8");
  if (ssXml) {
    for (const si of ssXml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) {  // (an empty one keeps its number)
      const parts = [...(si[1] ?? "").replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1]));
      shared.push(parts.join(""));
    }
  }

  const sheetXml = entries.get(chosen.path)?.toString("utf8");
  if (!sheetXml) throw new Error(`worksheet XML "${chosen.path}" missing from XLSX`);

  const grid = [];
  let maxCol = 0;
  const uncachedColIndices = new Set();
  for (const rm of sheetXml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rNum = Number(/\br="(\d+)"/.exec(rm[1])?.[1] ?? grid.length + 1);
    const rowCells = new Map();
    let curCol = 0, hasContent = false;
    for (const cm of (rm[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[2] ?? "";
      const ref = /\br="([A-Z]+)\d+"/i.exec(attrs)?.[1];
      const col = ref ? colLettersToIndex(ref) : curCol;
      curCol = col + 1;
      if (col + 1 > maxCol) maxCol = col + 1;

      const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? "";
      const styleIdx = Number(/\bs="(\d+)"/.exec(attrs)?.[1] ?? -1);
      const kind = styleIdx >= 0 ? (styleKinds[styleIdx] ?? "normal") : "normal";
      const hasFormula = /<f\b/.test(body);
      const valMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
      const rawV = valMatch ? valMatch[1].trim() : "";
      let val = "";
      if (type === "s" && rawV !== "") {
        val = shared[Number(rawV)] ?? "";
      } else if (type === "inlineStr") {
        val = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join("");
      } else if (type === "b" && rawV !== "") {
        val = rawV === "1" ? "true" : "false";
      } else if (rawV !== "") {
        const unesc = unescapeXml(rawV);
        if (!type && kind === "date") {
          val = excelSerialToIso(unesc) ?? unesc;
        } else if (!type && kind === "percent" && Number.isFinite(Number(unesc))) {
          val = `${Number((Number(unesc) * 100).toPrecision(15))}%`;
        } else {
          val = unesc;
        }
      } else if (hasFormula) {
        uncachedColIndices.add(col);
        hasContent = true;
      }
      if (val !== "") hasContent = true;
      rowCells.set(col, val);
    }
    if (hasContent) grid.push({ line: rNum, cells: rowCells });
  }

  if (!grid.length) return { headers: [], dupHeaders: [], extraCellRows: [], rows: [], uncachedCols: new Set(), nativeNum: true, sheets: sheets.length > 1 ? { names: sheets.map((s) => s.name), used: chosen.name } : null };
  const rawHeaders = [], seenH = new Set(), dupHeaders = [];
  for (let c = 0; c < maxCol; c++) {
    const h = (grid[0].cells.get(c) ?? `col_${c + 1}`).trim();
    if (seenH.has(h)) dupHeaders.push(h);
    seenH.add(h);
    rawHeaders.push(h);
  }
  const uncachedCols = new Set([...uncachedColIndices].map((c) => rawHeaders[c]).filter(Boolean));
  const rows = grid.slice(1).map((r) => {
    const obj = {};
    for (let c = 0; c < rawHeaders.length; c++) {
      if (!(rawHeaders[c] in obj)) obj[rawHeaders[c]] = r.cells.get(c) ?? "";
    }
    return { line: r.line, values: obj, colCount: r.cells.size };
  });
  return { headers: [...seenH], dupHeaders, extraCellRows: [], rows, uncachedCols, nativeNum: true, sheets: sheets.length > 1 ? { names: sheets.map((s) => s.name), used: chosen.name } : null };
}

async function loadTable(io, path, set) {
  const ext = extOf(path);
  if (ext === ".xlsx") return parseXlsx(await io.read(path), set.sheet);
  const text = await plainText(io, path);
  if (ext === ".json") return parseJsonTable(text);
  if (ext === ".csv" || ext === ".tsv") return parseDelimited(text, set.delimiter, ext);
  throw new Error(`unsupported table format "${ext}"`);
}

// ---------- Value & key normalization (column-wide separator detection, accounting negatives, currency, %, scientific notation) ----------

const NON_NUMERIC_HEADER = /^(?:ver(?:sion)?|rev(?:ision)?|sku|code|barcode|zip|postal|phone|tel|ean|upc|isbn|inn|kpp|snils|номер|код|версия|артикул|штрихкод)$/i;

/** Strip optional currency symbols, accounting parentheses "(50.00)", trailing minus "50.00-", and percent "%". */
function unwrapNumericToken(raw) {
  let s = String(raw ?? "").trim().replace(/\u2212/g, "-");
  if (!s) return null;
  let neg = false, isPct = false;
  if (s.startsWith("(") && s.endsWith(")")) { neg = true; s = s.slice(1, -1).trim(); }
  // Strip currency codes/symbols before or after number
  s = s.replace(/^(?:[$€£¥₽₴₸₹]|(?:USD|EUR|GBP|RUB|CHF)\s+)/i, "").replace(/(?:\s+(?:USD|EUR|GBP|RUB|CHF)|[$€£¥₽₴₸₹])$/i, "").trim();
  if (s.endsWith("%")) { isPct = true; s = s.slice(0, -1).trim(); }
  if (s.endsWith("-") && !s.startsWith("-") && !s.startsWith("+")) { neg = !neg; s = s.slice(0, -1).trim(); }
  else if (s.startsWith("-")) { neg = !neg; s = s.slice(1).trim(); }
  else if (s.startsWith("+")) { s = s.slice(1).trim(); }
  // Strip currency again in case it sat inside the sign, e.g. "-$50.00"
  s = s.replace(/^[$€£¥₽₴₸₹]\s*/, "").trim();
  s = s.replace(/[\u00A0\u202F ]/g, "");
  if (!s) return null;
  return { body: s, neg, isPct };
}

/** Detect numeric separator style ("us" = dot decimal, "eu" = comma decimal, "unknown") across a list of sample strings. */
function detectNumStyle(values, nativeNum = false) {
  if (nativeNum) return "us";
  let us = 0, eu = 0;
  for (const raw of values) {
    const u = unwrapNumericToken(raw);
    if (!u) continue;
    const b = u.body;
    if (/^[1-9]\d{0,2}(?:,\d{3})+\.\d+$/.test(b) || /^[1-9]\d{0,2}(?:,\d{3}){2,}$/.test(b) || /^\d+\.(?:\d{1,2}|\d{4,})$/.test(b) || /^0\.\d+$/.test(b)) us++;
    else if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(b) || /^[1-9]\d{0,2}(?:\.\d{3}){2,}$/.test(b) || /^\d+,(?:\d{1,2}|\d{4,})$/.test(b) || /^0,\d+$/.test(b)) eu++;
  }
  if (us > 0 && eu === 0) return "us";
  if (eu > 0 && us === 0) return "eu";
  if (us > 0 && eu > 0) return us >= eu ? "us" : "eu";
  return "unknown";
}

function buildColStyles(table) {
  const allVals = table.rows.flatMap((r) => table.headers.map((h) => r.values[h]));
  const tableStyle = detectNumStyle(allVals, Boolean(table.nativeNum));
  const styles = new Map();
  for (const h of table.headers) {
    const colStyle = detectNumStyle(table.rows.map((r) => r.values[h]), Boolean(table.nativeNum));
    styles.set(h, colStyle !== "unknown" ? colStyle : tableStyle);
  }
  return styles;
}

/** Parse a string into { dec, ambiguous, hasLeadingZero } using column-wide style, handling accounting (), currency, %, scientific notation, 15 sig figs, and preserving >53-bit ints. */
function parseCanonical(raw, style = "unknown", allowLeadingZero = false) {
  const u = unwrapNumericToken(raw);
  if (!u) return { dec: null, ambiguous: false, hasLeadingZero: false };
  const { body, neg, isPct } = u;
  const hasLeadingZero = /^0\d+$/.test(body);
  if (hasLeadingZero && !allowLeadingZero) return { dec: null, ambiguous: false, hasLeadingZero: true };

  let norm = null, isSci = false;
  // Scientific notation (e.g. 1E-3, 2.5e+4)
  if (/^\d+(?:[.,]\d+)?[eE][+-]?\d+$/.test(body)) {
    norm = body.replace(",", ".");
    isSci = true;
  } else if (/^[1-9]\d{0,2},\d{3}$/.test(body)) {
    if (style === "us") norm = body.replace(/,/g, "");
    else if (style === "eu") norm = body.replace(",", ".");
    else return { dec: null, ambiguous: true, hasLeadingZero: false };
  } else if (/^[1-9]\d{0,2}\.\d{3}$/.test(body)) {
    if (style === "eu") norm = body.replace(/\./g, "");
    else if (style === "us") norm = body;
    else return { dec: null, ambiguous: true, hasLeadingZero: false };
  } else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(body)) {
    norm = body.replace(/,/g, "");
  } else if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(body)) {
    norm = body.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+(?:\.\d+)?$/.test(body)) {
    norm = body;
  } else if (/^\d+,\d+$/.test(body)) {
    norm = body.replace(",", ".");
  }

  if (norm === null) return { dec: null, ambiguous: false, hasLeadingZero };

  // Handle scientific notation, percent scaling (/100), and 15-significant-digit IEEE float noise cleanup (0.30000000000000004 -> 0.3)
  // while preserving exact >15-digit plain integers (e.g. 64-bit IDs 9007199254740992 vs 9007199254740993)
  if (isSci || isPct || norm.includes(".")) {
    const val = Number((neg ? "-" : "") + norm) * (isPct ? 0.01 : 1);
    if (!Number.isFinite(val)) return { dec: null, ambiguous: false, hasLeadingZero };
    if (val === 0) return { dec: "0", ambiguous: false, hasLeadingZero };
    const cleanNum = Number(val.toPrecision(15));
    // Convert to fixed/plain decimal string without exponent when reasonable
    const s = String(cleanNum);
    return { dec: s, ambiguous: false, hasLeadingZero };
  }

  // Exact plain integer (preserves arbitrary precision > 53-bit)
  const intPart = norm.replace(/^0+/, "") || "0";
  if (intPart === "0") return { dec: "0", ambiguous: false, hasLeadingZero };
  return { dec: `${neg ? "-" : ""}${intPart}`, ambiguous: false, hasLeadingZero };
}

function canonicalDecimal(raw, style = "unknown", allowLeadingZero = false) {
  return parseCanonical(raw, style, allowLeadingZero).dec;
}

/** Parse a number safely into JS Number (returns { n, ambiguous }). */
function parseNumberInfo(raw, style = "unknown") {
  const res = parseCanonical(raw, style, false);
  if (res.ambiguous) return { n: null, ambiguous: true };
  if (res.dec === null) return { n: null, ambiguous: false };
  const digits = res.dec.replace(/[^0-9]/g, "");
  if (digits.length > 15 && !res.dec.includes(".") && !res.dec.includes("e")) return { n: null, ambiguous: false };
  const n = Number(res.dec);
  return { n: Number.isFinite(n) ? n : null, ambiguous: false };
}

/** Normalize a key part to detect near-matches like "001,50" vs "1.50" without losing precision on 64-bit IDs. */
function normalizeKeyPart(raw, style = "unknown") {
  const trimmed = String(raw ?? "").trim().replace(/\s+/g, " ");
  const res = parseCanonical(trimmed, style === "unknown" ? "us" : style, true);
  if (res.dec !== null) return `num:${res.dec}`;
  return trimmed.toLowerCase();
}

// Encode composite keys unambiguously as JSON arrays (so ["A | B", "C"] never collides with ["A", "B | C"])
const rawKeyOf = (row, cols) => JSON.stringify(cols.map((c) => String(row.values[c] ?? "")));
const normKeyOf = (row, cols, styles) => JSON.stringify(cols.map((c) => normalizeKeyPart(row.values[c], styles?.get(c) ?? "unknown")));
const displayKey = (jsonKey) => {
  try { const arr = JSON.parse(jsonKey); return Array.isArray(arr) ? arr.join(" | ") : String(jsonKey); }
  catch { return String(jsonKey); }
};

/** Determine whether a column is purely numeric across both tables (no text, no leading-zero codes, and not an ID/version header). */
function isNumericColumn(before, after, col, stylesB, stylesA) {
  if (NON_NUMERIC_HEADER.test(col.trim())) return false;
  let total = 0;
  for (const [tbl, st] of [[before, stylesB.get(col)], [after, stylesA.get(col)]]) {
    for (const r of tbl.rows) {
      const s = String(r.values[col] ?? "").trim();
      if (!s) continue;
      total++;
      const res = parseCanonical(s, st, false);
      if (res.hasLeadingZero || res.ambiguous || res.dec === null) return false;
    }
  }
  return total > 0;
}

/** Compare two non-key cell values; numeric equivalence is applied ONLY when the column is numeric and unambiguous. */
function valuesEqual(a, b, isNumCol, styleB, styleA) {
  const sa = String(a ?? "").trim(), sb = String(b ?? "").trim();
  if (sa === sb) return true;
  if (!isNumCol) return false;
  const da = canonicalDecimal(sa, styleB, false), db = canonicalDecimal(sb, styleA, false);
  if (da !== null && db !== null) return da === db;
  return false;
}

/** Auto-detect an unambiguous single key column when set.key is empty. Returns { cols } or { reason }. */
function detectKey(before, after, explicit) {
  if (explicit.length) {
    const ok = explicit.every((c) => before.headers.includes(c) && after.headers.includes(c));
    return ok ? { cols: explicit } : { reason: "missing-key-column" };
  }
  const shared = before.headers.filter((h) => after.headers.includes(h));
  const isUniqueNonEmpty = (table, col) => {
    const seen = new Set();
    for (const r of table.rows) {
      const v = String(r.values[col] ?? "").trim();
      if (!v || seen.has(v)) return false;
      seen.add(v);
    }
    return seen.size > 0;
  };
  const candidates = shared.filter((c) => isUniqueNonEmpty(before, c) && isUniqueNonEmpty(after, c));
  if (candidates.length === 1) return { cols: candidates };
  // If multiple unique columns exist, accept ONLY a single clear identifier name (id, key, code, sku)
  const idNamed = candidates.filter((c) => /^(?:id|key|code|sku|uuid|uid|№|код|артикул)$/i.test(c.trim()));
  if (idNamed.length === 1) return { cols: idNamed };
  return { reason: "ambiguous-key" };
}

/** Index a table by raw key and normalized key, detecting internal duplicates and normalization collisions. */
function indexTable(table, keyCols, styles) {
  const byRaw = new Map(), byNorm = new Map();
  for (const r of table.rows) {
    const rk = rawKeyOf(r, keyCols), nk = normKeyOf(r, keyCols, styles);
    if (!byRaw.has(rk)) byRaw.set(rk, []);
    byRaw.get(rk).push(r);
    if (!byNorm.has(nk)) byNorm.set(nk, []);
    byNorm.get(nk).push({ raw: rk, row: r });
  }
  const exactDups = [], normCollisions = [];
  for (const [rk, list] of byRaw) {
    if (list.length > 1) exactDups.push({ key: rk, count: list.length, rows: list.map((r) => r.line) });
  }
  for (const [nk, list] of byNorm) {
    const distinctRaw = [...new Set(list.map((x) => x.raw))];
    if (distinctRaw.length > 1) normCollisions.push({ norm: nk, raw: distinctRaw, rows: list.map((x) => x.row.line) });
  }
  return { byRaw, byNorm, exactDups, normCollisions };
}

export async function run(job) {
  const rowChecks = ["missing", "extra", "duplicates", "mismatched", "fuzzy"];
  const allChecks = [...rowChecks, "totals"];
  const beforePath = job.files.before[0], afterPath = job.files.after[0];
  const beforeName = baseOf(beforePath), afterName = baseOf(afterPath);
  const words = JSON.parse(await job.io.text(`${job.dir}/texts.json`)), row = (n) => `${(words[job.lang] ?? words.en)["at.row"]} ${n}`;

  let before, after;
  try {
    before = await loadTable(job.io, beforePath, job.set);
    after = await loadTable(job.io, afterPath, job.set);
  } catch (e) {
    for (const id of allChecks) job.unchecked(id, e.why ?? "unreadable");
    if (!e.why) job.fact("fact.reason", undefined, undefined, { file: before ? afterName : beforeName, why: e.message });
    return;
  }

  job.fact("fact.before", undefined, undefined, { file: beforeName, rows: before.rows.length, cols: before.headers.length });
  job.fact("fact.after", undefined, undefined, { file: afterName, rows: after.rows.length, cols: after.headers.length });
  if (before.sheets) job.fact("fact.sheets", undefined, undefined, { file: beforeName, sheets: before.sheets.names.join(", "), used: before.sheets.used });
  if (after.sheets) job.fact("fact.sheets", undefined, undefined, { file: afterName, sheets: after.sheets.names.join(", "), used: after.sheets.used });

  if (!before.headers.length || !after.headers.length) {
    for (const id of allChecks) job.unchecked(id, "empty-table");
    return;
  }

  const diffReport = { before: beforeName, after: afterName, missing: [], extra: [], duplicates: [], mismatched: [], fuzzy: [], totals: [] };
  const sharedCols = before.headers.filter((h) => after.headers.includes(h));
  const droppedCols = before.headers.filter((h) => !after.headers.includes(h) && !(job.set.ignoreColumns ?? []).includes(h));
  const allUncachedCols = new Set([...before.uncachedCols, ...after.uncachedCols]);
  const stylesB = buildColStyles(before), stylesA = buildColStyles(after);

  // Detect key early so auto-detected key columns (like id) are excluded from automatic totals
  const keyRes = detectKey(before, after, job.set.key ?? []);
  const excludedKeyCols = new Set([...(job.set.key ?? []), ...(keyRes.cols ?? [])]);

  // Structural header & row-width checks (duplicate headers, extra trailing cells, dropped columns)
  if (job.on("mismatched")) {
    for (const [file, tbl, side] of [[beforeName, before, "before"], [afterName, after, "after"]]) {
      for (const h of tbl.dupHeaders) {
        job.find("mismatched", { say: "mismatched.dupHeader", vars: { file, col: h }, where: { file, column: h }, place: `${file} · ${h}`, key: `${side} · ${h}` });
      }
      for (const er of tbl.extraCellRows) diffReport.mismatched.push({ file, row: er.line, cells: er.got, headers: er.expected });
      for (const er of tbl.extraCellRows.slice(0, 6)) {
        job.find("mismatched", { say: "mismatched.extraCell", vars: { file, row: er.line, got: er.got, expected: er.expected }, where: { file, row: er.line }, place: `${file}, ${row(er.line)}`, key: `${side} · cells` });
      }
      const more = tbl.extraCellRows.length - 6;
      if (more > 0) job.find("mismatched", { n: more, say: "mismatched.moreRows", vars: { file, more }, where: { file: "diff.json" }, key: `${side} · cells` });
    }
    for (const col of droppedCols) {
      diffReport.mismatched.push({ droppedColumn: col });
      job.find("mismatched", { say: "mismatched.col", vars: { col, before: beforeName, after: afterName }, where: { column: col }, place: col, key: col });
    }
  }

  // ---- 1. Totals check (independent of row key, excluding explicit or auto-detected key columns) ----
  if (job.on("totals")) {
    const explicitSums = job.set.sums ?? [];
    const missingExplicitSums = explicitSums.filter((c) => !sharedCols.includes(c));
    const partialNumericCols = [];
    const ambiguousFormatCols = [];
    const sumCols = explicitSums.length
      ? explicitSums.filter((c) => sharedCols.includes(c))
      : sharedCols.filter((col) => {
        if (excludedKeyCols.has(col) || NON_NUMERIC_HEADER.test(col.trim())) return false;
        const scan = (tbl, st) => {
          let nums = 0, amb = 0, nonEmpty = 0;
          for (const r of tbl.rows) {
            const s = String(r.values[col] ?? "").trim();
            if (!s) continue;
            nonEmpty++;
            const info = parseNumberInfo(s, st);
            if (info.ambiguous) amb++;
            else if (info.n !== null) nums++;
          }
          return { nums, amb, nonEmpty };
        };
        const sb = scan(before, stylesB.get(col)), sa = scan(after, stylesA.get(col));
        if (sb.amb > 0 || sa.amb > 0) { ambiguousFormatCols.push(col); return false; }
        const okB = sb.nonEmpty > 0 && sb.nums / sb.nonEmpty >= 0.9;
        const okA = sa.nonEmpty > 0 && sa.nums / sa.nonEmpty >= 0.9;
        if (okB && okA) return true;
        if (sb.nums > 0 || sa.nums > 0) partialNumericCols.push(col);
        return false;
      });

    const hasUncachedInTotals = sumCols.some((c) => allUncachedCols.has(c)) || (!sumCols.length && allUncachedCols.size > 0);
    if (missingExplicitSums.length) {
      job.unchecked("totals", "missing-sum-column");
      job.seen("totals", sumCols.length, explicitSums.length);
    }
    if (ambiguousFormatCols.length) {
      job.unchecked("totals", "ambiguous-number-format");
      job.seen("totals", sumCols.length, sumCols.length + ambiguousFormatCols.length + partialNumericCols.length);
    }
    if (partialNumericCols.length) {
      job.unchecked("totals", "partial-numeric-column");
      job.seen("totals", sumCols.length, sumCols.length + partialNumericCols.length + ambiguousFormatCols.length);
    }
    if (hasUncachedInTotals) {
      job.unchecked("totals", "uncached-formula");
    } else if (!sumCols.length && !partialNumericCols.length && !ambiguousFormatCols.length) {
      job.unchecked("totals", "no-numeric-columns");
    } else if (sumCols.length) {
      const { tol, rel } = job.of("totals");
      let skippedBad = 0, hadAmbiguous = false;
      for (const col of sumCols) {
        const sumOf = (tbl, st) => {
          let sum = 0;
          for (const r of tbl.rows) {
            const s = String(r.values[col] ?? "").trim();
            if (!s) continue;
            const info = parseNumberInfo(s, st);
            if (info.ambiguous) { hadAmbiguous = true; continue; }
            if (info.n === null) { skippedBad++; continue; }
            sum += info.n;
          }
          return sum;
        };
        const sb = sumOf(before, stylesB.get(col)), sa = sumOf(after, stylesA.get(col)), delta = sa - sb;
        const absDelta = Math.abs(delta);
        const relPct = Math.abs(sb) > 1e-12 ? (absDelta / Math.abs(sb)) * 100 : (absDelta > 0 ? 100 : 0);
        diffReport.totals.push({ col, before: sb, after: sa, delta });
        if (absDelta > tol && relPct > rel) {
          job.find("totals", {
            vars: { col, before: Number(sb.toFixed(4)), after: Number(sa.toFixed(4)), delta: Number(delta.toFixed(4)) },
            measured: Number(absDelta.toFixed(4)),
            limit: tol,
            where: { column: col, before: sb, after: sa, delta },
            place: col, key: col,
          });
        }
      }
      if (hadAmbiguous) job.unchecked("totals", "ambiguous-number-format");
      if (skippedBad > 0) job.unchecked("totals", "unparseable-numbers");
    }
  }

  // ---- 2. Row-level checks (require unambiguous key) ----
  const needRows = rowChecks.some((id) => job.on(id));
  if (needRows) {
    if (!keyRes.cols) {
      for (const id of rowChecks) job.unchecked(id, keyRes.reason);
    } else {
      const keyCols = keyRes.cols;
      job.fact("fact.key", undefined, undefined, { key: keyCols.join(" + ") });

      const idxB = indexTable(before, keyCols, stylesB);
      const idxA = indexTable(after, keyCols, stylesA);

      // 2a. Match exact raw keys first
      const matched = [];
      const unmatchedB = new Set(idxB.byRaw.keys());
      const unmatchedA = new Set(idxA.byRaw.keys());

      for (const rk of [...unmatchedB]) {
        if (unmatchedA.has(rk)) {
          if (idxB.byRaw.get(rk).length === 1 && idxA.byRaw.get(rk).length === 1) {
            matched.push({ key: rk, b: idxB.byRaw.get(rk)[0], a: idxA.byRaw.get(rk)[0] });
          }
          unmatchedB.delete(rk);
          unmatchedA.delete(rk);
        }
      }

      // 2b. Internal duplicates (fault) and normalization collisions ONLY on keys without an exact pair (look)
      if (job.on("duplicates")) {
        for (const [file, idx, unmatchedSet, side] of [[beforeName, idxB, unmatchedB, "before"], [afterName, idxA, unmatchedA, "after"]]) {
          for (const d of idx.exactDups) {
            const label = displayKey(d.key);
            diffReport.duplicates.push({ file, key: label, count: d.count, rows: d.rows });
            job.find("duplicates", {
              vars: { file, key: label, count: d.count, rows: d.rows.slice(0, 6).join(", ") },
              measured: d.count,
              limit: 1,
              where: { file, key: label, rows: d.rows },
              place: `${file}, ${row(d.rows[0])}`, key: `${side} · ${label}`,
            });
          }
          for (const c of idx.normCollisions) {
            // Only flag normalization collisions when at least one colliding raw key has no exact match in the other table
            if (!c.raw.some((rk) => unmatchedSet.has(rk))) continue;
            const rawLabels = c.raw.map(displayKey), normLabel = displayKey(c.norm);
            diffReport.duplicates.push({ file, norm: normLabel, raw: rawLabels, rows: c.rows });
            job.find("duplicates", {
              as: "look",
              say: "duplicates.collide",
              vars: { file, raw: rawLabels.map((x) => `"${x}"`).join(" / "), norm: normLabel, rows: c.rows.slice(0, 6).join(", ") },
              measured: c.raw.length,
              limit: 1,
              where: { file, norm: normLabel, raw: rawLabels, rows: c.rows },
              place: `${file}, ${row(c.rows.join(", "))}`, key: `${side} · ${normLabel} · written`,
            });
          }
        }
      }

      // 2c. Normalized (fuzzy) matching — ONLY when fuzzy check is enabled; aggregate into single finding with n
      if (job.on("fuzzy")) {
        const remNormB = new Map(), remNormA = new Map();
        for (const rk of unmatchedB) {
          const nk = normKeyOf(idxB.byRaw.get(rk)[0], keyCols, stylesB);
          if (!remNormB.has(nk)) remNormB.set(nk, []);
          remNormB.get(nk).push(rk);
        }
        for (const rk of unmatchedA) {
          const nk = normKeyOf(idxA.byRaw.get(rk)[0], keyCols, stylesA);
          if (!remNormA.has(nk)) remNormA.set(nk, []);
          remNormA.get(nk).push(rk);
        }

        const fuzzyPairs = [], fuzzyAmbiguous = [];
        for (const [nk, bKeys] of remNormB) {
          const aKeys = remNormA.get(nk);
          if (!aKeys) continue;
          if (bKeys.length === 1 && aKeys.length === 1 && idxB.byRaw.get(bKeys[0]).length === 1 && idxA.byRaw.get(aKeys[0]).length === 1) {
            const bk = bKeys[0], ak = aKeys[0], bDisp = displayKey(bk), aDisp = displayKey(ak), nDisp = displayKey(nk);
            const rec = { before: bDisp, after: aDisp, norm: nDisp, rowBefore: idxB.byRaw.get(bk)[0].line, rowAfter: idxA.byRaw.get(ak)[0].line, ambiguous: false };
            diffReport.fuzzy.push(rec);
            fuzzyPairs.push(rec);
            matched.push({ key: `${bDisp} (${aDisp})`, b: idxB.byRaw.get(bk)[0], a: idxA.byRaw.get(ak)[0] });
            unmatchedB.delete(bk);
            unmatchedA.delete(ak);
          } else {
            const bDisp = bKeys.map(displayKey), aDisp = aKeys.map(displayKey), nDisp = displayKey(nk);
            const rec = { before: bDisp, after: aDisp, norm: nDisp, ambiguous: true };
            diffReport.fuzzy.push(rec);
            fuzzyAmbiguous.push(rec);
          }
        }

        if (fuzzyPairs.length) {
          job.find("fuzzy", {
            n: fuzzyPairs.length,
            measured: fuzzyPairs.length,
            limit: 0,
            vars: { count: fuzzyPairs.length, sample: fuzzyPairs.slice(0, 5).map((x) => `"${x.before}"↔"${x.after}"`).join(", ") },
            where: { pairs: fuzzyPairs.slice(0, 50) },
            place: `${fuzzyPairs[0].before} ↔ ${fuzzyPairs[0].after}`, key: "pairs",
          });
        }
        if (fuzzyAmbiguous.length) {
          job.find("fuzzy", {
            n: fuzzyAmbiguous.length,
            say: "fuzzy.ambiguous",
            measured: fuzzyAmbiguous.length,
            limit: 0,
            vars: { count: fuzzyAmbiguous.length, sample: fuzzyAmbiguous.slice(0, 5).map((x) => `${x.norm} (${x.before.join("/")} vs ${x.after.join("/")})`).join("; ") },
            where: { ambiguous: fuzzyAmbiguous.slice(0, 50) },
            place: fuzzyAmbiguous[0].norm, key: "ambiguous",
          });
        }
      }

      // 2d. Missing & Extra rows
      if (unmatchedB.size) {
        const list = [...unmatchedB].map((k) => ({ key: displayKey(k), row: idxB.byRaw.get(k)[0].line }));
        diffReport.missing = list;
        if (job.on("missing")) {
          job.find("missing", {
            n: list.length,
            measured: list.length,
            limit: 0,
            vars: { count: list.length, file: afterName, sample: list.slice(0, 5).map((x) => `${x.key} (#${x.row})`).join(", ") },
            where: { file: afterPath, keys: list.slice(0, 50) },
            place: list[0].key, key: "missing",
          });
        }
      }

      if (unmatchedA.size) {
        const list = [...unmatchedA].map((k) => ({ key: displayKey(k), row: idxA.byRaw.get(k)[0].line }));
        diffReport.extra = list;
        if (job.on("extra")) {
          job.find("extra", {
            n: list.length,
            measured: list.length,
            limit: 0,
            vars: { count: list.length, file: afterName, sample: list.slice(0, 5).map((x) => `${x.key} (#${x.row})`).join(", ") },
            where: { file: afterPath, keys: list.slice(0, 50) },
            place: list[0].key, key: "extra",
          });
        }
      }

      // 2e. Mismatched / changed cells on matched rows (numeric equality only on clean numeric columns without leading zeros)
      if (job.on("mismatched")) {
        const ignoreSet = new Set([...keyCols, ...(job.set.ignoreColumns ?? [])]);
        const compareCols = sharedCols.filter((c) => !ignoreSet.has(c));
        const numericCols = new Set(compareCols.filter((c) => isNumericColumn(before, after, c, stylesB, stylesA)));
        if (compareCols.some((c) => allUncachedCols.has(c))) {
          job.unchecked("mismatched", "uncached-formula");
        }
        const changes = [];
        for (const m of matched) {
          const mKey = m.key.startsWith("[") ? displayKey(m.key) : m.key;
          for (const col of compareCols) {
            const vb = m.b.values[col] ?? "", va = m.a.values[col] ?? "";
            if (!valuesEqual(vb, va, numericCols.has(col), stylesB.get(col), stylesA.get(col))) {
              changes.push({ key: mKey, col, before: vb, after: va, row: m.a.line });
            }
          }
        }
        diffReport.mismatched.push(...changes);
        const limitShow = 12;
        for (const ch of changes.slice(0, limitShow)) {
          job.find("mismatched", {
            vars: { key: ch.key, col: ch.col, before: ch.before, after: ch.after, row: ch.row },
            where: { file: afterPath, key: ch.key, column: ch.col, row: ch.row, before: ch.before, after: ch.after },
            place: `${ch.key} · ${ch.col}, ${row(ch.row)}`, key: `${ch.key} · ${ch.col}`,
          });
        }
        if (changes.length > limitShow) {
          job.find("mismatched", {
            n: changes.length - limitShow,
            say: "mismatched.more",
            vars: { more: changes.length - limitShow },
            where: { file: "diff.json" }, key: "the rest",
          });
        }
      }
    }
  }

  await job.file("diff.json", JSON.stringify(diffReport, null, 2));
}
