// Claude Code's hooks: how they are set to call Focus, and what each of them means for the tab.
import * as path from "path";
import { postLastWords } from "../chat/chatMessages";
import { tabState, saveMembers } from "../chat/chatState";
import { log } from "../core/log";
import { afterClaudeGit } from "../git/gitFetch";
import { holdWrite, toMain } from "../git/holdWrites";
import { folderAccess, hookToServer, statusPort } from "../servers/toolAddress";
import { homeOf, type Member } from "../tabs/tabs";
import { stopTurn } from "./autopause";
import { doingOfTool, helperOver, helperRuns, setMemberState, showMember, since, toolRuns } from "./memberState";
import { claudeVersionNow } from "./programs";
import { flush, flushLater } from "./terminalInput";

/** One of Claude's hooks: its state (busy, waiting for the person, done), its live line, and what follows from it. The
 *  answer goes back to Claude ("" = nothing to say). */
/** Interrupted with a message waiting in its CLI: it begins a turn with that one at once and says nothing of it. A working
 *  terminal writes all the time, a free one is silent: seen a moment later. The autopause stops that turn as well. */
function cutQueued(m: Member) {
  const p = m.pty;
  m.queued = false;
  m.running = m.helperRuns = undefined;
  m.doing = { k: "think" };
  m.turns = (m.turns ?? 0) + 1;
  setMemberState(m, "busy");
  setTimeout(() => {
    if (m.pty !== p || m.state !== "busy") return;
    if (Date.now() - (m.outAt ?? 0) > 1500) { m.stopAt = Date.now(); setMemberState(m, "done"); flush(m); }
    else if (tabState(m.tab.id).autoHold?.[m.id]?.stopped) stopTurn(m);
  }, 3500);
}

/** Its program has begun a conversation and takes what is typed. */
function awake(m: Member, session: unknown) {
  m.up = true;
  setMemberState(m, "");
  if (typeof session === "string" && session && session !== m.session) { m.session = session; saveMembers(m.tab); }
}
const LATE_MS = 5000;
/** Its status line is drawn, so it is awake. The word of its start goes through a program of its own and may be lost on a computer that is out of breath: without it nothing would ever be typed
 *  into this Claude. It gets a moment to come first. */
export function seenAwake(m: Member, session: unknown) {
  const p = m.pty;
  if (m.up || !p) return;
  setTimeout(() => {
    if (m.up || m.pty !== p) return;
    log(`claude [${m.tab.id}:${m.id}]: the word of its start did not come, its status line tells that it is awake`);
    awake(m, session);
    flush(m);
  }, LATE_MS);
}

