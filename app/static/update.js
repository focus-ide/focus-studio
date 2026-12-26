// The page of the small window of an update (src/main/core/updateCard.ts fills it).
/** Puts the words in; returns how tall the window must be and where the bar is. */
function fill(say) {
  const el = (id) => document.getElementById(id);
  for (const id of ["title", "versions", "news", "foot"]) el(id).textContent = say[id];
  el("lines").replaceChildren(...say.lines.map((x) => { const li = document.createElement("li"); li.textContent = x; return li; }));
  el("new").hidden = !say.lines.length;
  document.documentElement.style.setProperty("--fill", say.fill);
  document.documentElement.style.setProperty("--track", say.track);
  const b = el("bar").getBoundingClientRect();
  return { height: Math.ceil(document.querySelector("main").getBoundingClientRect().height), bar: { x: b.x, y: b.y, width: b.width, height: b.height } };
}
/** Without the bar, for the picture; ready when it is on the screen. */
function still(on) {
  document.body.classList.toggle("still", on);
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));
}
