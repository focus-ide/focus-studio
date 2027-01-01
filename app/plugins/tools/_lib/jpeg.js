// A canvas as a JPEG whose colours are as fine as its light (4:4:4). The browser's own encoder keeps one colour for four points: thin coloured lines - wires, marked edges, small words - become smudges in it.
// Plain baseline JPEG with the tables of the standard (ITU T.81, annex K).
const ORDER = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const LIGHT = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const COLOUR = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, ...Array(38).fill(99)];
const bytes = (hex) => hex.match(/../g).map((x) => parseInt(x, 16)), run = (n) => Array.from({ length: n }, (_, i) => i);
/** How many codes there are of each length, and what they stand for. */
const CODES = {
  dc: [[[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], run(12)], [[0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], run(12)]],
  ac: [[[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125], bytes("01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa")],
    [[0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119], bytes("000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa")]],
};
/** The code of each value and how long it is. */
function codesOf([lengths, values]) {
  const code = new Uint16Array(256), long = new Uint8Array(256);
  for (let l = 0, next = 0, k = 0; l < 16; l++, next <<= 1) for (let i = 0; i < lengths[l]; i++, k++) { code[values[k]] = next++; long[values[k]] = l + 1; }
  return { code, long };
}
const DC = CODES.dc.map(codesOf), AC = CODES.ac.map(codesOf);
const COS = Float32Array.from({ length: 64 }, (_, i) => { const u = i >> 3, x = i & 7; return (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16); });

/** { width, height, data: RGBA } as the bytes of a JPEG; what is see-through lies on black. quality: 1 to 100. */
export function jpegOf({ width: w, height: h, data }, quality = 92) {
  const k = quality < 50 ? 5000 / quality : 200 - quality * 2, tables = [LIGHT, COLOUR].map((t) => t.map((q) => Math.min(255, Math.max(1, Math.floor((q * k + 50) / 100)))));
  let out = new Uint8Array(Math.max(4096, (w * h) >> 2)), at = 0, bits = 0, held = 0;
  const byte = (b) => { if (at === out.length) { const more = new Uint8Array(out.length * 2); more.set(out); out = more; } out[at++] = b; };
  const two = (n) => { byte(n >> 8); byte(n & 255); }, part = (mark, body) => { two(0xff00 | mark); two(body.length + 2); body.forEach(byte); };
  const put = (code, long) => { held = (held << long) | code; bits += long; while (bits >= 8) { const b = (held >> (bits - 8)) & 255; byte(b); if (b === 255) byte(0); bits -= 8; } held &= (1 << bits) - 1; };
  two(0xffd8);
  part(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  tables.forEach((t, i) => part(0xdb, [i, ...ORDER.map((n) => t[n])]));
  part(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]); // (0x11: each of the three as fine as the others)
  for (const i of [0, 1]) { part(0xc4, [i, ...CODES.dc[i].flat()]); part(0xc4, [16 | i, ...CODES.ac[i].flat()]); }
  part(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]);
  const cells = [0, 1, 2].map(() => new Float32Array(64)), mid = new Float32Array(64), flat = new Int16Array(64), last = [0, 0, 0], sizeOf = (n) => 32 - Math.clz32(Math.abs(n));
  const value = (n, size) => put(n < 0 ? n + (1 << size) - 1 : n, size);
  const block = (c) => {
    const px = cells[c], sort = c ? 1 : 0, q = tables[sort], ac = AC[sort];
    for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) { let s = 0; for (let x = 0; x < 8; x++) s += px[y * 8 + x] * COS[u * 8 + x]; mid[y * 8 + u] = s; }
    for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let s = 0; for (let y = 0; y < 8; y++) s += mid[y * 8 + u] * COS[v * 8 + y]; flat[v * 8 + u] = Math.round(s / q[v * 8 + u]); }
    const step = flat[0] - last[c], size = sizeOf(step);
    last[c] = flat[0];
    put(DC[sort].code[size], DC[sort].long[size]);
    if (size) value(step, size);
    let none = 0;
    for (let i = 1; i < 64; i++) {
      const n = flat[ORDER[i]];
      if (!n) { none++; continue; }
      for (; none > 15; none -= 16) put(ac.code[0xf0], ac.long[0xf0]);
      const s = sizeOf(n), both = (none << 4) | s;
      put(ac.code[both], ac.long[both]);
      value(n, s);
      none = 0;
    }
    if (none) put(ac.code[0], ac.long[0]);
  };
  for (let top = 0; top < h; top += 8) for (let left = 0; left < w; left += 8) {
    for (let i = 0; i < 64; i++) { // (past the edge its last point goes on)
      const p = (Math.min(h - 1, top + (i >> 3)) * w + Math.min(w - 1, left + (i & 7))) * 4, a = data[p + 3] / 255, r = data[p] * a, g = data[p + 1] * a, b = data[p + 2] * a;
      cells[0][i] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
      cells[1][i] = -0.168736 * r - 0.331264 * g + 0.5 * b;
      cells[2][i] = 0.5 * r - 0.418688 * g - 0.081312 * b;
    }
    block(0); block(1); block(2);
  }
  if (bits) put((1 << (8 - bits)) - 1, 8 - bits);
  two(0xffd9);
  return out.slice(0, at);
}
