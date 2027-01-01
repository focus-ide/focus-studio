// A video or a sound. Several of them go together; one alone is heard: the one that was clicked last, from the same moment.
import { zoomable } from "./pictures.js";

const clock = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "–:––");

export async function show(box, file, { t, say }) {
  const wait = say(t.reading), m = document.createElement(file.kind), n = Number(new URLSearchParams(location.search).get("n"));
  m.preload = "auto";
  m.src = file.url;
  await new Promise((ok, no) => { m.addEventListener("loadedmetadata", ok, { once: true }); m.addEventListener("error", () => no(new Error(m.error?.message || t.noView)), { once: true }); });
  wait.remove();

  const bar = document.createElement("div"), play = document.createElement("button"), at = document.createElement("span"), seek = document.createElement("input"), ear = document.createElement("button");
  bar.className = "play";
  Object.assign(seek, { type: "range", min: 0, max: 1000, value: 0 });
  seek.setAttribute("aria-label", t.moment);
  play.title = t.playTip;
  ear.title = t.hearTip;
  bar.append(play, at, seek, ear);
  let heard = 0, zoom, wave; // which window is heard
  if (file.kind === "video") zoom = zoomable(box, m, m.videoWidth || 640, m.videoHeight || 360);
  else wave = await drawn(box, file, m).catch(() => undefined);
  box.append(bar);

  const draw = () => {
    play.textContent = m.paused ? "▶" : "❚❚";
    at.textContent = `${clock(m.currentTime)} / ${clock(m.duration)}`;
    if (document.activeElement !== seek || !seek.matches(":active")) seek.value = String((m.currentTime / (m.duration || 1)) * 1000);
    m.muted = heard !== n;
    ear.textContent = m.muted ? "🔇" : "🔊";
    ear.classList.toggle("on", !m.muted);
    wave?.();
    requestAnimationFrame(draw);
  };
  const toggle = () => { if (m.paused) void m.play().catch(() => undefined); else m.pause(); };
  play.addEventListener("click", toggle);
  seek.addEventListener("input", () => { m.currentTime = (Number(seek.value) / 1000) * (m.duration || 0); });
  ear.addEventListener("click", (e) => { if (e.isTrusted) heard = heard === n ? -1 : n; });
  box.addEventListener("pointerdown", (e) => { if (e.isTrusted) heard = n; }, true);
  addEventListener("keydown", (e) => {
    if (e.code === "Space") { e.preventDefault(); if (e.isTrusted) toggle(); }
    if (e.code === "ArrowLeft" || e.code === "ArrowRight") { e.preventDefault(); m.currentTime = Math.min(m.duration, Math.max(0, m.currentTime + (e.code === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 1 : 5))); }
  });
  draw();

  window.focusView = {
    get: () => ({ ...(zoom?.get() ?? {}), time: Math.round(m.currentTime * 20) / 20, paused: m.paused, heard }),
    set: (s) => {
      if (zoom && s.z) zoom.set(s);
      heard = s.heard;
      const to = Math.min(s.time, m.duration || s.time);
      if (Math.abs(m.currentTime - to) > (s.paused ? 0.03 : 0.18)) m.currentTime = to; // (small steps apart are not heard, a jump would be)
      if (s.paused !== m.paused) { if (s.paused) m.pause(); else if (to < (m.duration || Infinity)) void m.play().catch(() => undefined); }
    },
  };
}

/** The shape of a sound: a click goes to that moment. */
async function drawn(box, file, m) {
  const hold = document.createElement("div"), c = document.createElement("canvas");
  hold.className = "wave";
  hold.append(c);
  box.append(hold);
  const ctx = new OfflineAudioContext(1, 1, 22050), sound = await ctx.decodeAudioData(await (await fetch(file.url)).arrayBuffer()), data = sound.getChannelData(0), N = 900, peaks = [];
  for (let i = 0; i < N; i++) { let top = 0; for (let k = Math.floor((i * data.length) / N), to = Math.floor(((i + 1) * data.length) / N); k < to; k += 4) top = Math.max(top, Math.abs(data[k])); peaks.push(top); }
  c.addEventListener("click", (e) => { m.currentTime = (e.offsetX / c.clientWidth) * m.duration; });
  let was = "";
  return () => {
    const w = c.clientWidth, h = c.clientHeight, k = devicePixelRatio, x = m.currentTime / (m.duration || 1), key = `${w} ${h} ${Math.round(x * w)}`;
    if (key === was || !w) return;
    was = key;
    c.width = w * k;
    c.height = h * k;
    const g = c.getContext("2d"), bw = c.width / N;
    for (let i = 0; i < N; i++) { const p = Math.max(1, peaks[i] * c.height * 0.94); g.fillStyle = i / N < x ? "#7fb2ff" : "#48505d"; g.fillRect(i * bw, (c.height - p) / 2, Math.max(1, bw * 0.7), p); }
  };
}
