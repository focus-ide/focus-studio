// Numbers of a picture that came by job.io.pixels(…, { raw: true }): the colour under a fully transparent point is still there.

/** One channel (0 r, 1 g, 2 b, 3 a) as numbers 0..1. */
export function channel(img, k) {
  const n = img.width * img.height, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = img.data[i * 4 + k] / 255;
  return out;
}

/** How a channel spreads: the levels below which 0.5% and 99.5% of the points lie. */
export function spread(img, k) {
  const hist = new Uint32Array(256), n = img.width * img.height;
  for (let i = 0; i < n; i++) hist[img.data[i * 4 + k]]++;
  let lo = -1, hi = -1, sum = 0;
  for (let v = 0; v < 256; v++) {
    sum += hist[v];
    if (lo < 0 && sum > n * 0.005) lo = v;
    if (hi < 0 && sum >= n * 0.995) hi = v;
  }
  return { lo, hi, range: hi - lo };
}

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** CIELAB of an sRGB colour given as bytes: a distance in it is about what an eye sees. */
export function lab(r, g, b) {
  const R = lin(r / 255), G = lin(g / 255), B = lin(b / 255);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Brightness as numbers 0..1. */
export function luma(img) {
  const n = img.width * img.height, out = new Float32Array(n), d = img.data;
  for (let i = 0; i < n; i++) out[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
  return out;
}

/** Half the size, each point the mean of four. */
export function half(v, w, h) {
  const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = 2 * y * w + 2 * x;
    out[y * W + x] = (v[i] + v[i + 1] + v[i + w] + v[i + w + 1]) / 4;
  }
  return { v: out, w: W, h: H };
}

/** A picture as a canvas, for drawing over. */
export function canvasOf(img, scale = 1) {
  const c = new OffscreenCanvas(Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale))), g = c.getContext("2d");
  const src = new OffscreenCanvas(img.width, img.height);
  src.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(img.data.buffer.slice(0)), img.width, img.height), 0, 0);
  g.imageSmoothingEnabled = scale < 1;
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
