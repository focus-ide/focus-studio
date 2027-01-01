// Focus - the field a view puts its cards on: it is moved and zoomed by hand, things on it are dragged, lines join them.
// The view draws the cards and decides what is under the cursor; the field keeps the camera and the hand:
//
//   const field = createField(stage, {
//     size()     { w, h } of the stage, px
//     area()     { l, t, r, b } - the part of the stage free of the view's own panels, px
//     content()  { x0, y0, x1, y1 } in the world - what may not be lost behind the window's edge; null - there is nothing
//     kick()     ask for a frame: something has changed
//   });
//   each frame:  moving = field.step(ms); world.style.transform = field.transform();
//   pointerdown:   field.press(e, p, thing)   thing = { take(), move(w), drop(), back() } to drag, none - the camera is moved;
//                                             false - another finger holds the field, this one is not taken
//   pointermove:   field.drag(e, p)           false - still a click, not a drag; while dragging the stage has the class "drag"
//   pointerup:     field.release(e)           { at, moved } - where in the world it was pressed and whether it was a drag
//   pointercancel: field.cancel(e)            no click and no throw, the thing goes back() to where it was taken
//   wheel:         field.zoom(p, dy)
//
// p is a point of the stage in px, w and at are points of the world: screen = world * cam.z + (cam.x, cam.y).
// The camera is read by the view (field.cam) and written only here.

const ZOOM_TAU = 45, PAN_TAU = 130, EDGE_TAU = 40, RUBBER_TAU = 85;     // ms: the zoom catching up, inertia fading, the same past an edge, the return from an edge
const Z_MIN = 0.08, Z_MAX = 4, FIT_MIN = 0.12, FIT_MAX = 1.6;
const DRAG_PX = 4, FRESH_MS = 90;                                       // less travel is a click; released sooner after a move - inertia

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Whole device pixels: a layer moved by them is not resampled at fractions of a pixel (text does not shake). */
export const snapPx = v => { const d = window.devicePixelRatio || 1; return Math.round(v * d) / d; };

