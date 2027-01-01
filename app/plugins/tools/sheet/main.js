// One sheet for a person: the sketch beside the model, the model from its sides at one scale, and as the one who uses it sees it; every picture has its number.

const NAMES = {
  front: ["front", "спереди"], left: ["left side", "левый бок"], back: ["back", "сзади"], right: ["right side", "правый бок"], top: ["top", "сверху"], bottom: ["bottom", "снизу"],
  "three-quarter": ["three-quarter", "вполоборота"], "three-quarter-left": ["three-quarter, other side", "вполоборота, с другой стороны"],
  "three-quarter-back": ["three-quarter, back", "вполоборота сзади"], "three-quarter-back-left": ["three-quarter, back, other side", "вполоборота сзади, с другой стороны"],
  clay: ["no colours", "без красок"], wire: ["mesh", "сетка"], moved: ["moved: {parts}", "сдвинуто: {parts}"], without: ["without: {parts}", "без: {parts}"], eye: ["in use, by eye", "глазами того, кто держит"], worn: ["with the body", "с телом"], picture: ["picture", "рисунок"],
};
/** A name for one picture by its file, "sketch.png=the sketch": it takes no place in the order. */
const NAMED = /^([^=]+\.(?:png|jpe?g|webp))=(.+)$/i;
const baseOf = (p) => p.replace(/^.*[\\/]/, "");

