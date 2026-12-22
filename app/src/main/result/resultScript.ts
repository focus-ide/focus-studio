// result_script: a whole check of the page in one call.
import * as fs from "fs";
import type { DuoAgent } from "../chat/chatState";
import { sleep } from "../core/processes";
import { duoRel } from "../tabs/tabFolders";
import { duoCopyFrame } from "./resultCopies";
import {
  duoCopyKey, duoCopyPinch, duoCopyPointer, duoCopyRelease, duoCopyTouch, duoCopyWaitFor, duoCopyWheel,
} from "./resultInput";
import { type DuoCopy, type DuoResult, duoSizeName } from "./resultPage";
import { duoPointsCheck, duoSaveShot, duoSheet, duoShotId, duoShotName, duoWithImages } from "./resultShots";

/** result_script: the steps in order on the agent's copy; one contact sheet of its shots and frames (times from its
 *  start), the steps' times and the console. A failed step stops it and lifts the fingers still held. */
export async function duoScript(id: string, r: DuoResult, agent: DuoAgent, c: DuoCopy, a: Record<string, unknown>): Promise<string> {
  const steps = (Array.isArray(a.steps) ? a.steps : []).filter((s) => s && typeof s === "object") as Record<string, unknown>[];
  if (!steps.length) return "Give the steps: [{do: 'down', x, y}, {do: 'move', x, y, ms}, {do: 'shot'}, {do: 'up'}, {do: 'frames', count, interval_ms}...].";
  if (steps.length > 80) return "Up to 80 steps in one script.";
  const N = (v: unknown, lo: number, hi: number, def: number) => {
    const n = v == null || v === "" ? NaN : Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
  };
  const P = (s: Record<string, unknown>, kx = "x", ky = "y") =>
    s[kx] == null || s[ky] == null ? undefined : { x: Math.round(N(s[kx], -1e6, 1e6, -1)), y: Math.round(N(s[ky], -1e6, 1e6, -1)) };
  // every point is checked before the first step: nothing half done because of a wrong size
  const pts: { x: number; y: number }[] = [];
  for (const [i, s] of steps.entries()) {
    const op = String(s.do ?? "").toLowerCase();
    const p = P(s), p2 = P(s, "x2", "y2");
    if (["tap", "swipe", "down", "pinch", "wheel"].includes(op) && !p) return `Step ${i + 1} (${op}): give x and y.`;
    if (op === "move" && !p) return `Step ${i + 1} (move): give x and y.`;
    if (op === "swipe" && !p2) return `Step ${i + 1} (swipe): give x2 and y2.`;
    if (p) pts.push(p);
    if (p2) pts.push(p2);
  }
  const bad = duoPointsCheck(r, agent, c, a.shot, pts);
  if (bad) return bad;
  const png = a.png === true || a.png === "true", size = duoSizeName(c.device), sid = duoShotId(r, agent, c.device);
  const t0 = Date.now(), since = c.logged, lines: string[] = [], pics: { img: Electron.NativeImage; at: number; step: number }[] = [];
  let failed = "", lastInput: { n: number; at: number } | undefined;
  const at = () => Date.now() - t0;
  const grab = async (step: number) => { pics.push({ img: await duoCopyFrame(c), at: at(), step }); };
  try {
    for (const [i, s] of steps.entries()) {
      const n = i + 1, op = String(s.do ?? "").toLowerCase(), p = P(s), start = at();
      if (start > 120_000) throw new Error("the script ran over 2 minutes");
      let what = op;
      switch (op) {
        case "tap": await duoCopyPointer(c, [p!], N(s.ms, 0, 10_000, 60)); what = `tap (${p!.x}, ${p!.y})`; break;
        case "swipe": {
          const p2 = P(s, "x2", "y2")!, ms = N(s.ms, 0, 10_000, 300);
          await duoCopyPointer(c, [p!, p2], ms);
          what = `swipe (${p!.x}, ${p!.y}) -> (${p2.x}, ${p2.y}) ${ms}ms`;
          break;
        }
        case "down": case "move": case "up": case "cancel": {
          const fid = Math.round(N(s.id, 0, 9, 0)), ms = N(s.ms, 0, 10_000, 0);
          await duoCopyTouch(c, op, fid, p, ms);
          what = `${op}${op === "cancel" ? "" : ` finger ${fid}`}${p ? ` (${p.x}, ${p.y})` : ""}${ms ? ` ${ms}ms` : ""}`;
          break;
        }
        case "pinch": {
          const from = N(s.from, 2, 4000, 200), to = N(s.to, 2, 4000, 100), ms = N(s.ms, 50, 10_000, 400);
          await duoCopyPinch(c, p!.x, p!.y, from, to, ms);
          what = `pinch at (${p!.x}, ${p!.y}) ${from} -> ${to}px`;
          break;
        }
        case "wheel": {
          const dy = N(s.dy, -1e5, 1e5, 100), dx = N(s.dx, -1e5, 1e5, 0), ctrl = s.ctrl === true;
          await duoCopyWheel(c, p!.x, p!.y, dx, dy, ctrl);
          what = `wheel (${p!.x}, ${p!.y}) dy ${dy}${dx ? ` dx ${dx}` : ""}${ctrl ? " +Ctrl" : ""}`;
          break;
        }
        case "key": {
          const key = String(s.key ?? "");
          if (!key) throw new Error("give the key");
          await duoCopyKey(c, key, N(s.ms, 0, 10_000, 50));
          what = `key ${key}`;
          break;
        }
        case "wait": { const ms = N(s.ms, 0, 30_000, 500); await sleep(ms); what = `wait ${ms}ms`; break; }
        case "wait_for": case "waitfor": {
          const text = String(s.text ?? ""), sel = String(s.selector ?? ""), ms = N(s.timeout_ms, 50, 30_000, 5000);
          if (!text && !sel) throw new Error("wait_for needs text (a console line) or selector");
          if (!await duoCopyWaitFor(c, text, sel, ms, since)) throw new Error(`wait_for ${text ? `'${text}'` : sel}: not there after ${ms} ms`);
          what = `wait_for ${text ? `'${text}'` : sel}`;
          break;
        }
        case "shot": await grab(n); what = `shot #${pics.length}`; break;
        case "frames": {
          const count = Math.round(N(s.count, 1, 40, 8)), every = Math.round(N(s.interval_ms, 30, 5000, 100)), f0 = Date.now();
          if (pics.length + count > 80) throw new Error("more than 80 pictures in one script");
          const first = pics.length + 1;
          for (let k = 0; k < count; k++) {
            const due = f0 + k * every;
            if (Date.now() < due) await sleep(due - Date.now());
            await grab(n);
          }
          what = `frames #${first}..#${pics.length} every ${every}ms`;
          break;
        }
        default: throw new Error(`unknown step '${op}': tap, swipe, down, move, up, cancel, pinch, wheel, key, wait, wait_for, shot, frames`);
      }
      if (!["shot", "frames", "wait", "wait_for", "waitfor"].includes(op)) lastInput = { n, at: start };
      lines.push(`${n}. +${start}ms ${what}`);
    }
  } catch (e) {
    failed = `Step ${lines.length + 1} failed: ${e instanceof Error ? e.message : String(e)}`;
    const lifted = await duoCopyRelease(c);
    if (lifted) failed += ` (lifted ${lifted} finger${lifted > 1 ? "s" : ""} still held)`;
  }
  const held = c.touches.size ? `\nStill held: finger ${[...c.touches.keys()].join(", ")} - lift with result_touch(up) or cancel.` : "";
  let images: string[] = [], files = "";
  if (pics.length) {
    const base = duoShotName(id, agent, `-${sid}`, "x").replace(/\.x$/, ""), ext = png ? "png" : "jpg";
    pics.forEach((p, k) => duoSaveShot(p.img, `${base}-${String(k + 1).padStart(2, "0")}.${ext}`));
    const sheet = `${base}-sheet.jpg`;
    fs.writeFileSync(sheet, duoSheet(pics.map((p, k) => ({ img: p.img, label: `${k + 1} +${p.at}ms` }))).toJPEG(85));
    images = [sheet];
    const after = lastInput ? `; the last input was step ${lastInput.n} at +${lastInput.at}ms` : "";
    files = `\n${pics.length} picture${pics.length > 1 ? "s" : ""} (${size}, ${sid}${after}): sheet ${duoRel(id, sheet)}; ` +
      `each: ${duoRel(id, base)}-NN.${ext}`;
  }
  const con = c.log.splice(0);
  const text = `${failed ? failed + "\n" : ""}Script on your copy (${size}), ${at()} ms:\n${lines.join("\n")}${held}${files}\n` +
    (con.length ? `Console since your last look:\n${con.join("\n")}` : "Console: nothing new.");
  return images.length ? duoWithImages(text, images) : text;
}
