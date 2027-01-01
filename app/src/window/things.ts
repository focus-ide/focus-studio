// Files that came together and are one thing: a model in several formats with the pictures that make up its surface. Plain rules over plain data,
// nothing is drawn here. What is shown is the thing, by the best of its files.

export interface Filed { name: string; path: string; kind: string; role?: string; size?: number }
/** main: the file it is shown by; files: all of it, as they came; formats: the same model in its formats, the best first; skins: the pictures of its
 *  surface; nos: the numbers of its files among those it came with, from 1; model: it is a model that can be turned. */
export interface Thing<F extends Filed = Filed> { main: F; name: string; files: F[]; formats: F[]; skins: F[]; nos: number[]; model?: true }

/** The formats that are shown, the best first: the first two carry their pictures inside. */
const SHOWN = ["glb", "gltf", "fbx", "obj", "stl"];
export const extOf = (name: string) => /\.([^.\\/]+)$/.exec(name)?.[1].toLowerCase() ?? "";
export const turned = (f: Pick<Filed, "name" | "kind">) => f.kind === "model" && SHOWN.includes(extOf(f.name));
const rank = (f: Filed) => { const i = SHOWN.indexOf(extOf(f.name)); return i < 0 ? SHOWN.length : i; };
const bareName = (name: string) => name.replace(/\.[^.]*$/, "");
const keyOf = (name: string) => bareName(name).toLowerCase().replace(/[\s._-]+/g, "_");

/** The words by which a picture of a surface is named, after the model's own name or after any. */
const LONG = /(?:^|_)(?:albedo|base_?colou?r|diffuse|normals?(?:_?(?:gl|dx|opengl|directx|map))?|nrm|metal(?:lic|ness)?|rough(?:ness)?|smooth(?:ness)?|gloss(?:iness)?|emissi(?:on|ve)|specular|ao|occlusion|ambient_?occlusion|height|displacement|opacity|orm|arm|rma|mrao|(?:albedo|base_?colou?r|metal(?:lic|ness)?)_?(?:smoothness|roughness|transparency|alpha|opacity)|metal(?:lic|ness)?_?rough(?:ness)?|texture|bake)(?:_?\d{1,4}k?)?$/;
const SHORT = /^_(?:d|diff|c|col|colou?r|n|nor|norm|m|met|r|rgh|e|emit|a|alpha|s|spec|h|disp|mask)(?:_?\d{1,4}k?)?$/;
const SURFACE = /\btextures?\b|\bmaps?\b|\bmaterials?\b|\u0442\u0435\u043a\u0441\u0442\u0443\u0440|\u0440\u0430\u0437\u0432\u0451\u0440\u0442\u043a|\u043c\u0430\u0442\u0435\u0440\u0438\u0430\u043b/i; // (the same words in Russian)

/** Which model a picture is the surface of: the one whose name its own begins with, the only one when its name or its role says that it is a surface; -1: none. */
function ownerOf(f: Filed, keys: string[]): number {
  if (f.kind !== "image" || !keys.length) return -1;
  const key = keyOf(f.name), by = keys.map((k, i) => ({ i, n: key.startsWith(`${k}_`) ? k.length : 0 })).sort((a, b) => b.n - a.n)[0];
  if (!LONG.test(key) && !SURFACE.test(f.role ?? "") && !(by.n && SHORT.test(key.slice(by.n)))) return -1;
  return by.n ? by.i : keys.length === 1 ? 0 : -1;
}

/** The things among files, in the order they came. */
export function thingsIn<F extends Filed>(files: readonly F[]): Thing<F>[] {
  const models = files.filter((f) => f.kind === "model"), sets: F[][] = [];
  // of one name, or each in a format and a role of its own: one model
  const roles = models.length > 1 && models.every((f) => f.role) && new Set(models.map((f) => f.role)).size === models.length && new Set(models.map((f) => extOf(f.name))).size === models.length;
  for (const f of models) {
    const has = roles ? sets[0] : sets.find((l) => keyOf(l[0].name) === keyOf(f.name) && l.every((x) => extOf(x.name) !== extOf(f.name)));
    if (has) has.push(f); else sets.push([f]);
  }
  const keys = sets.map((l) => keyOf([...l].sort((a, b) => rank(a) - rank(b))[0].name)), skins = sets.map((): F[] => []), alone = new Set<F>();
  for (const f of files) if (f.kind !== "model") { const i = ownerOf(f, keys); if (i < 0) alone.add(f); else skins[i].push(f); }
  const no = (f: F) => files.indexOf(f) + 1, out: Thing<F>[] = sets.map((l, i) => {
    const formats = [...l].sort((a, b) => rank(a) - rank(b)), all = files.filter((f) => l.includes(f) || skins[i].includes(f));
    return { main: formats[0], name: bareName(formats[0].name), files: all, formats, skins: skins[i], nos: all.map(no), ...(turned(formats[0]) ? { model: true as const } : {}) };
  });
  out.push(...[...alone].map((f) => ({ main: f, name: bareName(f.name), files: [f], formats: [], skins: [], nos: [no(f)] })));
  return out.sort((a, b) => a.nos[0] - b.nos[0]);
}
/** The pictures that are the surface of a model among these files. */
export const skinsIn = (files: readonly Filed[]) => new Set(thingsIn(files).flatMap((x) => x.skins.map((f) => f.path)));
/** The same thing in another round: of its name, else the one at its place among those of its sort. */
export function sameThing<F extends Filed>(x: Thing<F>, from: Thing<F>[], to: Thing<F>[]): Thing<F> | undefined {
  const sort = (l: Thing<F>[]) => l.filter((y) => !!y.model === !!x.model), all = sort(to);
  return all.find((y) => keyOf(y.name) === keyOf(x.name)) ?? all[Math.min(sort(from).indexOf(x), all.length - 1)];
}
