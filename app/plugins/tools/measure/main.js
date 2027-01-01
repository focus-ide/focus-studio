// Answers questions about a model without Blender: what it is (summary), how several files of one thing differ (compare), how far it is
// from a body or one part from another (gap). Each question is a check of the kind "fact"; the numbers stand in a few lines, all of it in
// measure.json beside them. Millimetres from the origin of the file, Y up.
import { flatten, weld } from "./scene.js";
import { summary, dump } from "./summary.js";
import { against } from "./compare.js";
import { gap } from "./gap.js";
import { regionsOf } from "./regions.js";
import { rays } from "./rays.js";
import { section } from "./section.js";

const name = (path) => path.split(/[\\/]/).pop();
const list = (xs, n = 6) => (xs.length > n ? `${xs.slice(0, n).join(", ")}, … (${xs.length})` : xs.join(", "));
const xyz = (p) => (p ? `(${p.map((x) => String(x)).join(", ")})` : "");

export async function run(job) {
  const asked = ["summary", "compare", "gap", "rays", "section"].filter((id) => job.on(id));
  if (!asked.length) return;
  const T = await import(`${job.views}/compare/vendor/three/three.module.min.js`);
  const { openModel } = await import(job.io.url(`${job.lib}/model.js`));
  const open = async (path) => {
    const r = await openModel(job, T, path, { keepSkin: true }), m = flatten(T, r.root, r.ext === ".fbx" || r.ext === ".obj");
    if (!m.T.length) { const e = new Error("empty"); e.empty = true; throw e; }
    m.file = name(path);
    m.plain = !!r.plain;
    // an .fbx says nothing of how a material is drawn, an .obj and an .stl nothing of materials at all
    m.poor = /\.(fbx|obj|stl)$/i.test(path); m.plainMaterials = /\.(obj|stl)$/i.test(path);
    if (r.plain) job.fact("fbx-plain", undefined, undefined, { file: m.file });
    return m;
  };
  let model;
  try { model = await open(job.files.model[0]); } catch (e) {
    for (const id of asked) job.unchecked(id, e.empty ? "empty" : e.message);
    return;
  }
  const out = { file: model.file, units: "mm, Y up" }, welded = weld(model.P, model.size * 1e-7);
  let regions;
  try { regions = regionsOf(model, job.set.regions, job.set.front, welded); } catch (e) {
    throw new Error(`regions: ${e.message}`);
  }

  if (job.on("summary")) {
    const s = (out.summary = summary(model, welded)), x = s.size, ru = job.lang === "ru";
    job.fact("said.size", undefined, undefined, { file: model.file, x: x[0], y: x[1], z: x[2], tris: s.triangles, verts: s.vertices });
    job.fact("said.materials", undefined, undefined, { n: s.materials.length, list: list(s.materials.map((m) => `${m.name} ${m.triangles}${m.texture ? ` ${m.texture.join("×")}` : ""}${m.alpha !== "opaque" ? ` ${m.alpha}` : ""}`)) });
    const shown = job.of("summary").pieces;
    job.fact("said.pieces", undefined, undefined, { n: s.pieces.count, list: s.pieces.list.slice(0, shown).map((p) => `${p.name} ${p.tris}, ${p.size.join(" × ")} ${ru ? "мм, центр" : "mm, centre"} ${xyz(p.center)}`).join("; ") || "-" });
    if (s.bones.count) {
      const k = s.skin;
      job.fact("said.bones", undefined, undefined, { n: s.bones.count, verts: k.vertices, one: k.one, several: k.several, most: k.most });
    }
    // what is worth a look: said as facts, each on its own
    const odd = [[s.edges.open, "open", "open edges", "открытых рёбер"], [s.edges.ofThreeOrMore, "many", "edges of three or more faces", "рёбер, где сходятся три грани и больше"],
      [s.edges.degenerateTriangles, "flat", "triangles without an area", "треугольников без площади"], [s.uv.trianglesWithout, "no uv", "triangles without UV", "треугольников без UV"]];
    for (const [n, key, en, rus] of odd) if (n) job.find("summary", { key, worse: "more", measured: n, vars: { what: ru ? rus : en } });
    const none = odd.filter(([n]) => !n).map(([, , en, rus]) => (ru ? rus : en));
    if (none.length) job.fact("said.none", undefined, undefined, { list: none.join("; ") });
    if (job.of("summary").dump) job.fact("said.dump", undefined, undefined, { file: await job.file("geometry.json", new TextEncoder().encode(JSON.stringify(dump(model)))) });
  }

  if (job.asked("compare") && !job.files.other?.length) job.unchecked("compare", "no-other");
  if (job.on("compare") && job.files.other?.length) {
    const set = job.of("compare"), rows = [];
    for (const path of job.files.other) {
      let other;
      try { other = await open(path); } catch (e) {
        // a file that did not open leaves the comparison not done, not clean
        rows.push({ file: name(path), error: e.empty ? "empty" : e.message });
        job.unchecked("compare", `${name(path)}: ${e.empty ? "empty" : e.message}`);
        continue;
      }
      const r = { file: other.file, ...against(model, other, { move: set.move / 1000 }) };
      rows.push(r);
      const w = words(job, model, other, r, set);
      job.fact(w.diffs.length ? "said.differs" : "said.same", undefined, undefined, { file: r.file, base: model.file, list: w.same || "-", note: w.note });
      for (const d of w.diffs) job.find("compare", { key: `${r.file} · ${d.key}`, vars: { file: r.file, what: d.what } });
    }
    out.compare = { base: model.file, rows };
  }

  let body = null;
  const forBody = ["gap", "rays"].filter((id) => job.on(id) && (id === "gap" || job.of(id).through));
  if (job.files.body?.length && forBody.length) {
    try { body = await open(job.files.body[0]); } catch (e) { for (const id of forBody) job.unchecked(id, e.empty ? "empty" : e.message); }
  }
  if (job.on("gap")) {
    const set = job.of("gap");
    // a body that was given and did not open is not replaced by anything
    if (!(job.files.body?.length && !body) && (body || set.from || set.to)) out.gap = gap(job, model, body, regions, set);
    else if (job.asked("gap") && !job.files.body?.length) job.unchecked("gap", "no-body");
  }

  if (job.on("rays")) {
    const set = job.of("rays"), asked = set.list.length || set.grid.length || set.around.length || set.visible;
    if (asked && !(set.through && job.files.body?.length && !body)) out.rays = rays(job, model, body, regions, set);
    else if (!asked && job.asked("rays")) job.unchecked("rays", "no-rays");
  }
  if (job.on("section")) {
    const set = job.of("section");
    if (set.heights.length || set.planes.length) out.section = section(job, model, regions, set, welded);
    else if (job.asked("section")) job.unchecked("section", "no-planes");
  }

  out.regions = regions.names;
  await job.file("measure.json", new TextEncoder().encode(JSON.stringify(out, null, 1)));
}

