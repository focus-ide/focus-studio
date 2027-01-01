// A tool in a process of its own (plugins/tools/_lib/node.js): one order, one answer.
import { type ChildProcess, fork } from "child_process";
import * as path from "path";
import { glbMaker } from "./toGlb";
import type { Clock, Order } from "./toolHost";

export async function inNode(m: Order, stop: AbortSignal, clock: Clock): Promise<unknown> {
  const glb = glbMaker(m, stop, clock);
  const p: ChildProcess = fork(path.join(m.lib, "node.js"), [], { cwd: m.out, stdio: ["ignore", "pipe", "pipe", "ipc"], execArgv: ["--no-warnings"], ...({ windowsHide: true } as object) });
  let said = "";
  for (const s of [p.stdout, p.stderr]) s?.on("data", (d) => { said = (said + d).slice(-4000); });
  const off = () => p.kill();
  stop.addEventListener("abort", off, { once: true });
  try {
    return await new Promise((ok, no) => {
      p.on("message", (r: { ok?: unknown; error?: string; glb?: string }) => {
        if (r.glb !== undefined) glb.of(r.glb).then((made) => { if (p.connected) p.send({ glb: r.glb, made }); }, no);
        else if (r.error !== undefined) no(new Error(r.error)); else ok(r.ok);
      });
      p.on("error", no);
      p.on("exit", (code) => no(new Error(stop.aborted ? "stopped" : `its process ended by itself (${code}). ${said.trim()}`.trim())));
      p.send(m);
    });
  } finally { stop.removeEventListener("abort", off); if (p.connected) p.disconnect(); glb.end(); }
}
