// A model that only Blender reads, .blend or .fbx, as .glb: for the tools that work in a window or in a process of their own (job.io.toGlb). The Blender is the one
// that Focus keeps running (envBlender.ts).
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { findBlender, inBlender } from "./envBlender";
import type { Clock, Order } from "./toolHost";

/** missing: there is no Blender on this computer, the file itself may be good. error: in the user's language. */
export type Glb = { path: string } | { error: string; missing?: true };

/** For one order: each model is made once, all of them go with it. clock: the time of the tool stands still while Blender is at work for others. */
export function glbMaker(m: Order, stop: AbortSignal, clock: Clock): { of(p: string): Promise<Glb>; end(): void } {
  const made = new Map<string, Promise<Glb>>();
  let dir = "";
  const say = (key: string, vars: Record<string, string>) => {
    const all = JSON.parse(fs.readFileSync(path.join(m.lib, "texts.json"), "utf8")) as Record<string, Record<string, string>>;
    return (all[m.lang]?.[key] ?? all.en[key]).replace(/\{(\w+)\}/g, (_x, k: string) => vars[k]);
  };
  const make = async (p: string): Promise<Glb> => {
    if (!/\.(blend|fbx)$/i.test(p)) return { path: p };
    const file = path.basename(p);
    if (!findBlender()) return { error: say("glb.none", { file }), missing: true };
    dir ||= fs.mkdtempSync(path.join(os.tmpdir(), "focus-glb-"));
    const out = path.join(dir, String(made.size));
    fs.mkdirSync(out);
    clock(false);
    try {
      await inBlender({ ...m, op: "run", dir: `${m.lib}/glb`, code: "main.py", out: out.replace(/\\/g, "/"), files: { model: [p] }, settings: { checks: {}, set: {}, said: [] } }, stop, (goes, why) => clock(goes, why));
      const glb = path.join(out, "model.glb");
      if (fs.existsSync(glb)) return { path: glb.replace(/\\/g, "/") };
      return { error: say("glb.bad", { file, why: "-" }) };
    } catch (e) {
      if (stop.aborted) throw e;
      const all = (e instanceof Error ? e.message : String(e)).split(/\r?\n/).map((l) => l.trim());
      return { error: say("glb.bad", { file, why: (all.find((l) => /^(\w+\.)*\w*(Error|Exception)\b/.test(l)) ?? all[0]).slice(0, 300) }) };
    } finally { clock(true); }
  };
  return {
    of(p) { const key = path.resolve(p), was = made.get(key); if (was) return was; const now = make(p); made.set(key, now); return now; },
    end() { if (dir) try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the system's folder for such things */ } },
  };
}
