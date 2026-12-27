// A tool in a process of its own (plugins/tools/_lib/node.js): one order, one answer.
import { type ChildProcess, fork } from "child_process";
import * as path from "path";
import type { Order } from "./toolHost";

export async function inNode(m: Order, stop: AbortSignal): Promise<unknown> {
  const p: ChildProcess = fork(path.join(m.lib, "node.js"), [], { cwd: m.out, stdio: ["ignore", "pipe", "pipe", "ipc"], execArgv: ["--no-warnings"], ...({ windowsHide: true } as object) });
  let said = "";
  for (const s of [p.stdout, p.stderr]) s?.on("data", (d) => { said = (said + d).slice(-4000); });
  const off = () => p.kill();
  stop.addEventListener("abort", off, { once: true });
  try {
    return await new Promise((ok, no) => {
      p.on("message", (r: { ok?: unknown; error?: string }) => (r.error !== undefined ? no(new Error(r.error)) : ok(r.ok)));
      p.on("error", no);
      p.on("exit", (code) => no(new Error(stop.aborted ? "stopped" : `its process ended by itself (${code}). ${said.trim()}`.trim())));
      p.send(m);
    });
  } finally { stop.removeEventListener("abort", off); if (p.connected) p.disconnect(); }
}
