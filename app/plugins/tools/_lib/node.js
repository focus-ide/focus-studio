// A tool in a process of its own: gets one order from Focus (main/tools/envNode.ts), answers it and ends.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Job } from "./job.js";

const asked = new Map();
/** A .blend or .fbx as a .glb, see page.js. */
const toGlb = async (p) => {
  if (!asked.has(p)) { let ok; asked.set(p, { made: new Promise((x) => { ok = x; }), ok }); process.send({ glb: p }); }
  const made = await asked.get(p).made;
  if (made.error === undefined) return made.path;
  throw Object.assign(new Error(made.error), { missing: !!made.missing });
};
const io = (out) => ({
  toGlb,
  read: async (p) => new Uint8Array(await fs.promises.readFile(p)),
  text: (p) => fs.promises.readFile(p, "utf8"),
  exists: async (p) => fs.existsSync(p),
  list: (d) => fs.promises.readdir(d),
  write: async (name, bytes) => { const to = path.join(out, name); await fs.promises.writeFile(to, bytes); return to; },
});
/** What the makers of the samples are handed: a folder, and how to put a file there. */
const kit = (dir, lib) => ({ dir, lib, file: async (name, bytes) => { const to = path.join(dir, name); await fs.promises.mkdir(path.dirname(to), { recursive: true }); await fs.promises.writeFile(to, bytes); return to; } });

async function answer(m) {
  const tool = await import(pathToFileURL(path.join(m.dir, m.code)).href);
  if (m.op === "samples") return tool.default.map(({ make: _made, ...x }) => x);
  if (m.op === "make") return { files: await tool.default.find((x) => x.name === m.name).make(kit(m.out, m.lib)) };
  const job = new Job(m, io(m.out));
  await tool.run(job);
  return job.got;
}
process.on("disconnect", () => process.exit(1)); // Focus is gone
process.on("message", async (m) => {
  if (m.glb !== undefined) { asked.get(m.glb).ok(m.made); return; }
  let r;
  try { r = { ok: await answer(m) }; } catch (e) { r = { error: e instanceof Error ? e.stack ?? e.message : String(e) }; }
  process.send(r, () => process.exit(0));
});
