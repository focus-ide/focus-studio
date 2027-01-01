// Starting Claude Code in an AI's terminal, with Focus's hooks, tools and rules.
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { IPty } from "@lydell/node-pty";
import { win } from "../core/appState";
import { isWin, liveSelftest } from "../core/env";
import { log, mark } from "../core/log";
import { builtinPluginsDir, guideDir } from "../core/paths";
import { commonBinDirs, findExecutable } from "../core/processes";
import { tr } from "../core/strings";
import { ownRoot } from "../flow/places";
import { plain } from "../selftest/selftestTools";
import { statusPort } from "../servers/toolAddress";
import { tabTrusted } from "../tabs/tabFolders";
import { homeOf, type Member } from "../tabs/tabs";
import { rulesFor } from "./agentRules";
import { hookOf } from "./claudeHooks";
import { ensureSessionIn } from "./claudeSessions";
import { conversationOf, quietExit, stopMember, toMember } from "./memberLifecycle";
import { isBusy, screenMoved, setMemberState, showMember, since } from "./memberState";
import { claudeVersionNow, noteProgram } from "./programs";
import { cannotStart, cliEnv, startPick } from "./startCommon";
import { flushLater } from "./terminalInput";
import { trustForClaude } from "./trust";

// Claude

/** A folder as Claude's permission rules name it: D:\\a\\b -> //d/a/b. */
export const ruleDir = (d: string) => `/${path.resolve(d).replace(/^([A-Za-z]):/, (_m, x: string) => `/${x.toLowerCase()}`).replace(/\\/g, "/")}`;

/** Temp files of a Claude: the MCP config and its settings with hooks. They name Focus's fixed address, so they hold
 *  wherever the tab's tools look. */
function writeClaudeConfig(m: Member): { mcp: string; settings: string } {
  m.tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "focus-"));
  const mcp = path.join(m.tmpDir, "mcp.json");
  fs.writeFileSync(mcp, JSON.stringify({
    mcpServers: { focus: { type: "http", url: `http://127.0.0.1:${statusPort}/mcp`, headers: { "X-Focus-Tab": m.tab.id, "X-Focus-Agent": m.id } } },
  }, null, 2));
  const settings = path.join(m.tmpDir, "settings.json");
  const hook = (e: string, sec = 5) => [hookOf(m, e, sec)];
  fs.writeFileSync(settings, JSON.stringify({
    hooks: {
      // Its state and live line; an edit goes to the change map, an asset of a thin copy is checked out before it is read.
      PreToolUse: [{ matcher: "*", hooks: hook("pre", 55) }],
      PostToolUse: [{ matcher: "*", hooks: hook("post", 10) }],
      PostToolUseFailure: [{ matcher: "*", hooks: hook("fail") }],
      // Its conversation's id: the tab resumes it at its next opening.
      SessionStart: [{ hooks: hook("start", 20) }],
      UserPromptSubmit: [{ hooks: hook("prompt") }],
      Stop: [{ hooks: hook("stop") }],
      // the other ways a turn ends (an older Claude does not know these events)
      ...(since(claudeVersionNow(), 335) ? { StopFailure: [{ hooks: hook("failed") }], Interrupt: [{ hooks: hook("cut") }] } : {}),
      Notification: [{ hooks: hook("notify") }],
      SubagentStart: [{ hooks: hook("substart") }],
      SubagentStop: [{ hooks: hook("substop") }],
    },
    // Focus's own help and samples are read without a question, the person's workflows written so too; a participant of a workflow
    // puts its files into the run's folder and does without a question what the person allowed it before the run.
    permissions: { allow: [...(m.worker?.allow ?? []).flatMap((x) => (x === "web" ? ["WebSearch", "WebFetch"] : [`Bash(${x})`, `Bash(${x}:*)`, `PowerShell(${x})`, `PowerShell(${x}:*)`])),
      ...[guideDir(), builtinPluginsDir()].map((d) => `Read(${ruleDir(d)}/**)`), ...["Read", "Edit"].map((x) => `${x}(${ruleDir(m.worker?.home ?? m.worker?.dir ?? ownRoot())}/**)`)],
      // the run's copy of what the scheme brings along stays as the person agreed to it
      ...(m.worker && !m.worker.home ? { deny: [`Edit(${ruleDir(path.join(m.worker.dir, "folder"))}/**)`] } : {}) },
    // Context and limits come from the status line JSON; Claude's own line stays empty.
    statusLine: { type: "command", command: `curl -s -m 5 -X POST --data-binary @- "http://127.0.0.1:${statusPort}/line?tab=${m.tab.id}&m=${m.id}"`, refreshInterval: 30 },
    // The voice buttons hold Claude's push-to-talk key (space) for the person.
    voiceEnabled: true,
    voice: { enabled: true, mode: "hold", autoSubmit: false },
    // A person who has Remote Control on for every session would find every tab's Claude in the list of their Claude app;
    // /remote-control in its console still connects the one they want there.
    remoteControlAtStartup: false,
  }, null, 2));
  return { mcp, settings };
}

