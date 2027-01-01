// The few settings of a model that is looked at large: how it is drawn, how strong the light is and how warm, what it stands before.

/** What it stands before, from dark to light: the middle, the edge. */
export const GROUNDS = [["#1b232e", "#0a0e14"], ["#344156", "#141b26"], ["#a7b2c0", "#7d8896"], ["#f8fafc", "#dde3ea"]];
/** The light by its place between warm and cold. */
export function tintOf(k) {
  const warm = [255, 176, 102], cold = [127, 176, 255], far = Math.abs(k - 0.5) * 2, to = k < 0.5 ? warm : cold;
  return to.map((v) => (255 + (v - 255) * far) / 255);
}

/** The buttons of how it is drawn: with its textures or in clay, and the mesh over either. */
export const LOOKS = (t) => [["own", t.lookOwn], ["clay", t.lookClay], ["wire", t.lookWire]];
export const lookOn = (v, k) => (k === "wire" ? !!v.wire : v.look === k);
/** What a press on one makes of it: the surface that is on goes away under the mesh, so that the mesh is seen through. */
export const pressLook = ({ look, wire }, k) => (k === "wire" ? { wire: !wire, look: wire && look === "none" ? "own" : look } : { wire, look: wire && look === k ? "none" : k });

/** get: how it stands now; set: something of it is another. play: the model moves, there is a button for it. Answers with what draws the settings anew. */
export function panel(box, t, get, set, play) {
  const el = document.createElement("div"), make = (tag, cls, ...l) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...l); return e; };
  el.className = "panel";
  const looks = LOOKS(t).map(([k, w]) => { const b = make("button", "", w); b.addEventListener("click", () => set(pressLook(get(), k))); return [k, b]; }), faces = looks.map(([, b]) => b), mesh = faces.pop();
  const slide = (key, name) => {
    const i = make("input", key);
    Object.assign(i, { type: "range", min: 0, max: 1, step: 0.01 });
    i.addEventListener("input", () => set({ [key]: Number(i.value) }));
    i.addEventListener("dblclick", () => set({ [key]: 0.5 }));
    return [i, make("label", "", make("span", "", name), i)];
  };
  const [bright, brightBox] = slide("bright", t.light), [tint, tintBox] = slide("tint", t.tint);
  const grounds = GROUNDS.map(([mid], i) => { const b = make("button", "dot"); b.style.background = mid; b.title = `${t.ground} ${i + 1}`; b.setAttribute("aria-label", b.title); b.addEventListener("click", () => set({ ground: i })); return b; });
  const playB = play && make("button", "go", "▶");
  if (playB) { playB.title = t.anim; playB.addEventListener("click", () => set({ play: !get().play })); }
  el.append(make("div", "seg", ...faces), make("div", "seg", mesh), ...(playB ? [playB] : []), brightBox, tintBox, make("div", "dots", make("span", "", t.ground), ...grounds));
  box.append(el);
  return () => {
    const v = get();
    for (const [k, b] of looks) { b.classList.toggle("on", lookOn(v, k)); b.setAttribute("aria-pressed", String(lookOn(v, k))); }
    grounds.forEach((b, i) => { b.classList.toggle("on", v.ground === i); b.setAttribute("aria-pressed", String(v.ground === i)); });
    if (Number(bright.value) !== v.bright) bright.value = v.bright;
    if (Number(tint.value) !== v.tint) tint.value = v.tint;
    if (playB) { playB.textContent = v.play ? "❚❚" : "▶"; playB.classList.toggle("on", !!v.play); }
  };
}
