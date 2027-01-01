// Starting Grok (Grok Build) in an AI's terminal, with Focus's hooks, tools and rules.
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { IPty } from "@lydell/node-pty";
import { saveTabState, tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { lookAtClock } from "../core/asleep";
import { log } from "../core/log";
import { builtinPluginsDir, guideDir } from "../core/paths";
import { tr } from "../core/strings";
import { statusPort } from "../servers/toolAddress";
import { tabTrusted } from "../tabs/tabFolders";
import { homeOf, type Member } from "../tabs/tabs";
import { rulesFor } from "./agentRules";
import { askUsage, findGrok, keepOwnModel } from "./grokProgram";
import { grokState } from "./grokState";
import { conversationOf, quietExit, stopMember, toMember } from "./memberLifecycle";
import { screenMoved, showMember } from "./memberState";
import { noteProgram } from "./programs";
import { cannotStart, cliEnv, frozenOf, GUARDED, startPick, workDirs } from "./startCommon";
import { flush } from "./terminalInput";

/** Its events by Focus's word for each, and so long an answer may take (sec): a command waits while a branch is being switched. */
const EVENTS: Record<string, [string, number]> = {
  SessionStart: ["start", 10], UserPromptSubmit: ["prompt", 10], PreToolUse: ["pre", 60], PostToolUse: ["post", 15], PostToolUseFailure: ["fail", 10], Notification: ["notify", 10],
  Stop: ["stop", 10], StopFailure: ["failed", 10], StopCancelled: ["cut", 10], SubagentStart: ["substart", 10], SubagentStop: ["substop", 10],
};
const write = (file: string, text: string) => {
  try { if (fs.readFileSync(file, "utf8") === text) return; } catch { /* not there yet */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
/** A plugin that holds hooks alone. A conversation keeps the folder of the plugin it was begun with and takes no other when it goes on: so it is one and the same
 *  for all of them, and whose hook it is stands in the environment of each. query: the address after the port. */
export function grokPlugin(name: string, events: Record<string, [string, number]>, query: (e: string) => string, strict = false): string {
  const dir = path.join(app.getPath("userData"), "grok", name);
  write(path.join(dir, "plugin.json"), JSON.stringify({ name: `focus-${name}`, version: "1.0.0", description: "Focus" }, null, 2));
  write(path.join(dir, "hooks", "hooks.json"), JSON.stringify({ hooks: Object.fromEntries(Object.entries(events).map(([event, [e, timeout]]) =>
    [event, [{ hooks: [{ type: "http", url: `http://127.0.0.1:\${FOCUS_PORT}/${query(e)}`, timeout, ...(strict ? { failClosed: true } : {}) }] }]])) }, null, 2));
  return dir;
}

const MINE = ["# Focus: its tools for the AI of this folder", "# Focus: the end"];
/** Focus's tools, in the settings of the folder it starts in: a folder that Focus made itself. url, headers: its variables are filled in by the program at each start. */
export function grokTools(home: string, url: string, headers: Record<string, string> = {}) {
  const file = path.join(home, ".grok", "config.toml"), heads = Object.entries(headers).map(([k, v]) => `"${k}" = "${v}"`).join(", ");
  const mine = [MINE[0], "[mcp_servers.focus]", `url = "${url}"`, ...(heads ? [`headers = { ${heads} }`] : []), MINE[1]].join("\n");
  let all = "";
  try { all = fs.readFileSync(file, "utf8"); } catch { /* none yet */ }
  const a = all.indexOf(MINE[0]), b = all.indexOf(MINE[1]);
  write(file, a >= 0 && b > a ? all.slice(0, a) + mine + all.slice(b + MINE[1].length) : `${all}${all && !all.endsWith("\n") ? "\n" : ""}${mine}\n`);
}

/** A folder as its permission rules name it. */
export const grokDir = (d: string) => `${path.resolve(d).replace(/\\/g, "/")}/**`;
/** What goes without a question besides its own folder: Focus's tools, the folders it works in, and what the person allowed a participant of a workflow
 *  before the run. How it asks beyond that is the person's own mode. */
function allowed(m: Member): string[] {
  return ["MCPTool(focus__*)", ...[guideDir(), builtinPluginsDir()].map((d) => `Read(${grokDir(d)})`), ...workDirs(m).flatMap((d) => [`Read(${grokDir(d)})`, `Edit(${grokDir(d)})`]),
    ...(m.worker?.allow ?? []).flatMap((x) => (x === "web" ? ["WebSearch", "WebFetch"] : [`Bash(${x})`, `Bash(${x} *)`]))].flatMap((r) => ["--allow", r]);
}
/** Its own folder but for agent-host/projects/<folder>/assets: the pictures it draws are saved there, and a ban holds for those too. ("*": within one folder) */
const OWN = ["*", "[!a]*/**", "agents/**", "agent-host/*", "agent-host/[!p]*/**", "agent-host/projects/*/*"].map((x) => `**/.grok/${x}`);
/** What its tools never write, whatever is let: the folders that tell programs what to start (a command in its terminal may, there it asks), and what a run keeps as it was. */
export const barred = (m: Member): string[] => { const frozen = frozenOf(m); return [...GUARDED.flatMap((g) => (g === ".grok" ? OWN : [`**/${g}/**`])), ...(frozen ? [grokDir(frozen)] : [])].flatMap((d) => ["--deny", `Edit(${d})`]); };

/** It has said nothing of a conversation by then: it stands before a question of its own (the sign-in, the first run, the trust in a folder). */
const START_MS = 25_000;

export function startGrok(m: Member, keep: boolean) {
  const tab = m.tab, exe = findGrok(), home = homeOf(m);
  if (!exe) { cannotStart(m, tr("main.noGrok"), true); return; }
  const { resume, goesOn } = conversationOf(m, keep), pick = startPick(m);
  m.switchTo = undefined;
  // the model the person picked for it. A new conversation takes it from the settings of this launch, one that goes on keeps its own: another one it takes by flags
  const st = tabState(tab.id), ran = m.worker ? "" : [pick.model, pick.effort].filter(Boolean).join(" "), other = !!resume && !!ran && st.ranWith?.[m.id] !== ran;
  if (ran && st.ranWith?.[m.id] !== ran) { (st.ranWith ??= {})[m.id] = ran; saveTabState(tab.id); }
  grokTools(home, "http://127.0.0.1:${FOCUS_PORT}/mcp", { "X-Focus-Tab": "${FOCUS_TAB}", "X-Focus-Agent": "${FOCUS_AGENT}" });
  const args = [
    "--plugin-dir", grokPlugin("hooks", EVENTS, (e) => `hook?tab=\${FOCUS_TAB}&m=\${FOCUS_AGENT}&e=${e}`),
    "--rules", rulesFor(m, goesOn), "--no-plan", ...(tabTrusted(tab.home) ? ["--trust"] : []), ...allowed(m), ...barred(m),
    // what a participant learns belongs to its run
    ...(m.worker ? ["--no-memory"] : []),
    ...(other && pick.model ? ["--model", pick.model] : []), ...(other && pick.effort ? ["--effort", pick.effort] : []),
    ...(resume ? ["--resume", resume] : []),
  ];
  const env = Object.assign(cliEnv(m), {
    FOCUS_PORT: String(statusPort), FOCUS_TAB: tab.id, FOCUS_AGENT: m.id,
    // a service of its own: one shared by several windows would know the variables of the first alone
    GROK_SHARED_DAEMON: "0",
    // A message typed in while it works is taken with its next step; what it runs goes on.
    GROK_FOLLOW_UP_BEHAVIOR: "steer",
    // it asks in the chat; its guess at the person's next message is of no use here
    GROK_ASK_USER_QUESTION: "0", GROK_PROMPT_SUGGESTIONS: "0",
    ...(pick.model || pick.effort ? { GROK_CONFIG: JSON.stringify({ models: { ...(pick.model ? { default: pick.model } : {}), ...(pick.effort ? { default_reasoning_effort: pick.effort } : {}) } }) } : {}),
    // the scheme says that it needs none of the person's own tools: those of their other programs stay out
    ...(m.worker?.bare ? { GROK_CLAUDE_MCPS_ENABLED: "0", GROK_CURSOR_MCPS_ENABLED: "0" } : {}),
  });
  const pty = require("@lydell/node-pty") as typeof import("@lydell/node-pty");
  log(`grok [${tab.id}:${m.id}]: ${exe} ${resume ? `resume ${resume}` : "new"}`);
  if (other) keepOwnModel();
  let p: IPty;
  try { p = pty.spawn(exe, args, { name: "xterm-256color", cols: m.cols, rows: m.rows, cwd: home, env }); }
  catch (e) { cannotStart(m, String(e instanceof Error ? e.message : e)); return; }
  Object.assign(m, { pty: p, up: false, busy: false, blocked: false, byHand: undefined, ask: undefined, started: Date.now(), eventAt: 0 });
  noteProgram(m, exe);
  showMember(m);
  askUsage();
  // The sign-in, xAI's terms and the trust in a folder are the person's to answer: Focus never does.
  m.upTimer = setTimeout(() => {
    if (m.pty !== p || m.up || m.eventAt) return;
    Object.assign(m, { blocked: true, byHand: true, ask: tr("main.grokSetup") });
    grokState(m);
  }, START_MS);
  p.onData((d) => { toMember(m, d); if (m.pty === p) screenMoved(m); });
  p.onExit(({ exitCode }) => {
    log(`grok [${tab.id}:${m.id}] exited (${exitCode})`);
    if (quietExit.has(p) || m.pty !== p) return;
    stopMember(m);
    win?.webContents.send("member-exit", tab.id, m.id, exitCode);
  });
  m.poll = setInterval(() => {
    if (m.pty !== p) return;
    lookAtClock();
    // it draws the time of its turn all the while it works: silent for long, it does not (a lost end of a turn)
    if (m.busy && !m.blocked && Date.now() - (m.outAt ?? 0) > 120_000) { m.busy = false; grokState(m); }
    if (m.busy) askUsage(180_000);
    flush(m);
  }, 1000);
}
