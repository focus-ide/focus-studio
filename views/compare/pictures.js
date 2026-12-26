// A picture (and the picture of a video): moved by the mouse, scaled by the wheel about the cursor. The place is told in shares of the
// picture, so versions of different sizes stand alike.

/** Lets el (w x h) be moved and scaled in the box; now() is called after each change. */
export function zoomable(box, el, w, h) {
  const pan = document.createElement("div");
  pan.className = "pan";
  el.classList.add("zoom");
  box.append(el, pan);
  const v = { x: 0.5, y: 0.5, z: 1 };
  let fit = 1, drag;
  const place = () => {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    fit = Math.min(W / w, H / h, 4);
    const k = fit * v.z;
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    el.style.transform = `translate(${W / 2 - v.x * w * k}px, ${H / 2 - v.y * h * k}px) scale(${k})`;
    el.style.imageRendering = k > 3 ? "pixelated" : "";
  };
  const keep = () => { const free = 0.5 / v.z; v.x = v.z <= 1 ? 0.5 : Math.min(1 - free * 0.2, Math.max(free * 0.2, v.x)); v.y = v.z <= 1 ? 0.5 : Math.min(1 - free * 0.2, Math.max(free * 0.2, v.y)); };
  pan.addEventListener("pointerdown", (e) => { pan.setPointerCapture(e.pointerId); drag = [e.clientX, e.clientY]; });
  pan.addEventListener("pointermove", (e) => {
    if (!drag) return;
    v.x -= (e.clientX - drag[0]) / (w * fit * v.z);
    v.y -= (e.clientY - drag[1]) / (h * fit * v.z);
    drag = [e.clientX, e.clientY];
    keep();
    place();
  });
  for (const type of ["pointerup", "pointercancel"]) pan.addEventListener(type, () => { drag = undefined; });
  pan.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = box.getBoundingClientRect(), k = fit * v.z, dx = (e.clientX - r.left - r.width / 2) / (w * k), dy = (e.clientY - r.top - r.height / 2) / (h * k);
    const z = Math.min(40, Math.max(1, v.z * Math.exp(-e.deltaY * (e.deltaMode ? 30 : 1) * 0.0016))), by = 1 - v.z / z;
    v.x += dx * by;
    v.y += dy * by;
    v.z = z;
    keep();
    place();
  }, { passive: false });
  pan.addEventListener("dblclick", () => { Object.assign(v, { x: 0.5, y: 0.5, z: 1 }); place(); });
  new ResizeObserver(place).observe(box);
  place();
  return { pan, get: () => ({ ...v }), set: (s) => { Object.assign(v, { x: s.x, y: s.y, z: s.z }); place(); } };
}

export async function show(box, file, { t, say }) {
  const img = new Image(), wait = say(t.reading);
  img.draggable = false;
  img.src = file.url;
  await img.decode();
  wait.remove();
  const w = img.naturalWidth || 1000, h = img.naturalHeight || 1000, zoom = zoomable(box, img, w, h), foot = document.createElement("div"), size = document.createElement("span");
  foot.className = "foot";
  size.className = "n";
  size.textContent = `${w} × ${h}`;
  foot.append(size);
  box.append(foot);
  window.focusView = zoom;
}
