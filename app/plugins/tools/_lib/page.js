// A tool in a hidden window of Focus (main/tools/envPage.ts): it can read pictures, sound and clips as a browser does, draw in 3D, and look at other pages.
import { Job } from "./job.js";
import { jpegOf } from "./jpeg.js";

const io = window.toolIo;
/** Another hidden window with a page in it: await w.eval("document.title"), w.shot(), w.log(), w.size(w, h), w.go(url), w.cdp(method, params), w.close(). */
const openWindow = async (o) => {
  const id = await io.open(o), call = (op) => (...a) => io.on(id, op, ...a);
  return { eval: call("eval"), shot: call("shot"), log: call("log"), size: call("size"), go: call("go"), cdp: call("cdp"), close: call("close") };
};
let gl;
/** The points of a picture as they are stored. A 2D canvas keeps a colour multiplied by its alpha: under alpha 0 nothing of it is left, under a small one little. */
const stored = (b) => {
  gl ??= new OffscreenCanvas(1, 1).getContext("webgl2");
  if (!gl) throw new Error("the colour under transparent points cannot be read here: there is no WebGL2");
  const most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if (b.width > most || b.height > most) throw new Error(`the picture is ${b.width}×${b.height}: more than ${most} points a side cannot be read raw here`);
  const out = new ImageData(b.width, b.height), t = gl.createTexture(), f = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, b);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  gl.readPixels(0, 0, b.width, b.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(out.data.buffer));
  const bad = gl.getError();
  gl.deleteFramebuffer(f); gl.deleteTexture(t);
  if (bad) throw new Error(`the points of the picture could not be read (WebGL ${bad})`);
  return out;
};
/** What Focus made of a model for Blender: its path, or why there is none. */
const glb = (made) => { if (made.error === undefined) return made.path; throw Object.assign(new Error(made.error), { missing: !!made.missing }); };
const ways = {
  /** What this Focus can do that an older one could not: a tool asks before it relies on it, job.io.can?.offlineUrl. rawPixels: pixels(p, { raw: true }); offlineUrl:
   *  window({ url, offline: true }) lets the page reach the server of url and no other. */
  can: { rawPixels: true, offlineUrl: true },
  read: io.read, exists: io.exists, list: io.list, write: io.write, window: openWindow,
  /** A .blend or .fbx as a .glb with its pictures inside, by the Blender Focus keeps running; anything else comes back as it is. It throws when that cannot be, in words
   *  for the user: job.unchecked(id, e.message); e.missing: this computer has no Blender. */
  toGlb: async (p) => glb(await io.glb(p)),
  text: async (p) => new TextDecoder().decode(await io.read(p)),
  /** The address of a file, for <img>, <video>, import(). */
  url: (p) => "file:///" + encodeURI(String(p).replace(/\\/g, "/").replace(/^\/+/, "")).replace(/#/g, "%23").replace(/\?/g, "%3F"),
  /** A picture as it is, not turned and not coloured anew: ImageData, its bytes in rgba. p: its path, or its bytes. raw: the colour of transparent points is kept too. */
  pixels: async (p, { raw = false } = {}) => {
    const b = await createImageBitmap(new Blob([typeof p === "string" ? await io.read(p) : p]), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    try {
      if (raw) return stored(b);
      const g = new OffscreenCanvas(b.width, b.height).getContext("2d", { willReadFrequently: true });
      g.drawImage(b, 0, 0);
      return g.getImageData(0, 0, b.width, b.height);
    } finally { b.close(); }
  },
  /** A canvas as the bytes of a JPEG that keeps thin coloured lines (jpeg.js): several times less than a PNG for a shot with light and shade. Not for what is measured point by point or is see-through. */
  jpeg: async (c, quality) => jpegOf(c.getContext("2d").getImageData(0, 0, c.width, c.height), quality),
  /** A canvas as the bytes of a PNG. */
  png: async (c) => new Uint8Array(await (c.convertToBlob ? await c.convertToBlob({ type: "image/png" }) : await new Promise((ok) => c.toBlob(ok, "image/png"))).arrayBuffer()),
};
(async () => {
  const m = await io.job();
  try {
    const job = new Job(m, ways);
    await (await import(ways.url(`${m.dir}/${m.code}`))).run(job);
    io.done({ ok: job.got });
  } catch (e) { io.done({ error: e instanceof Error ? e.stack ?? e.message : String(e) }); }
})();
