// Samples for tables: CSV/TSV/JSON/XLSX comparisons, missing/extra/duplicate/mismatched rows, total drift, normalized & ambiguous keys, unchecked formulas & keys.
import { deflateRawSync } from "node:zlib";

/** Build a tiny valid uncompressed/deflated ZIP (XLSX) archive from { name: string|Buffer } entries. */
function makeZip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  const crc32 = (buf) => {
    let c = -1;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (~c) >>> 0;
  };
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const comp = deflateRawSync(raw);
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(raw);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + comp.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

/** Build a minimal valid single-sheet XLSX workbook from rows. Supports `{ f, v }` formulas and `{ v, s }` styled cells (`s=1` date, `s=2` percent). */
function makeXlsx(rows, sheetName = "Sheet1") {
  const xmlEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const colName = (c) => String.fromCharCode(65 + c);
  const rowXml = rows.map((r, ri) => {
    const cells = r.map((val, ci) => {
      const ref = `${colName(ci)}${ri + 1}`;
      if (val && typeof val === "object" && "f" in val) {
        return `<c r="${ref}"><f>${xmlEsc(val.f)}</f>${val.v !== undefined ? `<v>${val.v}</v>` : ""}</c>`;
      }
      if (val && typeof val === "object" && "s" in val) {
        return `<c r="${ref}" s="${val.s}"><v>${val.v}</v></c>`;
      }
      if (typeof val === "number") return `<c r="${ref}"><v>${val}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(val)}</t></is></c>`;
    }).join("");
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join("");

  return makeZip({
    "xl/workbook.xml": `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/styles.xml": `<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="10"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`,
  });
}

const BASE_CSV = `id,name,qty,amount
101,Hammer,2,30.00
102,Wrench,5,75.50
103,Pliers,3,44.50
`;

const xlsxOf = (when) => makeXlsx([["id", "at"], [1, { v: when, s: 1 }]]);
/** Names through the shared table of strings, whose first one is empty, and an empty row between them. */
const sharedNames = () => {
  const part = (body) => `<?xml version="1.0"?>${body}`, ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  return makeZip({
    "xl/workbook.xml": part(`<workbook ${ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": part('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/sharedStrings.xml": part(`<sst ${ns}><si/><si><t>id</t></si><si><t>name</t></si><si><t>Hammer</t></si><si><t>Wrench</t></si></sst>`),
    "xl/worksheets/sheet1.xml": part(`<worksheet ${ns}><sheetData><row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" t="s"><v>2</v></c></row><row r="2"/><row r="3"><c r="A3"><v>1</v></c><c r="B3" t="s"><v>3</v></c></row><row r="4"><c r="A4"><v>2</v></c><c r="B4" t="s"><v>4</v></c></row></sheetData></worksheet>`),
  });
};

export default [
  {
    name: "the same day at another hour in an XLSX",
    make: async (kit) => [`before=${await kit.file("a.xlsx", xlsxOf(46024.25))}`, `after=${await kit.file("b.xlsx", xlsxOf(46024.75))}`],
    set: { key: ["id"] },
    expect: { verdict: "fault", finds: { mismatched: 1 } },
  },
  {
    name: "shared strings with an empty one among them, and an empty row",
    make: async (kit) => [`before=${await kit.file("a.csv", "id,name\n1,Hammer\n2,Wrench\n")}`, `after=${await kit.file("b.xlsx", sharedNames())}`],
    set: { key: ["id"], totals: false },
    expect: { verdict: "clean" },
  },
  {
    name: "a table that is not in UTF-8",
    make: async (kit) => [`before=${await kit.file("a.csv", BASE_CSV)}`, `after=${await kit.file("b.csv", Buffer.from([0x69, 0x64, 0x2c, 0xe8, 0xec, 0xff, 0x0a, 0x31, 0x2c, 0xe4, 0xe0]))}`],
    expect: { verdict: "partly", unchecked: ["missing", "totals"] },
  },
  {
    name: "clean reordered CSV with identical rows and formatted numbers",
    make: async (kit) => [
      `before=${await kit.file("a.csv", BASE_CSV)}`,
      // Reordered rows + comma decimal equivalent ("75,5" == "75.50") + semicolon delimiter -> clean!
      `after=${await kit.file("b.csv", `id;name;qty;amount\n103;Pliers;3;44,5\n101;Hammer;2;30\n102;Wrench;5;75,50\n`)}`,
    ],
    set: { key: ["id"] },
    expect: { verdict: "clean" },
  },
  {
    name: "clean cross-format comparison between CSV and XLSX",
    make: async (kit) => [
      `before=${await kit.file("a.csv", BASE_CSV)}`,
      `after=${await kit.file("b.xlsx", makeXlsx([
        ["id", "name", "qty", "amount"],
        [101, "Hammer", 2, 30],
        [102, "Wrench", 5, 75.5],
        [103, "Pliers", 3, 44.5],
      ]))}`,
    ],
    set: { key: ["id"] },
    expect: { verdict: "clean" },
  },
  {
    name: "missing row caught by missing and totals",
    make: async (kit) => [
      `before=${await kit.file("a.csv", BASE_CSV)}`,
      `after=${await kit.file("b.csv", `id,name,qty,amount\n101,Hammer,2,30.00\n102,Wrench,5,75.50\n`)}`,
    ],
    set: { key: ["id"] },
    expect: { verdict: "fault", finds: { missing: 1, totals: 2 } },
  },
  {
    name: "extra row caught by extra (and ignored under append preset)",
    make: async (kit) => [
      `before=${await kit.file("a.csv", BASE_CSV)}`,
      `after=${await kit.file("b.csv", `${BASE_CSV}104,Saw,0,0.00\n`)}`,
    ],
    set: { key: ["id"] },
    expect: { verdict: "look", finds: { extra: 1 } },
  },
  {
    name: "extra row allowed under append preset",
    make: async (kit) => [
      `before=${await kit.file("a.csv", BASE_CSV)}`,
      `after=${await kit.file("b.csv", `${BASE_CSV}104,Saw,0,0.00\n`)}`,
    ],
    set: { preset: "append", key: ["id"] },
    expect: { verdict: "clean" },
  },
  {
    name: "duplicate key in after caught by duplicates",
    make: async (kit) => [
      `before=${await kit.file("a.csv", BASE_CSV)}`,
      `after=${await kit.file("b.csv", `${BASE_CSV}101,Hammer,2,30.00\n`)}`,
    ],
    set: { key: ["id"], totals: false },
    expect: { verdict: "fault", finds: { duplicates: 1 } },
  },
  {
    name: "swapped/misjoined values on same total caught by mismatched",
    make: async (kit) => [
      `before=${await kit.file("a.csv", BASE_CSV)}`,
      // Total stays identical (150.00), but Hammer and Wrench amounts got swapped during bad join!
      `after=${await kit.file("b.csv", `id,name,qty,amount\n101,Hammer,2,75.50\n102,Wrench,5,30.00\n103,Pliers,3,44.50\n`)}`,
    ],
    set: { key: ["id"] },
    expect: { verdict: "fault", finds: { mismatched: 2 } },
  },
  {
    name: "key format drift 001,50 vs 1.50 caught by fuzzy",
    make: async (kit) => [
      `before=${await kit.file("a.json", JSON.stringify([{ code: "001,50", amount: 10 }, { code: "002,00", amount: 20 }]))}`,
      `after=${await kit.file("b.json", JSON.stringify([{ code: "1.50", amount: 10 }, { code: "2", amount: 20 }]))}`,
    ],
    set: { key: ["code"] },
    expect: { verdict: "look", finds: { fuzzy: 2 } },
  },
  {
    name: "ambiguous colliding keys after normalization are never guessed",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `code,amount\n001,10\n1,20\n`)}`,
      `after=${await kit.file("b.csv", `code,amount\n01,15\n1.0,15\n`)}`,
    ],
    set: { key: ["code"], totals: false },
    expect: { verdict: "fault", finds: { duplicates: 2, fuzzy: 1, missing: 2, extra: 2 } },
  },
  {
    name: "column sum drift caught by totals under totalsOnly preset",
    make: async (kit) => [
      `before=${await kit.file("a.tsv", `item\tamount\nA\t100.00\nB\t200.00\n`)}`,
      `after=${await kit.file("b.tsv", `item\tamount\nA\t100.00\nB\t195.00\n`)}`,
    ],
    set: { preset: "totalsOnly" },
    expect: { verdict: "fault", finds: { totals: 1 } },
  },
  {
    name: "auto-detected id key works when only one identifier column exists",
    make: async (kit) => [
      `before=${await kit.file("a.csv", BASE_CSV)}`,
      `after=${await kit.file("b.csv", BASE_CSV)}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "ambiguous key columns without set.key report unchecked instead of guessing",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `col_a,col_b,amount\nA1,B1,10\nA2,B2,20\n`)}`,
      `after=${await kit.file("b.csv", `col_a,col_b,amount\nA1,B1,10\nA2,B2,20\n`)}`,
    ],
    expect: { verdict: "partly", unchecked: ["missing", "extra", "duplicates", "mismatched", "fuzzy"] },
  },
  {
    name: "XLSX with uncached formula reports unchecked totals instead of silent zero",
    make: async (kit) => [
      `before=${await kit.file("a.xlsx", makeXlsx([["id", "amount"], [1, 10], [2, 20]]))}`,
      `after=${await kit.file("b.xlsx", makeXlsx([["id", "amount"], [1, 10], [2, { f: "B2*2" }]]))}`,
    ],
    set: { key: ["id"], only: ["totals"] },
    expect: { verdict: "partly", unchecked: ["totals"] },
  },
  {
    name: "corrupt JSON table reports unchecked",
    make: async (kit) => [
      `before=${await kit.file("a.json", "{broken json")}`,
      `after=${await kit.file("b.json", "[]")}`,
    ],
    expect: { verdict: "partly", unchecked: ["missing", "extra", "duplicates", "mismatched", "fuzzy", "totals"] },
  },
  {
    name: "composite key with pipe characters does not collide",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `k1,k2,val\n"A | B",C,10\n`)}`,
      `after=${await kit.file("b.csv", `k1,k2,val\nA,"B | C",10\n`)}`,
    ],
    set: { key: ["k1", "k2"], totals: false },
    expect: { verdict: "fault", finds: { missing: 1, extra: 1 } },
  },
  {
    name: "dropped column caught by mismatched and marks explicit sums unchecked",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `id,price,qty\n1,50,2\n`)}`,
      `after=${await kit.file("b.csv", `id,qty\n1,2\n`)}`,
    ],
    set: { key: ["id"], sums: ["price", "qty"] },
    expect: { verdict: "fault", finds: { mismatched: 1 }, unchecked: ["totals"] },
  },
  {
    name: "XLSX with empty <v></v> formula tag reports unchecked under only mismatched",
    make: async (kit) => [
      `before=${await kit.file("a.xlsx", makeXlsx([["id", "amount"], [1, { f: "1+1", v: "" }]]))}`,
      `after=${await kit.file("b.xlsx", makeXlsx([["id", "amount"], [1, { f: "2+2", v: "" }]]))}`,
    ],
    set: { key: ["id"], only: ["mismatched"] },
    expect: { verdict: "partly", unchecked: ["mismatched"] },
  },
  {
    name: "64-bit integer values beyond MAX_SAFE_INTEGER are not treated as equal",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `id,big\n1,9007199254740992\n`)}`,
      `after=${await kit.file("b.csv", `id,big\n1,9007199254740993\n`)}`,
    ],
    set: { key: ["id"], totals: false },
    expect: { verdict: "fault", finds: { mismatched: 1 } },
  },
  {
    name: "duplicate header and extra trailing CSV cell caught by mismatched",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `id,val\n1,10\n`)}`,
      `after=${await kit.file("b.csv", `id,val,val\n1,10,20,30\n`)}`,
    ],
    set: { key: ["id"], totals: false },
    expect: { verdict: "fault", finds: { mismatched: 2 } },
  },
  {
    name: "ignoreColumns skips intentional timestamp changes",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `id,amount,updated\n1,10,2026-01-01\n`)}`,
      `after=${await kit.file("b.csv", `id,amount,updated\n1,10,2026-02-01\n`)}`,
    ],
    set: { key: ["id"], ignoreColumns: ["updated"] },
    expect: { verdict: "clean" },
  },
  {
    name: "accounting negatives (50.00), currency $30.00, and trailing minus 50.00- match cleanly",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `id,amount\n1,-50.00\n2,30.00\n3,-15.50\n`)}`,
      `after=${await kit.file("b.csv", `id,amount\n1,(50.00)\n2,$30.00\n3,15.50-\n`)}`,
    ],
    set: { key: ["id"] },
    expect: { verdict: "clean" },
  },
  {
    name: "partially numeric column under totalsOnly reports unchecked instead of silent clean",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `item,col\n1,A\n2,B\n`)}`,
      `after=${await kit.file("b.csv", `item,col\n1,999.00\n2,B\n`)}`,
    ],
    set: { preset: "totalsOnly" },
    expect: { verdict: "partly", unchecked: ["totals"] },
  },
  {
    name: "leading-zero barcode 00123 vs 123 and version 1.10 vs 1.1 caught by mismatched; fuzzy:false does not merge keys",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `id,barcode,version\n00123,00456,1.10\n100,00789,2.0\n`)}`,
      `after=${await kit.file("b.csv", `id,barcode,version\n123,00456,1.10\n100,789,2.00\n`)}`,
    ],
    set: { key: ["id"], fuzzy: false, totals: false },
    expect: { verdict: "fault", finds: { missing: 1, extra: 1, mismatched: 2 } },
  },
  {
    name: "column-wide separator handles 12,345 vs 12,345.00 cleanly while ambiguous 1,234 vs 1.234 is caught",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `id,ok_col,amb_col\n1,"12,345","1,234"\n2,"12,345.00","1,234"\n`)}`,
      `after=${await kit.file("b.csv", `id,ok_col,amb_col\n1,"12,345.00","1.234"\n2,"12,345.00","1.234"\n`)}`,
    ],
    set: { key: ["id"], totals: false },
    expect: { verdict: "fault", finds: { mismatched: 2 } },
  },
  {
    name: "XLSX styles.xml dates (46024 == 2026-01-02), percents (0.15 == 15%), 15 sig figs and scientific notation match CSV cleanly",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `id,dt,rate,f,sci\n1,2026-01-02,15%,0.3,0.001\n`)}`,
      `after=${await kit.file("b.xlsx", makeXlsx([
        ["id", "dt", "rate", "f", "sci"],
        [1, { v: 46024, s: 1 }, { v: 0.15, s: 2 }, 0.30000000000000004, "1E-3"],
      ]))}`,
    ],
    set: { key: ["id"] },
    expect: { verdict: "clean" },
  },
  {
    name: "identical tables with distinct keys ab and AB pass cleanly without false duplicates.collide",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `code,val\nab,10\nAB,20\n`)}`,
      `after=${await kit.file("b.csv", `code,val\nab,10\nAB,20\n`)}`,
    ],
    set: { key: ["code"] },
    expect: { verdict: "clean" },
  },
  {
    name: "auto-detected id key is excluded from automatic totals when a row is missing",
    make: async (kit) => [
      `before=${await kit.file("a.csv", `id,amount\n101,10\n102,20\n`)}`,
      `after=${await kit.file("b.csv", `id,amount\n101,10\n`)}`,
    ],
    expect: { verdict: "fault", finds: { missing: 1, totals: 1 } },
  },
];
