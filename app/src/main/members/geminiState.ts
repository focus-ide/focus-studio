// What a Gemini does and how much it has used: from the states its program writes into the terminal, its hooks and its status line.
import * as fs from "fs";
import * as path from "path";
import type { LimitWin, MemberDoing } from "../../tabTypes";
import { postLastWords } from "../chat/chatMessages";
import { saveMembers } from "../chat/chatState";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { afterClaudeGit } from "../git/gitFetch";
import { holdWrite, toMain } from "../git/holdWrites";
import { hookToServer } from "../servers/toolAddress";
import { homeOf, type Member } from "../tabs/tabs";
import { GEMINI_SERVER } from "./geminiProgram";
import { takeLineLimits } from "./limits";
import { cut, doingOfCommand, doingOfFocusTool, helperRuns, setMemberState, showMember, toolRuns } from "./memberState";
import { flush, flushLater } from "./terminalInput";

/** Its state as the window shows it: waiting for the person, in a turn, done with one. */
export const geminiState = (m: Member) => setMemberState(m, m.blocked ? "wait" : m.busy ? "busy" : m.state ? "done" : "");

/** Its program says at its start that it wants a sign-in while it still reads the saved one: true only if it lasts. */
const AUTH_MS = 4000;
const authTimers = new WeakMap<Member, NodeJS.Timeout>();

