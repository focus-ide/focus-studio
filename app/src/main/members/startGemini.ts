// Starting Gemini (the Antigravity CLI) in an AI's terminal, with Focus's hooks, tools and rules.
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { IPty } from "@lydell/node-pty";
import { win } from "../core/appState";
import { lookAtClock } from "../core/asleep";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { statusPort } from "../servers/toolAddress";
import { tabTrusted } from "../tabs/tabFolders";
import { homeOf, type Member } from "../tabs/tabs";
import { rulesFor } from "./agentRules";
import { findGemini, GEMINI_SERVER, geminiOwn } from "./geminiProgram";
import { geminiSignals, geminiState } from "./geminiState";
import { conversationOf, quietExit, stopMember, toMember } from "./memberLifecycle";
import { screenMoved, showMember } from "./memberState";
import { noteProgram } from "./programs";
import { cannotStart, cliEnv, startPick, workDirs } from "./startCommon";
import { flush } from "./terminalInput";

/** A rule file longer than this is cut by the CLI. */
const RULE_MAX = 24_000;

const post = (m: Member, at: string, sec: number) => ({ type: "command",
  command: `curl -s -m ${sec} -X POST --data-binary @- "http://127.0.0.1:${statusPort}/${at}${at.includes("?") ? "&" : "?"}tab=${m.tab.id}&m=${m.id}"` });

/** A folder of this launch alone, given to it with --add-dir: a plugin with Focus's tools, hooks and rules. Neither the tab's
 *  folder nor the person's own ~/.gemini is touched. */
function writePlugin(m: Member, rules: string): string {
  m.tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "focus-"));
  const dir = path.join(m.tmpDir, ".agents", "plugins", "focus");
  fs.mkdirSync(path.join(dir, "rules"), { recursive: true });
  const json = (name: string, v: unknown) => fs.writeFileSync(path.join(dir, name), JSON.stringify(v, null, 2));
  const hook = (e: string, sec: number) => ({ ...post(m, `hook?e=${e}`, sec), timeout: sec + 5 });
  json("plugin.json", { name: "focus" });
  json("mcp_config.json", { mcpServers: { focus: { url: `http://127.0.0.1:${statusPort}/mcp`, headers: { "X-Focus-Tab": m.tab.id, "X-Focus-Agent": m.id } } } });
  json("hooks.json", { focus: {
    // Its conversation's id: the tab resumes it at its next opening.
    SessionStart: [hook("start", 5)],
    // Its live line; an edit goes to the change map, an asset of a thin copy is checked out before it is read.
    PreToolUse: [{ matcher: "*", hooks: [hook("pre", 55)] }],
    PostToolUse: [{ matcher: "*", hooks: [hook("post", 10)] }],
  } });
  if (Buffer.byteLength(rules) > RULE_MAX) log(`gemini [${m.tab.id}:${m.id}]: its rules are ${Buffer.byteLength(rules)} bytes long and will be cut`);
  fs.writeFileSync(path.join(dir, "rules", "AGENTS.md"), rules);
  return m.tmpDir;
}

/** Folders of a project that stay the person's to allow, as in the CLI's own rules for a workspace. */
const GUARDED = [".git", ".agents", ".claude", ".codex", ".gemini", ".vscode"];
/** Settings of this launch (never saved): besides the tab's folder it works in those of workDirs, and
 *  Focus's own tools go without a question. How it asks beyond that is the person's own mode; their rules go along. */
function launchSettings(m: Member): object {
  const own = geminiOwn(), dirs = workDirs(m), trusted = tabTrusted(m.tab.home) ? [homeOf(m)] : [];
  return {
    // Context, model and limits come from the status line's JSON; its own line stays empty.
    statusLine: post(m, "line", 5),
    // The conversation goes into the terminal's history (scrollbar, wheel back to the start).
    altScreenMode: "never",
    // A message typed in while it works is taken with its next step; what it runs goes on.
    queuedMessages: "send-immediately",
    showFeedbackSurvey: false,
    ...(trusted.length ? { trustedWorkspaces: [...new Set([...own.trusted, ...trusted])] } : {}),
    permissions: {
      allow: [...new Set([...own.allow, `mcp(${GEMINI_SERVER}/*)`, ...dirs.flatMap((d) => [`read_file(${d})`, `write_file(${d})`]),
        ...(m.worker?.allow ?? []).map((x) => (x === "web" ? "read_url(*)" : `command(${x})`))])],
      ask: [...new Set([...own.ask, ...dirs.flatMap((d) => GUARDED.map((g) => `write_file(${path.join(d, g)})`)), ...(m.worker && !m.worker.home ? [`write_file(${path.join(m.tab.home, ".duo")})`] : [])])],
      deny: own.deny,
    },
  };
}

export function startGemini(m: Member, keep: boolean) {
  const tab = m.tab, exe = findGemini();
  if (!exe) { cannotStart(m, tr("main.noGemini"), true); return; }
  const { resume, goesOn } = conversationOf(m, keep), pick = startPick(m);
  m.switchTo = undefined;
  const args = [
    "--no-server", "--settings", JSON.stringify(launchSettings(m)), "--add-dir", writePlugin(m, rulesFor(m, goesOn)),
    // the model the person picked for it: flags of this launch only
    ...(pick.model ? ["--model", pick.model] : []), ...(pick.effort ? ["--effort", pick.effort] : []),
    ...(resume ? ["--conversation", resume] : []),
  ];
  const env = cliEnv(m);
  env.AGY_CLI_OSC7501 = "on"; // its state in its output (geminiSignals)
  env.AGY_CLI_OSC94 = "off";
  const pty = require("@lydell/node-pty") as typeof import("@lydell/node-pty");
  log(`gemini [${tab.id}:${m.id}]: ${exe} ${resume ? `resume ${resume}` : "new"}`);
  let p: IPty;
  try { p = pty.spawn(exe, args, { name: "xterm-256color", cols: m.cols, rows: m.rows, cwd: homeOf(m), env }); }
  catch (e) { cannotStart(m, String(e instanceof Error ? e.message : e)); return; }
  Object.assign(m, { pty: p, up: false, busy: false, blocked: false, byHand: undefined, ask: undefined, oscRest: undefined, started: Date.now(), eventAt: 0 });
  noteProgram(m, exe);
  showMember(m);
  // The trust in a folder, the sign-in and Google's terms are the person's to answer: Focus never does.
  p.onData((d) => {
    toMember(m, d);
    if (m.pty !== p) return;
    screenMoved(m);
    if (d.includes("\x1b]") || d.endsWith("\x1b") || m.oscRest) geminiSignals(m, d);
  });
  p.onExit(({ exitCode }) => {
    log(`gemini [${tab.id}:${m.id}] exited (${exitCode})`);
    if (quietExit.has(p) || m.pty !== p) return;
    stopMember(m);
    win?.webContents.send("member-exit", tab.id, m.id, exitCode);
  });
  m.poll = setInterval(() => {
    if (m.pty !== p) return;
    lookAtClock();
    // its spinner moves all the time it works: silent for long, it does not (a lost end of a turn)
    if (m.busy && !m.blocked && Date.now() - (m.outAt ?? 0) > 120_000) { m.busy = false; geminiState(m); }
    flush(m);
  }, 1000);
}
