// An AI's hands on its copy of the page: fingers, mouse, wheel, keys, JavaScript.
import { sleep } from "../core/processes";
import { DUO_DEVICES, type DuoCopy } from "./resultPage";

/** A key as the page sees it: key, code and Windows key code ("ArrowLeft", "Space", "a", "Enter"...). */
export function duoKeyOf(k: string): { key: string; code: string; vk: number; text?: string } {
  const named: Record<string, [string, string, number]> = {
    left: ["ArrowLeft", "ArrowLeft", 37], arrowleft: ["ArrowLeft", "ArrowLeft", 37], up: ["ArrowUp", "ArrowUp", 38],
    arrowup: ["ArrowUp", "ArrowUp", 38], right: ["ArrowRight", "ArrowRight", 39], arrowright: ["ArrowRight", "ArrowRight", 39],
    down: ["ArrowDown", "ArrowDown", 40], arrowdown: ["ArrowDown", "ArrowDown", 40], enter: ["Enter", "Enter", 13],
    return: ["Enter", "Enter", 13], escape: ["Escape", "Escape", 27], esc: ["Escape", "Escape", 27], " ": [" ", "Space", 32],
    space: [" ", "Space", 32], spacebar: [" ", "Space", 32], tab: ["Tab", "Tab", 9], backspace: ["Backspace", "Backspace", 8],
    shift: ["Shift", "ShiftLeft", 16], control: ["Control", "ControlLeft", 17], ctrl: ["Control", "ControlLeft", 17],
    alt: ["Alt", "AltLeft", 18], delete: ["Delete", "Delete", 46],
  };
  const n = named[k.toLowerCase()] ?? (k === " " ? named[" "] : undefined);
  if (n) return { key: n[0], code: n[1], vk: n[2], text: n[0] === " " ? " " : n[0] === "Enter" ? "\r" : undefined };
  if (k.length === 1) {
    const up = k.toUpperCase();
    if (/[A-Z]/.test(up)) return { key: k, code: "Key" + up, vk: up.charCodeAt(0), text: k };
    if (/[0-9]/.test(k)) return { key: k, code: "Digit" + k, vk: k.charCodeAt(0), text: k };
    return { key: k, code: "", vk: 0, text: k };
  }
  const f = /^f(\d{1,2})$/i.exec(k);
  return f ? { key: "F" + f[1], code: "F" + f[1], vk: 111 + Number(f[1]) } : { key: k, code: k, vk: 0 };
}

export const duoTouchOf = (c: DuoCopy) => c.dbg && DUO_DEVICES[c.device].mobile;

