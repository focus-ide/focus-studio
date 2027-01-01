// seen.json: from where the one who uses a thing sees it: { "eye": [x, y, z], "look": [x, y, z], "side": "left", "why": "…" }, mm, y up, in the coordinates of the .glb. For the tools in a process of their own and in a window alike.

const place = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));

/** What the file of the role "seen" says; undefined: there is none. A file that says something else is told: a sheet from a wrong place would pass for the right one. */
export async function seenOf(job) {
  const path = job.files.seen?.[0];
  if (!path) return undefined;
  let s;
  try { s = JSON.parse((await job.io.text(path)).replace(/^\uFEFF/, "")); } catch (e) { throw new Error(`seen.json cannot be read: ${e.message}`); }
  if (!place(s?.eye) || !place(s?.look) || s.eye.every((v, c) => v === s.look[c])) throw new Error('seen.json is { "eye": [x, y, z], "look": [x, y, z], "side": "left", "why": "…" }: two different places in mm, y up, as the tool measure tells them');
  return { eye: s.eye, look: s.look, side: typeof s.side === "string" ? s.side : "", why: typeof s.why === "string" ? s.why : "" };
}
