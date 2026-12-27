// A tool in a hidden window of Focus (main/tools/envPage.ts): it can read pictures, sound and clips as a browser does, draw in 3D, and look at other pages.
import { Job } from "./job.js";

const io = window.toolIo;
/** Another hidden window with a page in it: await w.eval("document.title"), w.shot(), w.log(), w.size(w, h), w.go(url), w.cdp(method, params), w.close(). */
const openWindow = async (o) => {
  const id = await io.open(o), call = (op) => (...a) => io.on(id, op, ...a);
  return { eval: call("eval"), shot: call("shot"), log: call("log"), size: call("size"), go: call("go"), cdp: call("cdp"), close: call("close") };
};
/** What Focus made of a model for Blender: its path, or why there is none. */
const glb = (made) => { if (made.error === undefined) return made.path; throw Object.assign(new Error(made.error), { missing: !!made.missing }); };
const ways = {
  read: io.read, exists: io.exists, list: io.list, write: io.write, window: openWindow,
  /** A .blend or .fbx as a .glb with its pictures inside, by the Blender Focus keeps running; anything else comes back as it is. It throws when that cannot be, in words
   *  for the user: job.unchecked(id, e.message); e.missing: this computer has no Blender. */
  toGlb: async (p) => glb(await io.glb(p)),
  text: async (p) => new TextDecoder().decode(await io.read(p)),
  /** The address of a file, for <img>, <video>, import(). */
  url: (p) => "file:///" + encodeURI(String(p).replace(/\\/g, "/").replace(/^\/+/, "")).replace(/#/g, "%23").replace(/\?/g, "%3F"),
  /** A picture as it is, not turned and not coloured anew: ImageData, its bytes in rgba. */
  pixels: async (p) => {
    const b = await createImageBitmap(new Blob([await io.read(p)]), { premultiplyAlpha: "none", colorSpaceConversion: "none" }), c = new OffscreenCanvas(b.width, b.height), g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(b, 0, 0);
    return g.getImageData(0, 0, b.width, b.height);
  },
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