export async function claudeHook(m: Member, e: string, body: string): Promise<string> {
  let j: any = {};
  try { j = JSON.parse(body); } catch { /* no input: the event alone */ }
  // whose event it is: a subagent's input carries agent_id (the main thread's never does)
  const agent = typeof j?.agent_id === "string" ? j.agent_id : "";
  if (e === "substop") { m.knows.delete(agent); helperOver(m, agent); if (m.subagents?.delete(agent) && !m.subagents.size) m.subEnd = Date.now(); showMember(m); return ""; }
  // a start or a call begun: it works; the end of its last call may come after its SubagentStop and does not bring it back
  if (agent && (e === "substart" || e === "pre" || m.subagents?.has(agent))) { (m.subagents ??= new Map()).set(agent, Date.now()); showMember(m); }
  if (e === "substart") { m.knows.set(agent, m.knows.get("") ?? 0); return ""; } // what the one that began it knew
  if (e === "pre" || e === "post" || e === "fail") {
    const from = Date.now(), turn = m.turns, p = m.pty, tool = String(j?.tool_name ?? ""), input = j?.tool_input && typeof j.tool_input === "object" ? j.tool_input : {};
    const cwd = typeof j?.cwd === "string" ? j.cwd : homeOf(m), named = input.file_path ?? input.notebook_path;
    const file = typeof named === "string" ? path.resolve(cwd, named) : undefined, command = typeof input.command === "string" ? `${cwd}\n${input.command}` : undefined;
    if (e === "pre") { // before anything is told of it: a tool that waits does not work yet
      const why = await holdWrite(m, tool, file, agent, command);
      if (why) return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: why } });
      if (!agent && (m.turns !== turn || m.pty !== p)) return ""; // interrupted while it waited: nobody runs it any more
    }
    else if (!agent) m.toolAt = Date.now();
    // a helper's call of a Focus tool: known by this when it comes to the tool (proxyMcp)
    if (agent && /^mcp__focus__/.test(tool)) { if (e === "pre") (m.subCalls ??= new Set()).add(String(j.tool_use_id)); else m.subCalls?.delete(String(j.tool_use_id)); }
    // Subagents' tool calls go on after the main turn's Stop while Claude only waits for its background agents: they
    // must not make it look busy (it is free for the next message). An answered question goes on.
    const does = e === "pre" ? { ...doingOfTool(tool, input), ...(toMain(m.tab, file, command) ? { main: true } : {}) } : undefined;
    if (agent) { helperRuns(m, agent, String(j?.tool_use_id ?? ""), does); if (m.state === "wait") setMemberState(m, "busy"); }
    else {
      toolRuns(m, String(j?.tool_use_id ?? ""), does);
      setMemberState(m, "busy");
      if (e !== "pre" && !m.running?.size) m.queued = false; // it reads them between its steps
    }
    // A shell command may have been a commit, push, checkout...: the git frame follows at once.
    if (e !== "pre" && /^(Bash|PowerShell)$/.test(tool)) afterClaudeGit(m.tab);
    const access = e === "pre" ? folderAccess(m, j) : "";
    if (e !== "fail") await hookToServer(m.tab, e, j, body, Date.now() - from);
    return access;
  }
  if (m.limitAt && (e === "prompt" || e === "stop")) { m.limitAt = undefined; m.wentOnAt = Date.now(); }
  if (e === "prompt") { m.queued = m.state === "busy"; if (!m.queued) m.knows.set("", m.tab.moves ?? 0); m.running = undefined; m.doing = { k: "think" }; setMemberState(m, "busy"); }
  else if (e === "stop") {
    m.stopAt = Date.now();
    m.queued = false;
    setMemberState(m, "done");
    afterClaudeGit(m.tab);
    postLastWords(m, j?.last_assistant_message);
  }
  else if (e === "cut" && m.queued) cutQueued(m);
  else if (e === "failed" || e === "cut") { // the turn ended by an API error (a used up limit too), or was interrupted
    m.stopAt = Date.now();
    m.running = undefined;
    if (e === "cut") m.helperRuns = undefined; // the end of those is not told
    setMemberState(m, "done");
    if (e === "failed" && j?.error === "rate_limit") m.limitAt = Date.now();
    if (e === "failed") log(`claude [${m.tab.id}:${m.id}]: the turn failed (${String(j?.error ?? "?").slice(0, 60)})`);
  }
  else if (e === "notify") { if (m.state === "busy") setMemberState(m, "wait"); } // after Stop it is only "idle"
  else if (e === "start") awake(m, j?.session_id);
  // What waits for it goes in when the turn is over, or once a fresh claude has drawn its input.
  if (e === "stop" || e === "start" || e === "cut") setTimeout(() => flush(m), e === "stop" ? 500 : 2500);
  if (e === "failed") flushLater(m, 20_000); // not at once: what failed now would fail again
  return "";
}

const hookUrl = (m: Member, e: string) => `http://127.0.0.1:${statusPort}/hook?tab=${m.tab.id}&m=${m.id}&e=${e}`;
/** A hook of Claude's settings: its JSON to the fixed address, the answer to Claude. Claude posts it by itself; one too old for
 *  that (or whose version is not known yet), and the start of a conversation, which takes no such hook, run curl for it - a
 *  shell and a program per call, some 0.2 s each. */
export function hookOf(m: Member, e: string, sec = 5) {
  const url = hookUrl(m, e);
  return e !== "start" && postsHooks(claudeVersionNow()) ? { type: "http", url, timeout: sec + 5 }
    : { type: "command", command: `curl -s -m ${sec} -X POST -H "Content-Type: application/json" --data-binary @- "${url}"`, timeout: sec + 5 };
}
/** Claude Code from 2.1.100 on (the oldest one its http hooks are relied on with). */
const postsHooks = (v: string) => since(v, 100);