/** A touch (phones) or a mouse press (desktop) on the copy: down at the first point, along the path, up at the last. */
export async function duoCopyPointer(c: DuoCopy, pts: { x: number; y: number }[], ms: number) {
  const wc = c.win.webContents, touch = duoTouchOf(c);
  const steps = pts.length > 1 ? Math.max(6, Math.round(ms / 16)) : 0;
  const at = (i: number) => {
    if (pts.length < 2) return pts[0];
    const t = i / steps, a = pts[0], b = pts[pts.length - 1];
    return { x: Math.round(a.x + (b.x - a.x) * t), y: Math.round(a.y + (b.y - a.y) * t) };
  };
  const p0 = pts[0];
  if (touch) {
    const send = (type: string, p?: { x: number; y: number }) =>
      wc.debugger.sendCommand("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
    await send("touchStart", p0);
    if (!steps) await sleep(ms);
    for (let i = 1; i <= steps; i++) { await sleep(ms / steps); await send("touchMove", at(i)); }
    await send("touchEnd");
  } else {
    wc.sendInputEvent({ type: "mouseMove", x: p0.x, y: p0.y });
    wc.sendInputEvent({ type: "mouseDown", x: p0.x, y: p0.y, button: "left", clickCount: 1 });
    if (!steps) await sleep(ms);
    for (let i = 1; i <= steps; i++) {
      await sleep(ms / steps);
      const p = at(i);
      wc.sendInputEvent({ type: "mouseMove", x: p.x, y: p.y, modifiers: ["leftbuttondown"] });
    }
    const pe = at(steps);
    wc.sendInputEvent({ type: "mouseUp", x: pe.x, y: pe.y, button: "left", clickCount: 1 });
  }
}

/** One phase of a held touch (result_touch): down, move (gliding over ms), up or cancel. Fingers by id; on desktop the
 *  mouse button is the one finger (a move with no button down just moves the mouse). */
export async function duoCopyTouch(c: DuoCopy, phase: string, fid: number, p: { x: number; y: number } | undefined, ms = 0) {
  const wc = c.win.webContents, held = c.touches;
  if (phase === "cancel") { await duoCopyRelease(c); return; }
  if (!duoTouchOf(c)) {
    const cur = held.get(0);
    if (phase === "down") {
      if (cur) throw new Error("the mouse button is already down: move it or lift it (up) first");
      wc.sendInputEvent({ type: "mouseMove", x: p!.x, y: p!.y });
      wc.sendInputEvent({ type: "mouseDown", x: p!.x, y: p!.y, button: "left", clickCount: 1 });
      held.set(0, p!);
      return;
    }
    if (phase === "move") {
      const from = cur ?? p!, n = ms > 0 ? Math.max(2, Math.round(ms / 16)) : 1;
      for (let i = 1; i <= n; i++) {
        if (n > 1) await sleep(ms / n);
        const q = { x: Math.round(from.x + (p!.x - from.x) * i / n), y: Math.round(from.y + (p!.y - from.y) * i / n) };
        wc.sendInputEvent({ type: "mouseMove", x: q.x, y: q.y, ...(cur ? { modifiers: ["leftbuttondown"] as Electron.InputEvent["modifiers"] } : {}) });
        if (cur) held.set(0, q);
      }
      return;
    }
    if (!cur) throw new Error("the mouse button is not down");
    const q = p ?? cur;
    wc.sendInputEvent({ type: "mouseUp", x: q.x, y: q.y, button: "left", clickCount: 1 });
    held.delete(0);
    return;
  }
  const send = (type: string) => wc.debugger.sendCommand("Input.dispatchTouchEvent",
    { type, touchPoints: type === "touchEnd" ? [] : [...held].map(([id, q]) => ({ x: q.x, y: q.y, id })) });
  if (phase === "down") {
    if (held.has(fid)) throw new Error(`finger ${fid} is already down: move it or lift it (up) first`);
    held.set(fid, p!);
    await send("touchStart");
    return;
  }
  const cur = held.get(fid);
  if (!cur) throw new Error(`finger ${fid} is not down: result_touch(down) first`);
  if (p && (phase === "move" || p.x !== cur.x || p.y !== cur.y)) {
    const n = ms > 0 ? Math.max(2, Math.round(ms / 16)) : 1;
    for (let i = 1; i <= n; i++) {
      if (n > 1) await sleep(ms / n);
      held.set(fid, { x: Math.round(cur.x + (p.x - cur.x) * i / n), y: Math.round(cur.y + (p.y - cur.y) * i / n) });
      await send("touchMove");
    }
  }
  if (phase === "up") {
    held.delete(fid);
    await send(held.size ? "touchMove" : "touchEnd"); // the other fingers stay: a lifted one is left out of the list
  }
}

/** Lifts every finger still held (a failed or cut short script, a reload): a touch cancel, or the mouse button up. */
export async function duoCopyRelease(c: DuoCopy): Promise<number> {
  const n = c.touches.size, cur = c.touches.get(0);
  c.touches.clear();
  if (!n || c.win.isDestroyed()) return n;
  const wc = c.win.webContents;
  if (duoTouchOf(c)) await wc.debugger.sendCommand("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] }).catch(() => undefined);
  else if (cur) wc.sendInputEvent({ type: "mouseUp", x: cur.x, y: cur.y, button: "left", clickCount: 1 });
  return n;
}

/** Two fingers around (x, y) going from `from` to `to` px apart; on desktop Ctrl + wheel (how a trackpad pinch arrives). */
export async function duoCopyPinch(c: DuoCopy, x: number, y: number, from: number, to: number, ms: number) {
  if (c.touches.size) throw new Error("fingers are held (result_touch): lift them first");
  const wc = c.win.webContents, steps = Math.max(4, Math.round(ms / 16));
  if (!duoTouchOf(c)) {
    const total = -100 * Math.log(Math.max(1, to) / Math.max(1, from));
    for (let i = 0; i < steps; i++) {
      await duoCopyWheel(c, x, y, 0, total / steps, true);
      await sleep(ms / steps);
    }
    return;
  }
  const d = DUO_DEVICES[c.device];
  const pts = (dist: number) => [0, 1].map((id) => ({
    id, y: Math.round(y), x: Math.round(Math.min(d.w - 1, Math.max(0, x + (id ? 1 : -1) * dist / 2))),
  }));
  const send = (type: string, dist?: number) =>
    wc.debugger.sendCommand("Input.dispatchTouchEvent", { type, touchPoints: dist == null ? [] : pts(dist) });
  await send("touchStart", from);
  for (let i = 1; i <= steps; i++) { await sleep(ms / steps); await send("touchMove", from + (to - from) * i / steps); }
  await send("touchEnd");
}

export async function duoCopyWheel(c: DuoCopy, x: number, y: number, dx: number, dy: number, ctrl: boolean) {
  const wc = c.win.webContents;
  if (c.dbg) {
    await wc.debugger.sendCommand("Input.dispatchMouseEvent",
      { type: "mouseWheel", x, y, deltaX: dx, deltaY: dy, modifiers: ctrl ? 2 : 0 });
  } else {
    wc.sendInputEvent({ type: "mouseWheel", x, y, deltaX: -dx, deltaY: -dy, ...(ctrl ? { modifiers: ["control"] as Electron.InputEvent["modifiers"] } : {}) });
  }
}

export async function duoCopyKey(c: DuoCopy, key: string, ms: number) {
  const k = duoKeyOf(key), wc = c.win.webContents;
  if (c.dbg) {
    const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
    await wc.debugger.sendCommand("Input.dispatchKeyEvent", k.text ? { type: "keyDown", ...base, text: k.text } : { type: "rawKeyDown", ...base });
    await sleep(ms);
    await wc.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  } else {
    const code = k.key === " " ? "Space" : k.key.replace(/^Arrow/, "");
    wc.sendInputEvent({ type: "keyDown", keyCode: code });
    if (k.text) wc.sendInputEvent({ type: "char", keyCode: k.text });
    await sleep(ms);
    wc.sendInputEvent({ type: "keyUp", keyCode: code });
  }
}

/** JavaScript in the agent's own copy only: its value as JSON (cycles, elements and functions named), or the error. */
export async function duoCopyEval(c: DuoCopy, js: string, ms: number): Promise<string> {
  const code = `(async () => {
  const src = ${JSON.stringify(js)};
  const seen = new WeakSet();
  const safe = (k, v) => {
    if (typeof v === "bigint") return v.toString() + "n";
    if (typeof v === "function") return "[function " + (v.name || "anonymous") + "]";
    if (typeof v === "symbol") return v.toString();
    if (v === undefined) return k === "" ? v : "[undefined]";
    if (typeof v === "number" && !Number.isFinite(v)) return String(v);
    if (v && typeof v === "object") {
      if (typeof Window !== "undefined" && v instanceof Window) return "[window]";
      if (typeof Element !== "undefined" && v instanceof Element) return "<" + v.tagName.toLowerCase() + (v.id ? "#" + v.id : "") + (typeof v.className === "string" && v.className ? "." + v.className.trim().split(/\\s+/).join(".") : "") + ">";
      if (typeof Node !== "undefined" && v instanceof Node) return "[" + v.nodeName + "]";
      if (v instanceof Map) return Object.fromEntries(v);
      if (v instanceof Set) return [...v];
      if (v instanceof Error) return String(v);
      if (seen.has(v)) return "[seen above]";
      seen.add(v);
    }
    return v;
  };
  try {
    let v;
    try { v = (0, eval)(src); }
    catch (e) {
      if (e instanceof SyntaxError && /\\b(await|return)\\b/.test(src)) v = (0, eval)("(async () => {\\n" + src + "\\n})()");
      else throw e;
    }
    v = await v;
    return v === undefined ? "undefined" : JSON.stringify(v, safe);
  } catch (e) {
    return "Error: " + String(e && e.stack || e);
  }
})()`;
  let timer: NodeJS.Timeout | undefined;
  const out = await Promise.race([
    c.win.webContents.executeJavaScript(code, true).then((s) => String(s)),
    new Promise<string>((res) => { timer = setTimeout(() => res(`Timed out after ${ms} ms (the page may hang: result_reload).`), ms); }),
  ]).finally(() => clearTimeout(timer));
  return out.length > 20_000 ? out.slice(0, 20_000) + `… (${out.length} characters in all)` : out;
}

/** A wait_for step: a console line with the text (logged after `since`), or an element matching the selector, visible. */
export async function duoCopyWaitFor(c: DuoCopy, text: string, selector: string, ms: number, since: number): Promise<boolean> {
  const end = Date.now() + ms;
  const probe = selector ? `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; ` +
    `const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== "hidden"; })()` : "";
  for (;;) {
    if (text) {
      const fresh = c.log.slice(Math.max(0, c.log.length - (c.logged - since)));
      if (fresh.some((l) => l.includes(text))) return true;
    }
    if (probe && await c.win.webContents.executeJavaScript(probe).catch(() => false)) return true;
    if (Date.now() >= end) return false;
    await sleep(50);
  }
}
