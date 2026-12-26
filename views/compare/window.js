// Runs first in every page of the windows side by side (put into it by Focus, main/result/resultWindows.ts). It gives the page's
// frames, its clock and its hold of the pointer into the hands of the page around it (compare.js), so that several scenes that get the
// same moves of the mouse and the keys stay together to the pixel. Alone, outside of the windows, it does nothing.
(() => {
  const host = (() => { try { return window.parent !== window && window.parent.focusWindows; } catch { return undefined; } })();
  if (!host) return;
  const own = { raf: window.requestAnimationFrame.bind(window), now: performance.now.bind(performance), date: Date.now.bind(Date) };
  let queue = new Map(), drawn, id = 0, at; // drawn, at: the frame that is being drawn and its time
  window.requestAnimationFrame = (f) => { queue.set(++id, f); return id; };
  window.cancelAnimationFrame = (n) => { queue.delete(n); drawn?.delete(n); };
  performance.now = () => at ?? own.now();
  Date.now = () => (at === undefined ? own.date() : Math.round(performance.timeOrigin + at));

  // a copy of an event belongs to no real pointer: holding it must not fail
  const held = new Map(); // pointer -> the element that holds it
  const E = Element.prototype, set = E.setPointerCapture, drop = E.releasePointerCapture, has = E.hasPointerCapture;
  E.setPointerCapture = function (p) { held.set(p, this); try { set.call(this, p); } catch { /* a copy */ } };
  E.releasePointerCapture = function (p) { if (held.get(p) === this) held.delete(p); try { drop.call(this, p); } catch { /* a copy */ } };
  E.hasPointerCapture = function (p) { return held.get(p) === this || has.call(this, p); };
  // one window alone can lock the mouse: in the others the page is told that it has it too
  let locked = null;
  const real = Object.getOwnPropertyDescriptor(Document.prototype, "pointerLockElement"), lock = E.requestPointerLock, free = Document.prototype.exitPointerLock;
  Object.defineProperty(document, "pointerLockElement", { configurable: true, get: () => locked ?? real.get.call(document) });
  const tell = () => document.dispatchEvent(new Event("pointerlockchange"));
  E.requestPointerLock = function (...a) { if (host.leads(window)) return lock.apply(this, a); locked = this; tell(); return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; tell(); } else free.call(document); };

  let density = 1;
  const dpr = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
  Object.defineProperty(window, "devicePixelRatio", { configurable: true, get: () => (dpr?.get ? dpr.get.call(window) : 1) * density });

  host.join(window, {
    now: own.now, held,
    /** Draws a frame at this moment of the page's own clock. */
    frame(t) {
      drawn = queue;
      queue = new Map();
      at = t;
      for (const f of drawn.values()) try { f(t); } catch (e) { setTimeout(() => { throw e; }); }
      drawn = at = undefined;
    },
    unlock() { if (locked) { locked = null; tell(); } },
    density(k) { if (k !== density) { density = k; window.dispatchEvent(new Event("resize")); } },
  });
})();
