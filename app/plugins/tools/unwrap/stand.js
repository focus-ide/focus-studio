// Which way a piece lies in the square: its long straight edges along the sides, the top of the thing up.
import { box } from "./plane.js";
import { next, runs } from "./surface.js";

const QUARTER = Math.PI / 2;
/** Edges this near to one direction (2 degrees) are along it, and that much of the border has to be for the piece to be a straight one. */
const NEAR = (2 * Math.PI) / 180, STRAIGHT = 0.4;
/** A floor so many times longer than wide lies along the texture, as a belt does. */
const LONG = 4;
/** Where the pattern was given a way it is laid along the border only if that is so near to it (8 degrees). */
const LITTLE = (8 * Math.PI) / 180;

/** Turns a piece { P, tris, uv, way? } where it lies; v goes up here: the way of the pattern, or the top of the thing. It is never mirrored. true: it is a floor, up means little there. */
export function stand(p) {
  const { uv } = p, asked = runs(p)?.turn, up = asked === undefined ? upward(p) : { turn: asked, sure: true, floor: false }, border = straight(p), { turn: tight, long, short, across } = box(uv);
  const along = border !== undefined && asked !== undefined && Math.abs(asked - border - QUARTER * Math.round((asked - border) / QUARTER)) > LITTLE ? undefined : border, base = along ?? (up.sure ? up.turn - QUARTER : tight);
  if (up.floor && long > LONG * short) up.turn = across;
  // of the four turns that keep the edges straight the one that brings the top nearest to up
  const turn = QUARTER - (base + QUARTER * Math.round((up.turn - base) / QUARTER)), c = Math.cos(turn), s = Math.sin(turn);
  for (let k = 0; k < uv.length; k += 2) { const [x, y] = [uv[k], uv[k + 1]]; uv[k] = c * x - s * y; uv[k + 1] = s * x + c * y; }
  return up.floor;
}

/** The direction in the layout in which the surface goes up: { turn: its angle, sure: is it a wall, floor: is it none }. On a floor and a ceiling the back is up, as on a plan. */
function upward({ P, tris, uv }) {
  const slope = [[0, 0], [0, 0], [0, 0]];
  let all = 0;
  for (let k = 0; k < tris.length; k += 3) {
    const [i, j, l] = [tris[k], tris[k + 1], tris[k + 2]], ax = uv[j * 2] - uv[i * 2], ay = uv[j * 2 + 1] - uv[i * 2 + 1], bx = uv[l * 2] - uv[i * 2], by = uv[l * 2 + 1] - uv[i * 2 + 1];
    all += Math.abs(ax * by - ay * bx);
    // (the slope of x, y and z over the triangle, by its area)
    for (let c = 0; c < 3; c++) { const a = P[j * 3 + c] - P[i * 3 + c], b = P[l * 3 + c] - P[i * 3 + c]; slope[c][0] += a * by - b * ay; slope[c][1] += b * ax - a * bx; }
  }
  const [x, y, z] = slope, steep = Math.hypot(...y) / (all || 1), [u, v] = steep > 0.3 ? y : Math.hypot(...z) > 0.3 * all ? z.map((d) => -d) : x;
  return { turn: Math.atan2(v, u), sure: steep > 0.6, floor: steep <= 0.3 };
}

/** The angle along which much of the border runs, or square to it; undefined: the piece has no such edges. */
function straight({ tris, uv }) {
  const n = uv.length / 2, met = new Map(), edges = [];
  for (let k = 0; k < tris.length; k++) { const a = tris[k], b = tris[next(k)], key = Math.min(a, b) * n + Math.max(a, b); met.set(key, met.has(key) ? -1 : k); }
  let all = 0;
  for (const k of met.values()) if (k >= 0) {
    const a = tris[k], b = tris[next(k)], x = uv[b * 2] - uv[a * 2], y = uv[b * 2 + 1] - uv[a * 2 + 1], long = Math.hypot(x, y);
    edges.push([((Math.atan2(y, x) % QUARTER) + QUARTER) % QUARTER, long]); all += long;
  }
  edges.sort((a, b) => a[0] - b[0]);
  // a window goes round the quarter turn: where it holds the longest edges
  let best = 0, turn, sum = 0, to = 0;
  for (let i = 0; i < edges.length; i++) {
    for (; to < i + edges.length && edges[to % edges.length][0] + (to >= edges.length ? QUARTER : 0) - edges[i][0] <= 2 * NEAR; to++) sum += edges[to % edges.length][1];
    if (sum > best * 1.0001) {
      best = sum; turn = 0;
      for (let k = i; k < to; k++) { const [t, long] = edges[k % edges.length]; turn += ((t + (k >= edges.length ? QUARTER : 0)) * long) / sum; }
    }
    sum -= edges[i][1];
  }
  return best >= STRAIGHT * all ? turn : undefined;
}