/** The states in its output: OSC 7501 "state=idle|working|blocked|done|error:kind=...:msg=<base64>". */
export function geminiSignals(m: Member, d: string) {
  const s = (m.oscRest ?? "") + d;
  m.oscRest = undefined;
  for (const x of s.matchAll(/\x1b\]7501;([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) takeState(m, x[1]);
  // an unfinished sequence at the end waits for the next chunk
  const at = s.lastIndexOf("\x1b]");
  if (at >= 0 && s.length - at < 20_000 && !/\x07|\x1b\\/.test(s.slice(at))) m.oscRest = s.slice(at);
  else if (s.endsWith("\x1b")) m.oscRest = "\x1b"; // cut right after its first character
}

function takeState(m: Member, s: string) {
  const get = (k: string) => new RegExp(`(?:^|:)${k}=([^:]*)`).exec(s)?.[1] ?? "";
  const st = get("state"), kind = get("kind"), msg = Buffer.from(get("msg"), "base64").toString("utf8").trim();
  clearTimeout(authTimers.get(m));
  m.eventAt = Date.now();
  if (st === "blocked") {
    if (kind !== "auth") { waits(m, msg, /^finish setup/i.test(msg) ? tr("main.geminiSetup") : undefined); return; }
    const p = m.pty;
    authTimers.set(m, setTimeout(() => { if (m.pty === p) waits(m, msg, tr("main.geminiSignIn")); }, AUTH_MS));
    return;
  }
  const worked = m.busy;
  if (st === "working" && !worked) { m.turnAt = m.eventAt; m.knows.set("", m.tab.moves ?? 0); }
  Object.assign(m, { blocked: false, byHand: undefined, ask: undefined, busy: st === "working" });
  if (st === "working") m.doing = (worked && m.doing) || [...(m.running?.values() ?? [])].pop() || { k: "think" }; // an answered question: its call goes on
  if (st === "error") log(`gemini [${m.tab.id}:${m.id}]: the turn failed (${kind || "?"})`);
  if (m.up || m.busy) geminiState(m); else setMemberState(m, ""); // just started: nothing is done yet
  if (!m.up) { linkTools(m); return; }
  if (st === "working") { flush(m); return; }
  if (worked) {
    m.stopAt = Date.now();
    afterClaudeGit(m.tab);
    if (st === "done") postLastWords(m, lastWords(m) || msg, m.turnAt);
  }
  flushLater(m, st === "error" ? 20_000 : 500); // not at once after a failure: what failed now would fail again
}

/** Its program connects to Focus's tools with the first message only, and that whole turn goes without them. Its own list of
 *  servers, opened for a moment, connects them before it; then its input takes messages. A question of its own on the way ends
 *  the attempt (waits): the next one follows the answer. */
function linkTools(m: Member) {
  const p = m.pty, mine = {};
  if (m.linking || !p) return;
  m.linking = mine;
  const keys = (s: string, ms: number, then?: () => void) => setTimeout(() => { if (m.linking !== mine) return; p.write(s); then?.(); }, ms);
  const ready = () => setTimeout(() => {
    if (m.linking !== mine) return;
    m.up = true;
    flush(m);
  }, 700);
  keys("/mcp", 700);
  keys("\r", 1100);
  const end = Date.now() + 9000, look = setInterval(() => {
    if (m.linking === mine && !m.toolsAt && Date.now() < end) return;
    clearInterval(look);
    if (m.linking === mine && !m.toolsAt) log(`gemini [${m.tab.id}:${m.id}]: Focus's tools were not asked for at its start`);
    keys("\x1b", 600, ready);
  }, 200);
}

/** It waits for the person. byHand: with something that is gone through in its console only (the sign-in, the first run). */
function waits(m: Member, ask: string, byHand?: string) {
  if (!m.up) m.linking = undefined;
  Object.assign(m, { blocked: true, ask: byHand ?? (ask.slice(0, 500) || undefined), byHand: byHand ? true : undefined });
  geminiState(m);
}

/** The words its turn ended with, from the end of its conversation's log. */
function lastWords(m: Member): string {
  if (!m.transcript) return "";
  try {
    const fd = fs.openSync(m.transcript, "r"), size = fs.fstatSync(fd).size, buf = Buffer.alloc(Math.min(size, 1 << 18));
    try { fs.readSync(fd, buf, 0, buf.length, size - buf.length); } finally { fs.closeSync(fd); }
    for (const l of buf.toString("utf8").split("\n").reverse()) {
      let j: any;
      try { j = JSON.parse(l); } catch { continue; } // cut at the start, or empty
      if (j?.type === "USER_INPUT") return "";
      if (j?.type === "PLANNER_RESPONSE" && typeof j.content === "string" && j.content.trim()) return j.content;
    }
  } catch { /* not there yet */ }
  return "";
}

const EDITS = /^(write_file|edit_file)$/;
/** A call of its tools in a word. */
function doingOfGemini(name: string, args: Record<string, unknown>): MemberDoing {
  const s = (k: string) => (typeof args[k] === "string" ? String(args[k]) : "");
  const file = path.basename(s("Path").replace(/[\\/]+$/, "").replace(/\\/g, "/"));
  if (EDITS.test(name)) return { k: "edit", what: file };
  if (name === "read_file") return { k: "read", what: file };
  if (name === "run_command") return doingOfCommand(s("CommandLine"));
  if (name === "search_web") return { k: "web", what: cut(s("query"), 32) };
  if (/subagent|^swarm$|^run_workflow$/.test(name)) return { k: "agents", what: cut(s("Role") || s("title"), 32) || undefined };
  if (name === "update_steps") return { k: "plan" };
  if (name.startsWith(`mcp_${GEMINI_SERVER}_`)) return doingOfFocusTool(name.slice(GEMINI_SERVER.length + 5));
  if (name === "call_mcp_tool") return s("ServerName") === GEMINI_SERVER ? doingOfFocusTool(s("ToolName")) : { k: "tool", what: cut(`${s("ServerName")}: ${s("ToolName")}`, 32) };
  return { k: "tool", what: cut(name.replace(/_/g, " "), 32) };
}

/** One of its hooks: its conversation, its live line, its edits for the map. */
export async function geminiHook(m: Member, e: string, body: string): Promise<string> {
  let j: any = {};
  try { j = JSON.parse(body); } catch { return ""; }
  // whose event it is: a subagent has a conversation of its own, begun in its AI's
  const conv = String(j?.conversationId ?? ""), root = String(j?.rootConversationId || conv), mine = conv === root;
  if (root && root !== m.session) { m.session = root; saveMembers(m.tab); }
  if (mine && typeof j?.transcriptPath === "string") m.transcript = j.transcriptPath;
  m.eventAt = Date.now();
  if (e !== "pre" && e !== "post") return "";
  const name = String(j?.toolCall?.name ?? ""), args = j?.toolCall?.args && typeof j.toolCall.args === "object" ? j.toolCall.args : {};
  const from = Date.now(), turn = m.turns, p = m.pty, file = typeof args.Path === "string" ? path.resolve(homeOf(m), args.Path) : undefined;
  const command = typeof args.CommandLine === "string" ? `${typeof args.Cwd === "string" ? args.Cwd : homeOf(m)}\n${args.CommandLine}` : undefined;
  if (e === "pre") {
    const why = await holdWrite(m, name, file, mine ? "" : conv, command);
    if (why) return JSON.stringify({ decision: "deny", reason: why });
    if (mine && (m.turns !== turn || m.pty !== p)) return ""; // interrupted while it waited
  } else if (mine) m.toolAt = Date.now();
  const id = String(j?.toolCall?.id ?? ""), does = e === "pre" ? { ...doingOfGemini(name, args), ...(toMain(m.tab, file, command) ? { main: true } : {}) } : undefined;
  if (mine) { toolRuns(m, id, does); showMember(m); } else helperRuns(m, conv, id, does);
  if (e === "post" && name === "run_command") afterClaudeGit(m.tab);
  if ((EDITS.test(name) || name === "read_file") && typeof args.Path === "string" && !(e === "post" && j?.error)) {
    const call = { tool_name: name === "read_file" ? "Read" : name === "edit_file" ? "Edit" : "Write", tool_input: { file_path: args.Path }, cwd: homeOf(m) };
    await hookToServer(m.tab, e, call, JSON.stringify(call), Date.now() - from);
  }
  return "";
}

/** The model of "Gemini 4 Neon (High)" as its menu and --model name it. */
const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "");

/** The status line command's stdin: context, model, helpers, the limits of the account. */
export function takeGeminiLine(m: Member, body: string) {
  let j: any;
  try { j = JSON.parse(body); } catch { return; }
  if (typeof j?.version === "string") m.version = j.version;
  if (j?.context_window?.context_window_size > 0 && typeof j.context_window.used_percentage === "number") m.ctx = j.context_window.used_percentage;
  const full = String(j?.model?.display_name || j?.model?.id || ""), effort = typeof j?.model?.effort === "string" ? j.model.effort : null;
  if (full) { const name = effort ? full.replace(/\s*\([^)]*\)$/, "") : full; m.model = { name, id: slugOf(name), effort }; }
  const had = m.team ?? 0;
  m.team = (Array.isArray(j?.subagents) ? j.subagents : []).filter((x: any) => !/^(idle|done|complete|finish|stop|fail|error|cancel)/i.test(String(x?.status ?? "done"))).length;
  showMember(m);
  if (had && !m.team) { m.helperRuns = undefined; flushLater(m, 500); } // a picked model waits for them
  takeQuota(m, j?.quota);
}

/** The account's windows ("gemini-weekly", the 5-hour ones): of several of one length the fullest. Models of other makers in the
 *  same program have buckets of their own, left out. */
function takeQuota(m: Member, q: unknown) {
  const now = Date.now() / 1000, wins: { five?: LimitWin; week?: LimitWin } = {};
  for (const [id, b] of Object.entries((q && typeof q === "object" ? q : {}) as Record<string, any>)) {
    if (!/^gemini/i.test(id) || !b || b.disabled || typeof b.remaining_fraction !== "number") continue;
    const resets = Math.round(Date.parse(b.reset_time) / 1000) || (typeof b.reset_in_seconds === "number" ? Math.round(now + b.reset_in_seconds) : 0);
    if (!resets) continue;
    const k = /week/i.test(id) || resets - now > 24 * 3600 ? "week" : "five", pct = Math.min(100, Math.max(0, (1 - b.remaining_fraction) * 100));
    if (!wins[k] || pct > wins[k]!.pct) wins[k] = { pct, resets };
  }
  takeLineLimits(m, wins.five, wins.week);
}