export async function run(job) {
  const { set, files } = job, ru = job.lang === "ru" ? 1 : 0, say = (k) => NAMES[k][ru], common = (f) => import(job.io.url(`${job.lib}/${f}.js`));
  if (set.eye.length && set.eye.length !== 3) throw new Error("eye is a place, [x, y, z] in mm, y up, as the tool measure tells places");
  if (set.look.length && set.look.length !== 3) throw new Error("look is a place, [x, y, z] in mm, y up");
  const { openStudio } = await common("studio"), { sheetOf, trimmed, GROUNDS } = await common("panels"), { thingOn } = await common("thing"), { seenOf } = await common("seen"), seen = await seenOf(job), { movesOf, bestSide } = await common("moves"), moves = await movesOf(job), studio = await openStudio(job, { front: set.frontAxis });
  // what the call says itself is stronger than the file
  const eye = set.eye.length ? set.eye : seen?.eye, look = set.look.length ? set.look : seen?.look;
  try {
    const open = async (path) => {
      try { return await studio.load(path); } catch (e) {
        const why = e instanceof Error ? e.message : String(e), file = baseOf(path);
        if (e?.missing) job.unchecked("render", why); else if (e?.packed) job.unchecked("render", "glb.packed"); else job.find("render", { vars: { file, why }, where: { file: path } });
      }
    };
    const model = await open(files.model[0]), body = files.body?.[0] && await open(files.body[0]);
    if (!model) return;
    const [x, y, z] = model.size, room = 1.06, views = [...new Set(set.views)], reach = new Map(views.map((v) => [v, studio.reach(set.worn && body ? [model, body] : [model], v)]));
    // one scale for all the sides: what is longer on the picture is longer in truth
    const mm = Math.max(y * room / set.size, Math.max(...[...reach.values()].map((r) => Math.max(r.w * room / (set.width / 2), r.h * room / set.size)), 0)), panels = [], tall = (r, side) => Math.max(60, Math.round(Math.max(r.h * room / mm, ["top", "bottom"].includes(side) ? 0 : y * room / mm))), own = set.names.filter((n) => !NAMED.test(n)), called = new Map(set.names.flatMap((n) => { const m = NAMED.exec(n); return m ? [[m[1].toLowerCase(), m[2]]] : []; })), name = (usual) => own.shift() || usual;

    for (const path of files.pictures ?? []) {
      const pic = await job.io.pixels(path), on = thingOn(pic), whole = new OffscreenCanvas(pic.width, pic.height);
      whole.getContext("2d").putImageData(pic, 0, 0);
      // the thing on it as high as the model; where it cannot be told from its ground the picture is shown whole
      const high = on ? on.box[3] - on.box[1] : 0, pad = Math.round(high * 0.03), above = Math.round(Math.max(pad, (Math.max(...views.map((v) => tall(reach.get(v), v))) * mm / y - 1) * high / 2));
      const [x0, y0, x1, y1] = on ? [Math.max(0, on.box[0] - pad), Math.max(0, on.box[1] - above), Math.min(pic.width, on.box[2] + pad), Math.min(pic.height, on.box[3] + above)] : [0, 0, pic.width, pic.height];
      const k = Math.min(on ? y / mm / (on.box[3] - on.box[1]) : set.size / pic.height, set.width / 2 / (x1 - x0)), c = new OffscreenCanvas(Math.max(1, Math.round((x1 - x0) * k)), Math.max(1, Math.round((y1 - y0) * k))), g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(whole, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
      panels.push({ canvas: c, name: called.get(baseOf(path).toLowerCase()) ?? name(say("picture")) });
      if (!on) job.fact("whole", undefined, undefined, { file: baseOf(path) });
    }
    for (const mode of set.styles.length ? set.styles : ["plain"]) {
      const extra = mode === "plain" ? "" : `, ${say(mode)}`;
      for (const side of views) {
        const r = reach.get(side), seen = set.worn && body ? [model, body] : [model];
        panels.push({ canvas: studio.shot(seen, { side, mm, w: Math.max(60, Math.round(r.w * room / mm)), h: tall(r, side), at: r.mid, mode }), name: name(say(side) + extra) });
      }
      const mid = model.box.min.clone().add(model.box.max).multiplyScalar(0.5).toArray(), h = Math.max(300, Math.round(y * room / mm));
      if (eye) panels.push({ canvas: trimmed(studio.eye(body ? [model, body] : [model], { eye, look: look ?? mid, fov: set.fov, w: Math.round(h * 1.2), h, mode })), name: name((set.eyeName || say("eye")) + extra) });
      else if (body && !set.worn) { // how it sits, when nobody said from where it is looked at
        const r = studio.reach([model], "three-quarter-back"), w = Math.round(h * 0.95);
        panels.push({ canvas: trimmed(studio.shot([model, body], { side: "three-quarter-back", mm: Math.max(mm, r.h * 1.3 / h), w, h, at: r.mid, mode })), name: name(say("worn") + extra) });
      }
    }
    // the parts that move, at the other end of their way, and the thing without those that come off
    for (const [key, some] of [["moved", (moves ?? []).filter((m) => m.kind !== "off")], ["without", (moves ?? []).filter((m) => m.kind === "off")]]) {
      if (!some.length) continue;
      const { lost, back } = studio.pose(model, some), there = some.filter((m) => !lost.includes(m.name));
      if (lost.length) job.fact("lost", undefined, undefined, { names: lost.join(", ") });
      if (there.length) {
        const parts = there.map((m) => `${m.name}${m.kind === "off" ? "" : ` ${m.to}${m.kind === "turn" ? "°" : ru ? " мм" : " mm"}`}`).join(", "), seenOn = set.worn && body ? [model, body] : [model];
        for (const side of [key === "moved" ? bestSide(there[0]) : "front", "three-quarter"]) {
          const r = studio.reach(seenOn, side);
          panels.push({ canvas: studio.shot(seenOn, { side, mm, w: Math.max(60, Math.round(r.w * room / mm)), h: Math.max(60, Math.round(r.h * room / mm)), at: r.mid, mode: set.styles[0] ?? "plain" }), name: name(`${NAMES[key][ru].replace("{parts}", parts)}, ${say(side)}`) });
        }
      }
      back();
    }
    const cm = Math.max(x, y, z) >= 100, n = (v) => Number((v / (cm ? 10 : 1)).toPrecision(3)).toLocaleString(ru ? "ru" : "en"), unit = cm ? (ru ? "см" : "cm") : ru ? "мм" : "mm";
    const numbers = set.numbers ? `${n(x)} × ${n(y)} × ${n(z)} ${unit}   ·   ${model.tris.toLocaleString(ru ? "ru" : "en")} ${ru ? "треугольников" : "triangles"}` : "";
    const sheet = sheetOf(panels, { width: set.width, ground: GROUNDS[set.ground], from: set.from, title: [set.title, numbers].filter(Boolean).join("   ·   ") });
    await job.image("sheet.jpg", await job.io.jpeg(sheet));
    job.fact("size", undefined, undefined, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, z: Math.round(z * 10) / 10 });
    job.fact("triangles", model.tris);
    if (seen && eye === seen.eye) job.fact("seen", undefined, undefined, { eye: eye.join(", "), look: look.join(", "), why: seen.why && ` (${seen.why})` });
    job.fact("panels", undefined, undefined, { list: panels.map((p, i) => `${set.from + i} ${p.name}`).join("; ") });
  } finally { studio.close(); }
}
