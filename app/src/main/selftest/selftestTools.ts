// What the self-tests share: a small MCP client, waiting, screenshots.
import * as fs from "fs";
import * as path from "path";
import { win } from "../core/appState";
import { log } from "../core/log";
import { sleep } from "../core/processes";
import { servers } from "../servers/servers";
import { hookToServer } from "../servers/toolAddress";
import { presentIn, type Tab, tabs } from "../tabs/tabs";

/** Minimal MCP client over streamable HTTP (stateless server). */
export async function mcpCall(port: number, tab: string, method: string, params: unknown, id = 1): Promise<any> {
  const r = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "X-Focus-Tab": tab },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await r.text();
  // Response may be SSE ("data: {...}") or plain JSON.
  const line = text.split(/\r?\n/).find((l) => l.startsWith("data:"));
  return JSON.parse(line ? line.slice(5) : text);
}

/** An edit's hook on the tab's own server, as it comes from an AI through the fixed address. */
export async function runHook(tab: Tab, phase: "pre" | "post", payload: object): Promise<void> {
  await hookToServer(tab, phase, payload, JSON.stringify(payload));
}

/** Processes of this run, for the test's caller. */
export const pidLine = () => `pids: electron=${process.pid} servers=${[...servers.values()].map((s) => s.proc.pid).join(",")} ` +
  `claude=${[...tabs.values()].flatMap(presentIn).map((m) => m.pty?.pid).join(",")}`;
/** The first AI of a tab. */
export const firstOf = (t: Tab) => presentIn(t)[0];

export const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").replace(/\x1b\][^\x07]*\x07/g, "");

export async function waitFor(what: string, test: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (test()) return true;
    await sleep(500);
  }
  log(`selftest: timeout waiting for ${what}`);
  return false;
}

export async function snap(wc: Electron.WebContents, file: string) {
  // An occluded or background window may not paint: bring it up and wait for a frame.
  win?.show();
  win?.focus();
  await wc.executeJavaScript("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
  let img = await wc.capturePage();
  if (img.isEmpty()) { await sleep(1500); img = await wc.capturePage(); }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, img.toPNG());
  log(`screenshot saved: ${path.resolve(file)}`);
}
