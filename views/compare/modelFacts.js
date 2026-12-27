// What a model is made of, in a corner of its large view: triangles, vertices, materials, which channels of its surface have a picture and how large that is.

/** The channels a surface has, by what holds their picture. */
const CHANNELS = [["map", "fColor"], ["normalMap", "fNormal"], ["metalnessMap", "fMetal"], ["roughnessMap", "fRough"], ["aoMap", "fAo"], ["emissiveMap", "fGlow"], ["alphaMap", "fAlpha"]];
const number = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, "\u2009");
/** A picture's size; one that was made of another one's channel is as large as that. */
const sizeOf = (x) => x.userData.from ?? [x.image?.width ?? 0, x.image?.height ?? 0];

/** Rows: a name, what stands beside it; none: that channel is free. */
export function factsOf(m, t) {
  const meshes = [], mats = new Set(), bones = new Set();
  m.root.traverse((o) => { if (!o.isMesh || !o.geometry?.getAttribute("position")) return; meshes.push(o); for (const x of [o.material].flat()) if (x) mats.add(x); for (const b of o.skeleton?.bones ?? []) bones.add(b); });
  const verts = meshes.reduce((n, o) => n + o.geometry.getAttribute("position").count * (o.isInstancedMesh ? o.count : 1), 0), has = (name) => meshes.some((o) => o.geometry.getAttribute(name));
  const uvs = ["uv", "uv1", "uv2", "uv3"].filter(has).length;
  const rows = CHANNELS.map(([key, name]) => {
    let all = [...new Set([...mats].map((x) => x[key]).filter(Boolean))];
    if (key === "alphaMap" && !all.length) all = [...new Set([...mats].filter((x) => x.map && (x.transparent || x.alphaTest > 0)).map((x) => x.map))]; // it lies in the colour's own picture
    const [w, h] = all.map(sizeOf).sort((a, b) => b[0] * b[1] - a[0] * a[1])[0] ?? [];
    return [t[name], !all.length ? undefined : `${w === h ? w : `${w} × ${h}`}${all.length > 1 ? ` ×${all.length}` : ""}`];
  });
  const more = [[t.fBones, bones.size], [t.fClips, m.clips.length]].filter(([, n]) => n).map(([k, n]) => [k, number(n)]);
  return { counts: [[t.fTris, number(m.tris)], [t.fVerts, number(verts)], [t.fParts, number(meshes.length)], [t.fMats, number(mats.size)], [t.fUv, String(uvs)], ...more], channels: [...rows, ...(has("color") ? [[t.fVcol, "✓"]] : [])] };
}

/** folded: only the first row is seen; fold: the user turned that. Answers with what tells of another model. */
export function facts(box, t, folded, fold) {
  const el = document.createElement("div"), make = (tag, cls, ...l) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...l); return e; };
  el.className = "facts";
  box.append(el);
  let now;
  const row = ([k, v]) => make("div", v === undefined ? "free" : "", make("span", "", k), make("b", "", v ?? "—"));
  const draw = () => {
    const { counts: [first, ...rest], channels } = factsOf(now, t), head = make("button", "", ...row(first).childNodes);
    head.setAttribute("aria-expanded", String(!folded));
    head.addEventListener("click", () => { folded = !folded; draw(); fold(folded); });
    el.classList.toggle("folded", folded);
    el.replaceChildren(head, ...(folded ? [] : [...rest.map(row), make("hr"), ...channels.map(row)]));
  };
  return (m) => { now = m; draw(); m.ready.then(() => { if (now === m) draw(); }); };
}
