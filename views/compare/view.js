// One file in a window of the Result frame: a model, a picture, a video, a sound, a text or a table, each by its own module. The page keeps
// to the rules of the windows (compare.js): window.focusView says where it is, so all of them stand at the same place.
// Focus's own window shows files by this page too (window/lookOver.ts, modelBox.ts): then the address tells after "#" how, and they talk by messages.
const n = Number(new URLSearchParams(location.search).get("n")), list = await (await fetch("list.json")).json(), all = list.windows.map((w) => w.file);
const box = document.getElementById("box"), t = list.texts;
const asked = (() => { try { return JSON.parse(decodeURIComponent(location.hash.slice(1)) || "null"); } catch { return null; } })();
const host = asked && window.parent !== window ? {
  ...asked,
  tell: (x) => window.parent.postMessage({ focusLook: x }, "*"),
  hear: (f) => addEventListener("message", (e) => { if (e.source === window.parent && e.data?.focusLook) f(e.data.focusLook); }),
} : undefined;
const at = host?.at ?? n, me = list.windows[at];

export const say = (text) => { const d = document.createElement("div"); d.className = "say"; d.textContent = text; box.append(d); return d; };
/** The window before this one with a file of the same kind: what changed is counted from it. */
const before = host ? undefined : list.windows.slice(0, at).reverse().find((w) => w.file?.kind === me.file.kind)?.file;
if (host?.as === "pop") addEventListener("keydown", (e) => { // the keys of the window around it
  if (e.ctrlKey || e.altKey || e.metaKey || (e.key !== "Escape" && (me.file.kind !== "model" || e.target instanceof HTMLInputElement))) return;
  if (["Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) { e.preventDefault(); host.tell({ key: e.key }); }
});

const by = { model: "models.js", image: "pictures.js", video: "media.js", audio: "media.js", text: "texts.js" };
try {
  if (!by[me.file.kind]) throw new Error(t.noView);
  const m = await import(`./${by[me.file.kind]}`);
  await m.show(box, me.file, { t, before, say, host, all });
  if (me.file.kind !== "model") host?.tell({ ready: true });
} catch (e) {
  console.error(e);
  host?.tell({ failed: String(e?.message ?? e), at });
  box.replaceChildren();
  if (host?.as !== "box") say(`${me.file.name}\n${t.cannot}: ${e?.message ?? e}`);
}
