// One and the same place close up on several pictures and models: a strip of the thing's height, at one scale everywhere, side by side.

const NAMES = {
  front: ["front", "спереди"], left: ["left side", "левый бок"], back: ["back", "сзади"], right: ["right side", "правый бок"],
  "three-quarter": ["three-quarter", "вполоборота"], "three-quarter-left": ["three-quarter, other side", "вполоборота, с другой стороны"],
  "three-quarter-back": ["three-quarter, back", "вполоборота сзади"], "three-quarter-back-left": ["three-quarter, back, other side", "вполоборота сзади, с другой стороны"],
  clay: ["no colours", "без красок"], wire: ["mesh", "сетка"],
};
const baseOf = (p) => p.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "");

export async function run(job) {
  const { set, files } = job, ru = job.lang === "ru" ? 1 : 0, common = (f) => import(job.io.url(`${job.lib}/${f}.js`)), pictures = files.pictures ?? [], paths = files.model ?? [];
  if (!pictures.length && !paths.length) throw new Error("give pictures, a model, or both");
  if (!set.at.length || set.at.length % 2) throw new Error("at is one or several places, each from and to: [0.1, 0.45], or [0, 0.2, 0.7, 1]");
  if (set.across.length && (set.across.length !== 2 || !(set.across[0] < set.across[1]))) throw new Error("across is from and to, shares of the width: [0, 0.5]");
  const { openStudio } = await common("studio"), { sheetOf, stepFor, GROUNDS } = await common("panels"), { thingOn, boxOf } = await common("thing"), studio = await openStudio(job, { front: set.frontAxis });
  try {
    const models = [], shots = [];
    for (const path of paths) {
      try { models.push(Object.assign(await studio.load(path), { path })); } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        if (e?.missing) job.unchecked("place", why); else if (e?.packed) job.unchecked("place", "glb.packed"); else job.find("place", { say: "place.open", vars: { file: baseOf(path), why }, where: { file: path } });
      }
    }
    for (const path of pictures) {
      const pic = await job.io.pixels(path), on = thingOn(pic);
      if (!on) { job.find("place", { vars: { file: baseOf(path) }, where: { file: path }, as: "look" }); continue; }
      const whole = new OffscreenCanvas(pic.width, pic.height);
      whole.getContext("2d").putImageData(pic, 0, 0);
      shots.push({ path, on, whole, w: pic.width, h: pic.height });
    }
    if (!models.length && !shots.length) return;
    const tall = set.tall || models[0]?.size[1] || 0, many = set.at.length > 2, list = [], sides = [...new Set(set.views)], modes = set.styles.length ? set.styles : ["plain"];
    let no = set.from;
    for (let p = 0; p < set.at.length; p += 2) {
      let [lo, hi] = [set.at[p], set.at[p + 1]];
      // above 1 they are millimetres from the bottom
      if (Math.max(lo, hi) > 1) { if (!tall) throw new Error("a place in millimetres needs a model, or how tall the thing is: tall"); lo /= tall; hi /= tall; }
      if (!(lo >= 0 && hi > lo && lo < 1)) throw new Error(`at: from ${set.at[p]} to ${set.at[p + 1]} is no place on the thing: from the bottom, 0, to the top, 1`);
      hi = Math.min(1, hi);
      const own = [...set.names], name = (usual) => own.shift() || usual, H = set.size, widest = Math.round(set.width * 0.6), panels = [];
      const rule = (canvas, scale) => { // scale: points in the whole height of the thing on this panel
        if (!set.ruler || !tall) return canvas;
        const g = canvas.getContext("2d"), step = stepFor((hi - lo) * tall, 8), cm = tall >= 100;
        g.font = "600 20px 'Segoe UI', system-ui, sans-serif"; g.textBaseline = "middle"; g.lineWidth = 3;
        for (let v = Math.ceil(lo * tall / step) * step; v <= hi * tall + 1e-6; v += step) {
          const at = canvas.height - (v / tall - lo) * scale;
          if (at < 12 || at > canvas.height - 12) continue;
          g.fillStyle = "#d0202a"; g.fillRect(0, at - 1, 16, 3);
          const text = `${Number((v / (cm ? 10 : 1)).toPrecision(4)).toLocaleString(ru ? "ru" : "en")}${cm ? (ru ? " см" : " cm") : ru ? " мм" : " mm"}`;
          g.strokeStyle = "rgba(255,255,255,.85)"; g.strokeText(text, 20, at); g.fillText(text, 20, at);
        }
        return canvas;
      };
      const span = (box) => (set.across.length ? [box[0] + (box[2] - box[0]) * set.across[0], box[0] + (box[2] - box[0]) * set.across[1]] : undefined);
      for (const s of shots) {
        const [x0, y0, x1, y1] = s.on.box, h = y1 - y0, a = Math.floor(y1 - hi * h), b = Math.ceil(y1 - lo * h), here = boxOf(s.on.mask, s.w, s.h, [Math.max(0, a), Math.min(s.h, b)]);
        const wide = span([x0, y0, x1, y1]), pad = Math.round((b - a) * 0.05), l = Math.max(0, Math.round(wide ? wide[0] : (here?.[0] ?? x0) - pad)), r = Math.min(s.w, Math.round(wide ? wide[1] : (here?.[2] ?? x1) + pad));
        panels.push({ need: (r - l) / (b - a), name: name(baseOf(s.path)), draw: (high) => {
          const c = new OffscreenCanvas(Math.max(1, Math.round((r - l) * high / (b - a))), high), g = c.getContext("2d");
          g.imageSmoothingQuality = "high";
          g.drawImage(s.whole, l, a, r - l, b - a, 0, 0, c.width, high);
          return rule(c, h * high / (b - a));
        } });
        if (H > (b - a) * 3) list.push(baseOf(s.path)); // so few points are there that it is drawn out
      }
      for (const m of models) for (const mode of modes) for (const side of sides) {
        const reach = studio.reach([m], side), box = [m.box.min.y, m.box.max.y], strip = (hi - lo) * m.size[1], middle = box[0] + (lo + hi) / 2 * m.size[1], at = [reach.mid[0], middle, reach.mid[2]];
        // where the thing is within the strip: a small shot tells
        const probe = 200, wide = Math.min(4000, Math.ceil(reach.w * 1.02 * probe / strip)), d = studio.shot([m], { side, mm: strip / probe, w: wide, h: probe, at }).getContext("2d").getImageData(0, 0, wide, probe).data, mask = new Uint8Array(wide * probe);
        for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3] > 16 ? 1 : 0;
        const seen = boxOf(mask, wide, probe), here = seen ?? [0, 0, wide, probe], all = set.across.length ? span([(wide - reach.w * probe / strip) / 2, 0, (wide + reach.w * probe / strip) / 2, 0]) : [here[0] - probe * 0.05, here[2] + probe * 0.05];
        if (!seen) job.find("place", { say: "place.empty", vars: { file: baseOf(m.path), side: NAMES[side][ru] }, where: { file: m.path, side }, as: "look" });
        panels.push({ need: (all[1] - all[0]) / probe, name: name([...(models.length > 1 ? [baseOf(m.path)] : []), NAMES[side][ru], ...(mode === "plain" ? [] : [NAMES[mode][ru]])].join(", ")), draw: (high) => {
          const w = Math.max(1, Math.round((all[1] - all[0]) * high / probe)), c = new OffscreenCanvas(w, high), g = c.getContext("2d");
          g.fillStyle = GROUNDS[set.ground]; g.fillRect(0, 0, w, high);
          g.drawImage(studio.shot([m], { side, mm: strip / high, w, h: high, at, move: [((all[0] + all[1]) / 2 - wide / 2) * strip / probe, 0], mode }), 0, 0);
          return rule(c, high / (hi - lo));
        } });
      }
      // one height for all of them: at one scale what is thicker is seen to be thicker
      const high = Math.max(80, Math.round(Math.min(H, ...panels.map((x) => widest / x.need)))), shot = many ? `closeup-${p / 2 + 1}.jpg` : "closeup.jpg";
      await job.image(shot, await job.io.jpeg(sheetOf(panels.map((x) => ({ canvas: x.draw(high), name: x.name })), { width: set.width, ground: GROUNDS[set.ground], from: no })));
      job.fact("panels", undefined, undefined, { shot, from: Math.round(lo * 100), to: Math.round(hi * 100), list: panels.map((x, i) => `${no + i} ${x.name}`).join("; ") });
      no += panels.length;
    }
    if (list.length) job.fact("coarse", undefined, undefined, { files: [...new Set(list)].join(", ") });
  } finally { studio.close(); }
}
