// The models Claude Code offers. Its own program says them, for the login and the settings it works with: the answer to the
// "initialize" request of its stream-json mode, what supportedModels() of Anthropic's Agent SDK returns. No message goes to a model.
import { ipcMain } from "electron";
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import { commonBinDirs, findExecutable, launched } from "../core/processes";
import { log } from "../core/log";
import type { CodexModel } from "./codexProgram";
import { cliEnv } from "./startCommon";
import { subOf } from "./subscriptions";

const FRESH = 10 * 60_000; // an update of the program or a new model shows within this time, without a restart of Focus
const WAIT = 30_000;

/** Its list as the model menu takes it. "default" is not a model of its own: it is one of the others. An alias ("opus") stays
 *  an alias: an AI given it moves to the next Opus by itself, as in Claude's own menu. */
export function readClaudeModels(list: unknown): CodexModel[] {
  return (Array.isArray(list) ? list : []).filter((m) => typeof m?.value === "string" && /^[\w.\-[\]]+$/.test(m.value) && m.value !== "default").map((m): CodexModel => {
    const efforts = Array.isArray(m.supportedEffortLevels) ? m.supportedEffortLevels.map(String).filter((e: string) => /^\w+$/.test(e)) : [];
    return {
      slug: m.value, name: String(m.displayName || m.value), input: [],
      runs: String(m.resolvedModel || m.value).toLowerCase().replace(/\[.*$/, ""),
      efforts: efforts.length ? [...efforts, "auto"] : [], // "auto": the model's own default
    };
  });
}

function ask(exe: string, sub?: string): Promise<CodexModel[]> {
  return new Promise((resolve) => {
    let out = "", err = "", done = false;
    // none of the person's hooks and tools is needed for the question; nothing of it is kept
    const how = launched(exe, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence",
      "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--settings", '{"disableAllHooks":true,"remoteControlAtStartup":false}']);
    const p = spawn(how.file, how.args, { windowsVerbatimArguments: how.windowsVerbatimArguments, cwd: os.tmpdir(), env: cliEnv({ kind: "claude", sub }), windowsHide: true, stdio: "pipe" });
    const end = (list: CodexModel[], why = "") => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!list.length) log(`claude models: ${why || "none in its answer"}${err ? `: ${err.trim().split("\n")[0].slice(0, 200)}` : ""}`);
      p.stdin.end(); // it leaves by itself then
      setTimeout(() => { if (p.exitCode === null) p.kill(); }, 5000);
      resolve(list);
    };
    const timer = setTimeout(() => end([], "no answer"), WAIT);
    p.stdin.on("error", () => { /* it has left: said by "close" */ });
    p.on("error", (e) => end([], e.message));
    p.on("close", (c) => end([], `left with code ${c}`)); // after the last of its output
    p.stderr.on("data", (d) => { err = (err + d).slice(0, 2000); });
    p.stdout.setEncoding("utf8").on("data", (d: string) => {
      const lines = (out += d).split("\n");
      out = lines.pop() ?? "";
      for (const l of lines) {
        let j: any;
        try { j = JSON.parse(l); } catch { continue; }
        if (j?.type === "control_response") end(readClaudeModels(j.response?.response?.models), String(j.response?.error ?? ""));
      }
    });
    p.stdin.write(`${JSON.stringify({ type: "control_request", request_id: "models", request: { subtype: "initialize" } })}\n`);
  });
}

const asked = new Map<string, { exe: string; at: number; list: Promise<CodexModel[]> }>(); // by the subscription
/** The models Claude offers under a subscription; asked again after a while and when the program was updated. */
export function claudeModels(sub?: string): Promise<CodexModel[]> {
  const exe = findExecutable("claude", commonBinDirs);
  if (!exe) return Promise.resolve([]);
  let stamp = exe;
  try { stamp += fs.statSync(exe).mtimeMs; } catch { /* asked by its name */ }
  const key = sub ?? "", was = asked.get(key);
  if (was?.exe === stamp && Date.now() - was.at < FRESH) return was.list;
  const list = ask(exe, sub).catch((e): CodexModel[] => { log(`claude models: ${e}`); return []; }).then(async (l) => {
    if (l.length) return l;
    // no answer now: what it said before; asked again next time
    if (asked.get(key)?.list === list) { if (was) asked.set(key, was); else asked.delete(key); }
    return was ? was.list : l;
  });
  asked.set(key, { exe: stamp, at: Date.now(), list });
  return list;
}

export function registerClaudeModelsIpc() {
  ipcMain.handle("claude-models", (_e, sub?: string) => claudeModels(sub && subOf("claude", String(sub)) ? String(sub) : undefined));
}
