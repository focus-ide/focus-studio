// Starting ChatGPT (Codex) in an AI's terminal, with Focus's tools and rules.
import * as fs from "fs";
import type { IPty } from "@lydell/node-pty";
import { win } from "../core/appState";
import { lookAtClock } from "../core/asleep";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { plain } from "../selftest/selftestTools";
import { statusPort } from "../servers/toolAddress";
import * as TabArchive from "../tabs/tabArchive";
import { tabTrusted } from "../tabs/tabFolders";
import { homeOf, type Member } from "../tabs/tabs";
import { rulesFor } from "./agentRules";
import { codexIndexDir } from "./codexIndex";
import { codexConfigModel, codexMode, codexOwnMemories, codexOwnRoots, findCodex } from "./codexProgram";
import { codexSignals, codexState, readHelpers, readRollout } from "./codexSessions";
import { conversationOf, quietExit, stopMember, toMember } from "./memberLifecycle";
import { screenMoved, showMember } from "./memberState";
import { noteProgram } from "./programs";
import { cannotStart, cliEnv, startPick, workDirs } from "./startCommon";
import { codexHome } from "./subscriptions";
import { flush } from "./terminalInput";
import { trustForCodex } from "./trust";

/** The question about the folder's trust as the CLIs ask it (spaces may be lost between the pieces of a drawn screen). */
const TRUST_ASKED = /do\s*you\s*trust|one\s*you\s*trust|trust\s*(the|this)\s*(files|contents|folder|directory|project)/i;

export function startCodex(m: Member, keep: boolean) {
  const tab = m.tab, home = homeOf(m), exe = findCodex();
  if (!exe) { cannotStart(m, tr("main.noCodex"), true); return; }
  const { resume, goesOn } = conversationOf(m, keep);
  const toml = (v: string) => JSON.stringify(v); // a JSON string is a TOML basic string
  // the model the person picked for it: flags of this launch only (the user's Codex config is never written)
  const pick = startPick(m), own = codexConfigModel(m.sub), model = pick.model ?? m.model?.id ?? own.model;
  m.switchTo = undefined;
  if (model) m.model = { name: model, id: model, effort: pick.effort ?? m.model?.effort ?? own.effort ?? null };
  const args = [
    ...(resume ? ["resume"] : []),
    "--no-alt-screen", "-C", home, ...codexMode(m.sub), ...(tabTrusted(tab.home) ? trustForCodex(home) : []),
    // where its sandbox lets it write besides the tab's folder (--add-dir would not let it start in a read-only folder)
    "-c", `sandbox_workspace_write.writable_roots=[${[...new Set([...codexOwnRoots(m.sub), ...workDirs(m, true)])].map(toml).join(",")}]`,
    // a participant of a workflow that the person allowed the internet
    ...(m.worker?.allow.includes("web") ? ["--search", "-c", "sandbox_workspace_write.network_access=true"] : []),
    ...(pick.model ? ["-m", pick.model] : []), ...(pick.effort ? ["-c", `model_reasoning_effort=${toml(pick.effort)}`] : []),
    "-c", `developer_instructions=${toml(rulesFor(m, goesOn))}`,
    "-c", `mcp_servers.focus.url=${toml(`http://127.0.0.1:${statusPort}/mcp`)}`,
    "-c", `mcp_servers.focus.http_headers={"X-Focus-Tab"=${toml(tab.id)},"X-Focus-Agent"=${toml(m.id)}}`,
    "-c", `mcp_servers.focus.default_tools_approval_mode="approve"`,
    // its terminal notifications for this launch: a question or an approval it waits for comes as OSC 9 (its words
    // for the chat's card and the system notification); the user's own `notify` program is left as it is
    "-c", `tui.notifications=["approval-requested","plan-mode-prompt","async-question"]`,
    "-c", `tui.notification_method="osc9"`, "-c", `tui.notification_condition="always"`,
    ...(resume ? [resume] : []),
  ];
  const pty = require("@lydell/node-pty") as typeof import("@lydell/node-pty");
  log(`codex [${tab.id}:${m.id}]: ${exe} ${resume ? `resume ${resume}` : "new"}`);
  const env = cliEnv(m), index = codexIndexDir(m.sub, codexOwnMemories(m.sub));
  if (index) env.CODEX_SQLITE_HOME = index;
  let p: IPty;
  try { p = pty.spawn(exe, args, { name: "xterm-256color", cols: m.cols, rows: m.rows, cwd: home, env }); }
  catch (e) { cannotStart(m, String(e instanceof Error ? e.message : e)); return; }
  Object.assign(m, { pty: p, up: false, busy: false, blocked: false, ask: undefined, oscRest: undefined, started: Date.now(), recent: "",
    rollout: resume ? TabArchive.findCodexRollout(codexHome(m.sub), resume) : undefined, pos: 0, rest: "", eventAt: 0 });
  if (m.rollout) { try { m.pos = fs.statSync(m.rollout).size; } catch { /* from the start */ } }
  noteProgram(m, exe);
  showMember(m);
  p.onData((d) => {
    toMember(m, d);
    screenMoved(m);
    if (/esc to interrupt/i.test(d)) m.spinnerAt = Date.now();
    if (d.includes("\x1b]") || m.oscRest) codexSignals(m, d);
    if (m.up || m.pty !== p) return;
    // up = output came and stood still a moment with no folder-trust question on screen (that one is the user's)
    m.recent = (m.recent + plain(d)).slice(-3000);
    clearTimeout(m.upTimer);
    m.upTimer = setTimeout(() => {
      if (m.pty !== p || TRUST_ASKED.test(m.recent)) return;
      m.up = true;
      flush(m);
    }, 2500);
  });
  p.onExit(({ exitCode }) => {
    log(`codex [${tab.id}:${m.id}] exited (${exitCode})`);
    if (quietExit.has(p) || m.pty !== p) return;
    stopMember(m);
    win?.webContents.send("member-exit", tab.id, m.id, exitCode);
  });
  let tick = 0;
  m.poll = setInterval(() => {
    if (m.pty !== p) return;
    lookAtClock();
    try { readRollout(m); if (++tick % 2) readHelpers(m); } catch (e) { log(`codex session file: ${e}`); }
    // no word from its session file for long and no spinner: not working (a lost task_complete)
    // (waiting for the person is not a lost turn: it goes on once answered)
    if (m.busy && !m.blocked && Date.now() - m.eventAt > 120_000 && Date.now() - (m.spinnerAt ?? 0) > 15_000) { m.busy = false; codexState(m); }
    flush(m);
  }, 1000);
}