export function startClaude(m: Member, keep: boolean) {
  // Lazy require: native module, loaded only in main process.
  const pty = require("@lydell/node-pty") as typeof import("@lydell/node-pty");
  const tab = m.tab, home = homeOf(m), cfg = writeClaudeConfig(m), { resume, goesOn } = conversationOf(m, keep);
  if (tabTrusted(tab.home)) { const why = trustForClaude(home, m.sub); if (why) log(`claude [${tab.id}:${m.id}]: the folder's trust is not written: ${why}`); }
  if (resume) ensureSessionIn(home, resume, m.sub); // claude looks for a conversation by the folder it starts in
  const pick = startPick(m);
  const claudeArgs = [
    ...(resume ? ["--resume", resume] : []),
    "--settings", cfg.settings, "--append-system-prompt", rulesFor(m, goesOn), "--allowedTools", "mcp__focus", "--mcp-config", cfg.mcp,
    ...(m.worker?.bare ? ["--strict-mcp-config"] : []), // the scheme says that it needs none of the person's own tools
    // the model and effort the person picked for it ("auto" effort is Claude's default)
    ...(pick.model ? ["--model", pick.model] : []), ...(pick.effort ? ["--effort", pick.effort] : []),
    // Live self-test runs unattended on a temp copy: accept file edits without prompts.
    ...(liveSelftest ? ["--permission-mode", "acceptEdits"] : []),
  ];
  const env = cliEnv(m);
  // Claude's classic renderer: the conversation goes into the terminal's history (scrollbar, wheel back to the start).
  // The full-screen one draws on the alternate screen, which has no history; the wheel goes to claude.
  env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = "1";
  // Its guess at the person's next message, a request with the whole conversation after every turn: here one writes in the chat.
  env.CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION = "false";

  const claude = findExecutable("claude", commonBinDirs);
  let file: string;
  let args: string[];
  if (claude || isWin) {
    file = claude ?? "claude.exe";
    args = claudeArgs;
  } else {
    // Last resort on macOS/Linux: let the login shell resolve claude.
    const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
    file = process.env.SHELL || "/bin/zsh";
    args = ["-l", "-c", `exec claude ${claudeArgs.map(q).join(" ")}`];
  }

  log(`claude [${tab.id}:${m.id}]: ${file} ${resume ? `resume ${resume}` : "new"}`);
  let p: IPty;
  try { p = pty.spawn(file, args, { name: "xterm-256color", cols: m.cols, rows: m.rows, cwd: home, env }); }
  catch (e) { cannotStart(m, claude ? String(e instanceof Error ? e.message : e) : tr("main.noClaude"), !claude); return; }
  m.pty = p;
  m.up = false;
  if (claude) noteProgram(m, claude);
  showMember(m);
  log(`claude [${tab.id}:${m.id}] pid ${p.pid}`);
  mark(`claude spawned ${tab.id}`);
  let firstData = true;
  const tellsCut = since(claudeVersionNow(), 335);
  // The folder trust dialog is Claude's safety check: Focus never answers it, the user does.
  p.onData((d) => {
    if (firstData) { firstData = false; mark(`claude first output ${tab.id}`); }
    toMember(m, d);
    if (m.pty !== p) return;
    m.output = (m.output + d).slice(-20000);
    screenMoved(m);
    if (/esc to interrupt/i.test(d)) m.spinnerAt = Date.now();
    // An older Claude Code has no hook for a turn interrupted or failed at a used up limit: its output says so.
    if (!tellsCut && isBusy(m) && /Interrupted\s*(·|by user)|You've\s*hit\s*your\s*\S+(\s*\S+)?\s*limit/.test(plain(d))) { setMemberState(m, "done"); flushLater(m, 2000); }
  });
  p.onExit(({ exitCode }) => {
    log(`claude [${tab.id}:${m.id}] exited (${exitCode})`);
    if (quietExit.has(p) || m.pty !== p) return;
    stopMember(m);
    win?.webContents.send("member-exit", tab.id, m.id, exitCode);
  });
}