export function createField(stage, { size, area, content, kick }) {
  // tx/ty - a smooth flight; zT - the target scale, (ax, ay) - the point of the screen that stands still while z follows it,
  // (wx, wy) - the world point under it; vx/vy - inertia of a move (px/ms)
  const cam = { x: 0, y: 0, z: 1, zT: 1, tx: null, ty: null, vx: 0, vy: 0, ax: null, ay: null, wx: 0, wy: 0 };
  let hold = null;                                       // a button is down

  const toWorld = p => ({ x: (p.x - cam.x) / cam.z, y: (p.y - cam.y) / cam.z });
  const setAnchor = (mx, my) => { cam.ax = mx; cam.ay = my; cam.wx = (mx - cam.x) / cam.z; cam.wy = (my - cam.y) / cam.z; };

  // Edges: a move pulls past them with resistance ("rubber"), then the camera springs back.
  function bounds() {
    const b = content();
    if (!b) return null;
    const { w, h } = size(), z = cam.z;
    return { lx: w * 0.3 - b.x1 * z, hx: w * 0.7 - b.x0 * z, ly: h * 0.3 - b.y1 * z, hy: h * 0.7 - b.y0 * z };
  }
  const inside = B => !B || (cam.x >= B.lx && cam.x <= B.hx && cam.y >= B.ly && cam.y <= B.hy);
  function rubber(v, lo, hi) {
    const { w, h } = size(), R = 0.22 * Math.max(w, h), f = o => R * (1 - 1 / (1 + o * 0.55 / R));
    return v < lo ? lo - f(lo - v) : v > hi ? hi + f(v - hi) : v;
  }

  // The camera follows the target scale exponentially (~150 ms) and keeps the point under the cursor.
  function step(dt) {
    let moving = false;
    if (cam.tx != null) {
      const dx = cam.tx - cam.x, dy = cam.ty - cam.y;
      if (Math.hypot(dx, dy) < 0.5) { cam.x = cam.tx; cam.y = cam.ty; cam.tx = cam.ty = null; }
      else { cam.x += dx * 0.2; cam.y += dy * 0.2; moving = true; }
    }
    const zooming = cam.zT !== cam.z, panning = hold && hold.moved && !hold.thing;
    if (zooming) {
      const x = cam.x, y = cam.y;
      const lz = Math.log(cam.zT / cam.z);
      cam.z = Math.abs(lz) < 0.0008 ? cam.zT : cam.z * Math.exp(lz * (1 - Math.exp(-dt / ZOOM_TAU)));
      cam.x = cam.ax - cam.wx * cam.z; cam.y = cam.ay - cam.wy * cam.z;
      if (panning) { hold.rawX += cam.x - x; hold.rawY += cam.y - y; }   // the hand goes on from where the zoom has brought it
      moving = true;
    }
    if (!panning && cam.tx == null) {
      let B = null;
      if (cam.vx || cam.vy) {
        cam.x += cam.vx * dt; cam.y += cam.vy * dt;
        B = bounds();
        const k = Math.exp(-dt / (inside(B) ? PAN_TAU : EDGE_TAU));
        cam.vx *= k; cam.vy *= k;
        if (Math.hypot(cam.vx, cam.vy) < 0.01) cam.vx = cam.vy = 0;
        moving = true;
      }
      if (!zooming) {
        B = B || bounds();
        if (B) {
          const gx = clamp(cam.x, B.lx, B.hx), gy = clamp(cam.y, B.ly, B.hy);
          if (Math.abs(gx - cam.x) > 0.4 || Math.abs(gy - cam.y) > 0.4) {
            const a = 1 - Math.exp(-dt / RUBBER_TAU);
            cam.x += (gx - cam.x) * a; cam.y += (gy - cam.y) * a;
            moving = true;
          } else { cam.x = gx; cam.y = gy; }
        }
      }
      if (!zooming && cam.ax != null) setAnchor(cam.ax, cam.ay);
    }
    return moving;
  }
  const transform = () => `translate(${snapPx(cam.x).toFixed(2)}px,${snapPx(cam.y).toFixed(2)}px) scale(${cam.z.toFixed(4)})`;

  // The whole box in the window: at once or in a flight (the scale changes at once either way).
  function fit(box, immediate) {
    if (!box) return;
    const A = area(), z = clamp(Math.min((A.r - A.l) / (box.x1 - box.x0), (A.b - A.t) / (box.y1 - box.y0)), FIT_MIN, FIT_MAX);
    cam.z = cam.zT = z;
    cam.vx = cam.vy = 0;
    const x = (A.l + A.r) / 2 - (box.x0 + box.x1) / 2 * z, y = (A.t + A.b) / 2 - (box.y0 + box.y1) / 2 * z;
    if (immediate) { cam.x = x; cam.y = y; cam.tx = cam.ty = null; } else { cam.tx = x; cam.ty = y; }
    kick();
  }
  // To a rectangle of the world after a click. A click means it is readable already: the camera never zooms in.
  // It fits the window - move just enough to see it whole; it does not - zoom out smoothly until it does.
  function reveal(x0, y0, x1, y1) {
    if (cam.zT !== cam.z) { cam.z = cam.zT; cam.x = cam.ax - cam.wx * cam.z; cam.y = cam.ay - cam.wy * cam.z; }
    cam.vx = cam.vy = 0;
    const A = area(), z = cam.z, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const z2 = Math.max(Z_MIN, Math.min(z, 0.97 * Math.min((A.r - A.l) / Math.max(1, x1 - x0), (A.b - A.t) / Math.max(1, y1 - y0))));
    // zoom out around the frame's centre (it stays where it was on the screen), then move so the whole frame is in the window
    let tx = (cam.tx ?? cam.x) + cx * (z - z2), ty = (cam.ty ?? cam.y) + cy * (z - z2);
    const X0 = x0 * z2 + tx, X1 = x1 * z2 + tx, Y0 = y0 * z2 + ty, Y1 = y1 * z2 + ty;
    if (X0 < A.l) tx += A.l - X0; else if (X1 > A.r) tx -= X1 - A.r;
    if (Y0 < A.t) ty += A.t - Y0; else if (Y1 > A.b) ty -= Y1 - A.b;
    if (z - z2 < 1e-4) {
      if (Math.abs(tx - (cam.tx ?? cam.x)) < 1 && Math.abs(ty - (cam.ty ?? cam.y)) < 1) return;
      cam.tx = tx; cam.ty = ty; kick(); return;
    }
    // scale and move in one go: a world point that stands still on the screen while z -> z2 brings the camera exactly to (tx, ty)
    const wx = (tx - cam.x) / (z - z2), wy = (ty - cam.y) / (z - z2);
    cam.tx = cam.ty = null;
    cam.wx = wx; cam.wy = wy; cam.ax = cam.x + wx * z; cam.ay = cam.y + wy * z;
    cam.zT = z2;
    kick();
  }

  function press(e, p, thing) {
    if (hold && hold.pid !== e.pointerId) return false;
    cancel();                                            // its release never came
    hold = { thing: thing || null, at: toWorld(p), pid: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, t: e.timeStamp,
      moved: false, vx: 0, vy: 0, rawX: 0, rawY: 0 };
    cam.vx = cam.vy = 0;
    return true;
  }
  function drag(e, p) {
    if (!hold || hold.pid !== e.pointerId) return false;
    if (!e.buttons) { cancel(); return false; }          // the button came up where the stage could not hear it
    if (!hold.moved) {
      if (Math.hypot(e.clientX - hold.sx, e.clientY - hold.sy) < DRAG_PX) return false;
      hold.moved = true;
      try { stage.setPointerCapture(hold.pid); } catch (_) { /* fine */ }
      stage.classList.add('drag');
      if (hold.thing) hold.thing.take();
      else { cam.tx = cam.ty = null; hold.rawX = cam.x; hold.rawY = cam.y; }
    }
    const dt = Math.max(1, e.timeStamp - hold.t), dx = e.clientX - hold.x, dy = e.clientY - hold.y;
    hold.x = e.clientX; hold.y = e.clientY; hold.t = e.timeStamp;
    if (hold.thing) { hold.thing.move(toWorld(p)); kick(); return true; }
    hold.vx = hold.vx * 0.4 + dx / dt * 0.6; hold.vy = hold.vy * 0.4 + dy / dt * 0.6;
    hold.rawX += dx; hold.rawY += dy;
    const B = bounds();
    cam.x = B ? rubber(hold.rawX, B.lx, B.hx) : hold.rawX;
    cam.y = B ? rubber(hold.rawY, B.ly, B.hy) : hold.rawY;
    if (cam.zT !== cam.z) setAnchor(cam.ax, cam.ay);
    kick();
    return true;
  }
  function release(e) {
    const h = hold;
    if (!h || h.pid !== e.pointerId) return null;
    hold = null;
    stage.classList.remove('drag');
    if (h.moved && h.thing) h.thing.drop();
    else if (h.moved && e.timeStamp - h.t < FRESH_MS && inside(bounds())) { cam.vx = h.vx; cam.vy = h.vy; }   // released in motion
    kick();
    return { at: h.at, moved: h.moved };
  }
  function cancel(e) {
    const h = hold;
    if (!h || (e && h.pid !== e.pointerId)) return;
    hold = null;
    stage.classList.remove('drag');
    if (h.moved && h.thing) h.thing.back();
    kick();
  }
  function zoom(p, dy) {
    cam.tx = cam.ty = null;
    cam.vx = cam.vy = 0;
    cam.zT = clamp(cam.zT * Math.exp(-dy * 0.0024), Z_MIN, Z_MAX);
    setAnchor(p.x, p.y);
    kick();
  }

  return { cam, toWorld, step, transform, fit, reveal, press, drag, release, cancel, zoom, get pressed() { return !!hold; }, get dragging() { return !!hold && hold.moved; } };
}

// Lines between cards. A card is { x, y, w, h, s }: its centre, size and scale in the world.
/** Where a line from the card's centre towards the point leaves its edge. */
export function edgePoint(it, to) {
  const hw = it.w * it.s / 2, hh = it.h * it.s / 2, dx = to.x - it.x, dy = to.y - it.y;
  if (!dx && !dy) return { x: it.x, y: it.y };
  const s = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9));
  return { x: it.x + dx * s, y: it.y + dy * s };
}
/** A line from edge to edge, bent sideways by the share of its length: { d (an SVG path), p1, p2 }. */
export function linkPath(a, b, bend) {
  const f = v => v.toFixed(1), p1 = edgePoint(a, b), p2 = edgePoint(b, a), dx = p2.x - p1.x, dy = p2.y - p1.y;
  const qx = (p1.x + p2.x) / 2 - dy * bend, qy = (p1.y + p2.y) / 2 + dx * bend;
  return { d: `M${f(p1.x)},${f(p1.y)} Q${f(qx)},${f(qy)} ${f(p2.x)},${f(p2.y)}`, p1, p2 };
}
