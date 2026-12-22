// The result_* tools of the AIs.
import { ipcMain } from "electron";
import * as fs from "fs";
import type { DuoAgent } from "../chat/chatState";
import { sleep } from "../core/processes";
import { duoRel } from "../tabs/tabFolders";
import { memberOf, TAB_GONE } from "../tabs/tabs";
import { duoCopyFrame, duoCopyLoad, duoCopyReady } from "./resultCopies";
import {
  duoCopyEval, duoCopyKey, duoCopyPinch, duoCopyPointer, duoCopyTouch, duoCopyWheel, duoKeyOf, duoTouchOf,
} from "./resultInput";
import { duoDevice, duoFileList, duoResultOpen, duoResults, duoSizeName } from "./resultPage";
import { duoScript } from "./resultScript";
import { duoPointsCheck, duoSaveShot, duoSheet, duoShotId, duoShotName, duoWithImages } from "./resultShots";

/** The result_* tools of an agent: all but result_open act on its own copy only. */
async function duoResultTool(id: string, agent: DuoAgent, op: string, a: Record<string, unknown>): Promise<string> {
  if (!memberOf(id, agent)) return TAB_GONE;
  const num = (v: unknown, lo: number, hi: number, def: number) => {
    const n = v == null || v === "" ? NaN : Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
  };
  const yes = (v: unknown) => v === true || v === "true";
  try {
    const shared = op === "device" && /^(shared|auto|default|none)$/i.test(String(a.device ?? "").trim());
    const device = shared ? undefined : duoDevice(a.device);
    if (a.device != null && String(a.device) !== "" && !device && !shared) {
      return `Unknown device '${a.device}': phone, phone-landscape or desktop${op === "device" ? " (or shared)" : ""}.`;
    }
    if (op === "open") return await duoResultOpen(id, String(a.path ?? ""), device, agent, yes(a.clean));
    const r0 = duoResults.get(id);
    if (op === "device") {
      if (!device && !shared) return "Give the size: phone, phone-landscape, desktop, or shared.";
      if (!r0?.url) return "No page is open in the result yet: open it with result_open(path) first.";
      if (device) r0.own.set(agent, device); else r0.own.delete(agent);
    }
    // a shot of another size only for that shot; the rest at the copy's own size
    const once = op === "shot" || op === "frames" ? device : undefined;
    if (once && r0?.copies.get(agent)?.touches.size) {
      return "Fingers are held: a shot at another size would move them. Shoot without device, or lift them first.";
    }
    const c = await duoCopyReady(id, agent, once, op === "reload" && yes(a.clean));
    if (typeof c === "string") return c;
    const r = duoResults.get(id)!, size = duoSizeName(c.device);
    const pin = () => {
      const p = r.pins.get(agent);
      return p?.size ? `\n(Pinned: a new version exists - changed ${duoFileList([...p])}. result_reload loads it.)` : "";
    };
    switch (op) {
      case "device":
        return `Your copy is ${size} now${shared ? " (the shared size, the user's pane's)" : ""}; shots and taps use it. ` +
          "The user's frame and the other AIs' copies keep theirs.";
      case "pin": {
        if (a.on !== false && a.on !== "false") {
          if (!r.pins.has(agent)) r.pins.set(agent, new Set());
          return "Your copy is pinned: edits of the page's files no longer reload it; the answers say when a new version " +
            "exists. result_reload loads it; result_pin(false) follows the edits again.";
        }
        const stale = r.pins.get(agent);
        r.pins.delete(agent);
        if (stale?.size) {
          duoCopyLoad(c, r.url!, `--- reloaded (unpinned; changed meanwhile: ${duoFileList([...stale])}) ---`);
          await c.loaded;
          return `Unpinned; your copy loaded the new version (changed: ${duoFileList([...stale])}).`;
        }
        return "Unpinned: edits of the page's files reload your copy again.";
      }
      case "shot": {
        const file = duoShotName(id, agent, "", yes(a.png) ? "png" : "jpg");
        duoSaveShot(await duoCopyFrame(c), file);
        const sid = duoShotId(r, agent, c.device);
        const other = once && once !== (r.own.get(agent) ?? r.device) ? " - a one-off size: taps use your copy's own size, result_device changes it" : "";
        return duoWithImages(`Shot ${sid}, ${size}: ${duoRel(id, file)} (its pixels are the points for result_tap/swipe/touch at this size${other}).${pin()}`, [file]);
      }
      case "frames": {
        const count = Math.round(num(a.count, 2, 40, 8)), every = Math.round(num(a.interval_ms, 30, 5000, 100));
        const sid = duoShotId(r, agent, c.device), ext = yes(a.png) ? "png" : "jpg";
        const base = duoShotName(id, agent, `-${sid}`, "x").replace(/\.x$/, ""), pics: { img: Electron.NativeImage; at: number }[] = [];
        const t0 = Date.now();
        for (let i = 0; i < count; i++) {
          const due = t0 + i * every;
          if (Date.now() < due) await sleep(due - Date.now());
          const at = Date.now() - t0;
          pics.push({ img: await duoCopyFrame(c), at });
        }
        pics.forEach((p, i) => duoSaveShot(p.img, `${base}-${String(i + 1).padStart(2, "0")}.${ext}`));
        const sheet = `${base}-sheet.jpg`;
        fs.writeFileSync(sheet, duoSheet(pics.map((p, i) => ({ img: p.img, label: `${i + 1} +${p.at}ms` }))).toJPEG(85));
        return duoWithImages(`${count} frames ${sid}, every ${every} ms (${size}); times: ${pics.map((p) => `+${p.at}`).join(" ")} ms. ` +
          `Sheet ${duoRel(id, sheet)}; each frame: ${duoRel(id, base)}-NN.${ext}.${pin()}`, [sheet]);
      }
      case "tap": case "swipe": {
        const x = Math.round(num(a.x, -1e6, 1e6, -1)), y = Math.round(num(a.y, -1e6, 1e6, -1));
        const pts = [{ x, y }];
        if (op === "swipe") pts.push({ x: Math.round(num(a.x2, -1e6, 1e6, -1)), y: Math.round(num(a.y2, -1e6, 1e6, -1)) });
        const bad = duoPointsCheck(r, agent, c, a.shot, pts);
        if (bad) return bad;
        if (c.touches.size) return "Fingers are held (result_touch): lift them with result_touch(up) or cancel first.";
        const ms = Math.round(num(a.hold_ms ?? a.duration_ms, 0, 10_000, op === "swipe" ? 300 : 60));
        await duoCopyPointer(c, pts, ms);
        await sleep(50);
        return (op === "tap" ? `Tapped (${x}, ${y}) in your copy (${size}).`
          : `Swiped (${x}, ${y}) -> (${pts[1].x}, ${pts[1].y}) in ${ms} ms in your copy (${size}).`) + pin();
      }
      case "touch": {
        const phase = String(a.phase ?? "").toLowerCase();
        if (!["down", "move", "up", "cancel"].includes(phase)) return "phase: down, move, up or cancel.";
        const fid = Math.round(num(a.finger, 0, 9, 0)); // "finger", not "id": the request envelope owns "id"
        const p = a.x == null || a.y == null ? undefined : { x: Math.round(num(a.x, -1e6, 1e6, -1)), y: Math.round(num(a.y, -1e6, 1e6, -1)) };
        if ((phase === "down" || phase === "move") && !p) return `Give x and y for ${phase}.`;
        if (p) { const bad = duoPointsCheck(r, agent, c, a.shot, [p]); if (bad) return bad; }
        const ms = Math.round(num(a.duration_ms, 0, 10_000, 0));
        await duoCopyTouch(c, phase, fid, p, ms);
        const held = [...c.touches].map(([f, q]) => `${f} at (${q.x}, ${q.y})`);
        const who = duoTouchOf(c) ? `finger ${fid}` : "mouse button";
        return `${phase === "cancel" ? "Cancelled every touch" : `${phase[0].toUpperCase()}${phase.slice(1)}: ${who}${p ? ` (${p.x}, ${p.y})` : ""}`} ` +
          `in your copy (${size}). Held now: ${held.length ? held.join(", ") : "none"}.${pin()}`;
      }
      case "pinch": {
        const x = Math.round(num(a.x, -1e6, 1e6, -1)), y = Math.round(num(a.y, -1e6, 1e6, -1));
        const bad = duoPointsCheck(r, agent, c, a.shot, [{ x, y }]);
        if (bad) return bad;
        const from = num(a.from, 2, 4000, 200), to = num(a.to, 2, 4000, 100), ms = Math.round(num(a.duration_ms, 50, 10_000, 400));
        await duoCopyPinch(c, x, y, from, to, ms);
        return `Pinched at (${x}, ${y}) from ${from} to ${to} px apart in ${ms} ms in your copy (${size}${duoTouchOf(c) ? "" : ", as Ctrl + wheel"}).${pin()}`;
      }
      case "wheel": {
        const x = Math.round(num(a.x, -1e6, 1e6, -1)), y = Math.round(num(a.y, -1e6, 1e6, -1));
        const bad = duoPointsCheck(r, agent, c, a.shot, [{ x, y }]);
        if (bad) return bad;
        const dy = num(a.dy, -1e5, 1e5, 100), dx = num(a.dx, -1e5, 1e5, 0), ctrl = yes(a.ctrl);
        await duoCopyWheel(c, x, y, dx, dy, ctrl);
        await sleep(50);
        return `Wheel at (${x}, ${y}): dy ${dy}${dx ? `, dx ${dx}` : ""}${ctrl ? ", Ctrl held" : ""} in your copy (${size}).${pin()}`;
      }
      case "key": {
        const key = String(a.key ?? "");
        if (!key) return "Give the key: ArrowLeft, Space, Enter, Escape, a letter...";
        const ms = Math.round(num(a.hold_ms, 0, 10_000, 50));
        await duoCopyKey(c, key, ms);
        return `Pressed ${duoKeyOf(key).key === " " ? "Space" : duoKeyOf(key).key}${ms > 50 ? ` for ${ms} ms` : ""} in your copy.${pin()}`;
      }
      case "script": return await duoScript(id, r, agent, c, a);
      case "eval": {
        const js = String(a.js ?? "");
        if (!js.trim()) return "Give the JavaScript to run in your copy.";
        return (await duoCopyEval(c, js, Math.round(num(a.timeout_ms, 500, 60_000, 10_000)))) + pin();
      }
      case "console": {
        const lines = c.log.splice(0);
        return (lines.length ? lines.join("\n") : "Nothing in the console since the last look.") + pin();
      }
      case "reload": {
        if (!yes(a.clean)) duoCopyLoad(c, r.url!, "--- reloaded (result_reload) ---");
        r.pins.get(agent)?.clear();
        await c.loaded;
        return `Reloaded your copy of ${r.file ? duoRel(id, r.file) : r.url} (${size}${yes(a.clean) ? ", with empty storage of its own" : ""}).`;
      }
    }
    return `Unknown result action: ${op}`;
  } catch (e) {
    return `result_${op} failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export function registerResultToolsIpc() {
  // the result: the AIs' result_* tools; the user's frame (its page, device, restart, the frame to mark)
  ipcMain.handle("duo-result-tool", (_e, id: string, agent: string, op: string, args: Record<string, unknown>) =>
    duoResultTool(String(id), String(agent), String(op), args && typeof args === "object" ? args : {}));
}
