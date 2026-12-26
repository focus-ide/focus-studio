// One file in a window of the Result frame: a model, a picture, a video, a sound, a text or a table, each by its own module. The page keeps
// to the rules of the windows (compare.js): window.focusView says where it is, so all of them stand at the same place.
const n = Number(new URLSearchParams(location.search).get("n")), list = await (await fetch("list.json")).json(), me = list.windows[n];
const box = document.getElementById("box"), t = list.texts;

export const say = (text) => { const d = document.createElement("div"); d.className = "say"; d.textContent = text; box.append(d); return d; };
/** The window before this one with a file of the same kind: what changed is counted from it. */
const before = [...list.windows].slice(0, n).reverse().find((w) => w.file?.kind === me.file.kind)?.file;

const by = { model: "models.js", image: "pictures.js", video: "media.js", audio: "media.js", text: "texts.js" };
try {
  if (!by[me.file.kind]) throw new Error(t.noView);
  const m = await import(`./${by[me.file.kind]}`);
  await m.show(box, me.file, { t, before, say });
} catch (e) { console.error(e); box.replaceChildren(); say(`${me.file.name}\n${t.cannot}: ${e?.message ?? e}`); }
