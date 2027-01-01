// moves.json: how the parts of a thing move, by their names: { "Visor": { "kind": "turn", "axis": [x, y, z], "at": [x, y, z], "from": 0, "to": 90, "with": ["Strap"] } }, in the coordinates of the .glb, y up. from and to are counted
// from where the part stands in the file. turn: degrees round the axis that goes through at (mm); slide: mm along the axis; off: it is taken off. with: other parts that go along, if they are not named after it (Visor__strap).
const three = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));

/** What the file of the role "moves" says: [{ name, kind, axis, at, from, to, with }]; undefined: there is none. */
export async function movesOf(job) {
  const path = job.files.moves?.[0];
  if (!path) return undefined;
  let all;
  try { all = JSON.parse((await job.io.text(path)).replace(/^\uFEFF/, "")); } catch (e) { throw new Error(`moves.json cannot be read: ${e.message}`); }
  return Object.entries(all ?? {}).map(([name, m]) => {
    const bad = !["turn", "slide", "off"].includes(m?.kind) ? "kind is turn, slide or off" : m.kind === "off" ? "" : !three(m.axis) || !m.axis.some(Boolean) ? "axis is a direction [x, y, z]"
      : ![m.from, m.to].every((n) => typeof n === "number" && Number.isFinite(n)) ? "from and to are numbers" : m.kind === "turn" && !three(m.at) ? "at is a point of the axis [x, y, z], mm" : "";
    if (bad) throw new Error(`moves.json, ${name}: ${bad}`);
    return { ...m, name, with: Array.isArray(m.with) ? m.with : [] };
  });
}
/** The side from which a way is seen best: along the axis of a turn, across that of a slide. */
export const bestSide = ({ kind, axis }) => { const most = axis.map(Math.abs).indexOf(Math.max(...axis.map(Math.abs))); return kind === "turn" ? ["left", "top", "front"][most] : ["front", "left", "left"][most]; };
