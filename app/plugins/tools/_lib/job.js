// What the code of a tool is handed, in a process of its own (node.js) and in a hidden window (page.js) alike; job.py is the same for Blender.
// A tool only measures: what a thing it found means - to be mended, to be looked at, a mere number - the settings say, and the words are in its texts.json.
export class Job {
  constructor(m, io) {
    /** The files by what they are to the tool: job.files.model is a list of full paths. */
    this.files = m.files;
    /** The tool's settings that belong to no check, by their names. */
    this.set = m.settings.set;
    /** Where it may write; the tool's own folder; the common one; the views of Focus with their libraries (page: addresses, node: paths). */
    this.out = m.out; this.dir = m.dir; this.lib = m.lib; this.views = m.views;
    this.lang = m.lang;
    /** Reading and writing: await io.read(path), io.text(path), io.exists(path), io.list(dir); io.toGlb(path): a .blend or .fbx as .glb; in a window also io.url(path), io.window({...}), io.can. */
    this.io = io;
    this.checks = m.settings.checks;
    this.got = { found: [], unchecked: [], facts: [], files: [], images: [], seen: {} };
  }
  check(id) { const c = this.checks[id]; if (!c) throw new Error(`the tool has no check "${id}" in its tool.json`); return c; }
  /** Is this check wanted at all? One that is off costs nothing: ask before the work, not after. */
  on(id) { return this.check(id).on; }
  /** Did somebody name this check - the call or a sheet of the project, by "only", "true" or a number of it - or is it on by itself or by a preset? What was asked for
   *  and cannot be told of this file is "not checked"; what nobody asked for may be a mere fact there. */
  asked(id) { return !!this.check(id).asked; }
  /** The numbers of a check as they are set: job.of("holes").least */
  of(id) { return this.check(id).set; }
  /** Something was found. o: say - a key of texts.json (without it "<check>.say"), vars - what stands in {braces} there; measured, limit, unit; n - how many; where -
   *  exactly: { point: [x, y, z] }, { faces: [..] }, { selector }, { time }, { cell }; place - the same in words; shot - a picture of it (job.image); as - "look" or
   *  "fact" when this one is worth less than the check says; key - by what the same thing is known again in the next version of the work: its name, no numbers, no
   *  paths (without it: what is left of place, else of the names in where); worse - "more" or "less" of the number (without it: the side of the limit it is on). */
  find(id, o = {}) { if (this.on(id)) this.got.found.push({ check: id, ...o }); }
  /** This could not be checked, why: a key of texts.json (the tool's own or _lib/texts.json), or words. Silence would pass for "all is well". */
  unchecked(id, why) { if (this.on(id)) this.got.unchecked.push({ check: id, why }); }
  /** Of so many things so many were looked at. */
  seen(id, done, of) { this.check(id); this.got.seen[id] = { done, of }; }
  /** A number without a judgement. key: of texts.json; vars: what stands in {braces} there. */
  fact(key, value, unit, vars) { this.got.facts.push({ key, ...(value !== undefined ? { value } : {}), ...(unit ? { unit } : {}), ...(vars ? { vars } : {}) }); }
  /** A file of the answer. With bytes (or a text) it is written; without them its path comes back, for something else to write there. */
  async file(name, bytes) { if (!this.got.files.includes(name)) this.got.files.push(name); return this.put(name, bytes); }
  /** A picture for whoever looks: PNG or JPEG. Comes back: its name, for shot. */
  async image(name, bytes) { if (!this.got.images.includes(name)) this.got.images.push(name); await this.put(name, bytes); return name; }
  async put(name, bytes) {
    if (/[\\/]|^\.\.?$/.test(name)) throw new Error(`"${name}": a file of the answer lies in its folder itself`);
    return bytes === undefined ? `${this.out}/${name}` : this.io.write(name, typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes);
  }
}