/** One other file in words: { same: what is as in the first, diffs: [{ key, what }], note }, against the tolerances (held against the numbers before they are rounded). */
function words(job, a, b, r, set) {
  const ru = job.lang === "ru", say = (en, rus) => (ru ? rus : en), same = [], diffs = []; let note = ""; const differs = (key, what) => diffs.push({ key, what }), nt = a.T.length / 3;
  const hold = (key, ok, yes, no) => (ok ? same.push(yes) : differs(key, no));
  if (r.stands.unit || r.stands.up) same.push(say(`it is in other units or axes (${[r.stands.unit, r.stands.up && `${r.stands.up} up`].filter(Boolean).join(", ")}), put to stand like the model`, `в файле другие единицы или оси (${[r.stands.unit, r.stands.up && `вверх ${r.stands.up}`].filter(Boolean).join(", ")}), приведено к модели`));
  if (r.stands.shift) differs("stands", say(`the whole stands elsewhere, by ${xyz(r.stands.shift)} mm`, `вся вещь сдвинута на ${xyz(r.stands.shift)} мм`));
  if (r.moved.length) differs("moved", say(`moved: ${list(r.moved.map((x) => `${x.name}${x.pieces > 1 ? ` (${x.pieces} pieces)` : ""} by ${xyz(x.by)} mm`))}`, `сдвинуто: ${list(r.moved.map((x) => `${x.name}${x.pieces > 1 ? ` (кусков ${x.pieces})` : ""} на ${xyz(x.by)} мм`))}`));
  hold("triangles", r.triangles === nt, say(`triangles (${nt})`, `треугольники (${nt})`), say(`${r.triangles} triangles, the model has ${nt}`, `треугольников ${r.triangles}, в модели ${nt}`));
  const m = r.move, w = r.back, rest = r.moved.length ? say("the rest of the surface", "остальная поверхность") : say("the surface", "поверхность");
  hold("surface", m.raw <= set.move / 1000 && w.raw <= set.move / 1000, say(`${rest} (within ${set.move} mm)`, `${rest} (допуск ${set.move} мм)`),
    [m.off ? say(`off the model by up to ${m.most} mm at ${m.part} ${xyz(m.at)}: ${m.off} of its ${m.of} points; ${list(m.parts)}`, `отходит от модели до ${m.most} мм, ${m.part} ${xyz(m.at)}: точек ${m.off} из ${m.of}; ${list(m.parts)}`) : "",
     w.off ? say(`the model has ${w.off} of ${w.of} points that are not there, up to ${w.most} mm at ${w.part} ${xyz(w.at)}; ${list(w.parts)}`, `у модели точек, которых там нет: ${w.off} из ${w.of}, до ${w.most} мм, ${w.part} ${xyz(w.at)}; ${list(w.parts)}`) : ""].filter(Boolean).join("; "));
  if (r.pairs.flipped) differs("flipped", say(`${r.pairs.flipped} faces look the other way`, `граней, повёрнутых в другую сторону: ${r.pairs.flipped}`));
  if ((r.pairs.triangles < r.pairs.of || r.pairs.firstWithout) && !r.moved.length) note = say(`. Only ${r.pairs.triangles} of ${r.pairs.of} triangles are split the same way, the others were held at their centres and edges`, `. Одинаково разбиты только ${r.pairs.triangles} из ${r.pairs.of} треугольников, остальные сверены по центрам и рёбрам`);
  if (!a.plainMaterials && !b.plainMaterials) {
    const ma = a.materials.map((x) => x.name).sort().join("|"), mb = [...r.materials].sort().join("|");
    hold("materials", ma === mb && !r.otherMaterial, say("materials", "материалы"), say(`materials: ${list(r.materials)}${r.otherMaterial ? `; ${r.otherMaterial} faces have another one` : ""}`, `материалы: ${list(r.materials)}${r.otherMaterial ? `; граней с другим материалом ${r.otherMaterial}` : ""}`));
    for (const d of r.drawn) {
      const alpha = d.alpha[0] !== d.alpha[1], sided = (x) => (x ? say("both sides", "с двух сторон") : say("one side", "с одной стороны"));
      differs(`drawn ${d.name}`, say(`material ${d.name} is drawn otherwise: `, `материал ${d.name} рисуется иначе: `) + [alpha && say(`alpha ${d.alpha.join(" → ")}`, `прозрачность ${d.alpha.join(" → ")}`), d.doubleSided[0] !== d.doubleSided[1] && d.doubleSided.map(sided).join(" → ")].filter(Boolean).join(", "));
    }
  }
  // an attribute where only one side has it is a change of its own; where neither has it, nothing is said
  const kept = (x, key, en, rus) => {
    if (x.lost) differs(`${key} lost`, say(`${x.lost} corners without ${en}, the model has them`, `${rus[0]} нет у ${x.lost} углов, в модели есть`));
    if (x.added) differs(`${key} added`, say(`${x.added} corners with ${en}, the model has none there`, `${rus[0]} есть у ${x.added} углов, в модели нет`));
    return x.compared > 0;
  };
  if (kept(r.uv, "uv", "UV", ["UV"])) hold("uv", r.uv.raw <= set.uv && r.uv.rawUnits <= 1e-4, "UV", say(`UV off by up to ${r.uv.raw > set.uv ? `${r.uv.most} px` : `${r.uv.mostUnits} of the sheet`} at ${xyz(r.uv.at)}`, `UV расходятся до ${r.uv.raw > set.uv ? `${r.uv.most} px` : `${r.uv.mostUnits} листа`} в точке ${xyz(r.uv.at)}`));
  if (kept(r.normal, "normals", "normals", ["нормалей"])) hold("normals", r.normal.raw <= set.normal, say("normals", "нормали"), say(`normals off by up to ${r.normal.most}° at ${xyz(r.normal.at)}`, `нормали расходятся до ${r.normal.most}° в точке ${xyz(r.normal.at)}`));
  if (a.bones.length || r.bones) {
    const missing = r.bonesMissing.length ? say(`missing ${list(r.bonesMissing)}`, `нет ${list(r.bonesMissing)}`) : "", extra = r.bonesExtra.length ? say(`extra ${list(r.bonesExtra)}`, `лишние ${list(r.bonesExtra)}`) : "";
    const under = r.bonesMoved.length ? say(`under another parent ${list(r.bonesMoved)}`, `с другим родителем ${list(r.bonesMoved)}`) : "";
    hold("bones", !missing && !extra && !under, say(`bones (${r.bones})`, `кости (${r.bones})`), say("bones: ", "кости: ") + [missing, extra, under].filter(Boolean).join("; "));
    if (r.weight) hold("weights", r.weight.raw <= set.weight, say("weights", "веса"), say(`weights off by up to ${r.weight.most} at ${xyz(r.weight.at)}`, `веса расходятся до ${r.weight.most} в точке ${xyz(r.weight.at)}`));
  }
  return { same: list(same, 20), diffs, note };
}
