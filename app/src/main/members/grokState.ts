// What a Grok does: from its hooks, and from what its screen alone tells (the window reads it): the model, how full its context is, a question answered.
import * as path from "path";
import type { MemberDoing } from "../../tabTypes";
import type { GrokScreen } from "../../grokScreen";
import { postLastWords } from "../chat/chatMessages";
import { saveMembers } from "../chat/chatState";
import { log } from "../core/log";
import { afterClaudeGit } from "../git/gitFetch";
import { holdWrite, toMain } from "../git/holdWrites";
import { hookToServer } from "../servers/toolAddress";
import { homeOf, type Member } from "../tabs/tabs";
import { askUsage } from "./grokProgram";
import { cut, doingOfFocusTool, doingOfTool, helperOver, helperRuns, setMemberState, showMember, toolRuns } from "./memberState";
import { flush, flushLater } from "./terminalInput";

/** Its state as the window shows it: waiting for the person, in a turn, done with one. */
export const grokState = (m: Member) => setMemberState(m, m.blocked ? "wait" : m.busy ? "busy" : m.state ? "done" : "");

/** Its tools by the names Focus knows them by, from Claude's: what writes, what reads, what runs a command. */
const TOOL: Record<string, string> = { write: "Write", search_replace: "Edit", read_file: "Read", run_terminal_command: "Bash", list_dir: "Glob", glob: "Glob", grep: "Grep", web_search: "WebSearch", web_fetch: "WebFetch",
  spawn_subagent: "Agent", todo_write: "TodoWrite", GetDynamicTools: "ToolSearch", search_tool: "ToolSearch" };
/** A call of its tools in a word. */
function doingOfGrok(name: string, input: Record<string, unknown>): MemberDoing {
  if (name.startsWith("focus__")) return doingOfFocusTool(name.slice(7));
  if (TOOL[name]) return doingOfTool(TOOL[name], { ...input, file_path: input.file_path ?? input.target_file, pattern: input.pattern ?? input.query });
  return { k: "tool", what: cut(name.replace(/__/g, ": ").replace(/_/g, " ").replace(/([a-z])([A-Z])/g, (_m, a: string, b: string) => `${a} ${b.toLowerCase()}`), 32) };
}

/** Its input takes messages once Focus's tools are connected: a turn begun before goes without them. */
function comesUp(m: Member) {
  const p = m.pty, end = Date.now() + 9000, look = setInterval(() => {
    if (m.pty === p && !m.toolsAt && Date.now() < end) return;
    clearInterval(look);
    if (m.pty !== p) return;
    if (!m.toolsAt) log(`grok [${m.tab.id}:${m.id}]: Focus's tools were not asked for at its start`);
    m.upTimer = setTimeout(() => { if (m.pty === p) { m.up = true; flush(m); } }, 1500);
  }, 200);
}

/** A turn of its is over. A question that still stands on its screen (a helper's) waits on. */
function ends(m: Member, wait: number) {
  Object.assign(m, { busy: false, blocked: !!m.blocked && !!m.onScreen, ask: undefined, running: undefined, ownCalls: undefined, stopAt: Date.now() });
  grokState(m);
  afterClaudeGit(m.tab);
  askUsage();
  flushLater(m, wait);
}
/** It works: a turn has begun, or a question of it is answered and its call goes on. (Another call may begin or be over while a question stands: that one waits on) */
function goesOn(m: Member) {
  if (m.blocked && m.onScreen) { m.busy = true; return; }
  if (!m.blocked && m.busy) return;
  Object.assign(m, { blocked: false, byHand: undefined, ask: undefined, busy: true });
  m.doing ??= [...(m.running?.values() ?? [])].pop() ?? { k: "think" };
  grokState(m);
}

/** One of its hooks: its state, its conversation, its live line, its edits for the map. */
export async function grokHook(m: Member, e: string, body: string): Promise<string> {
  let j: any = {};
  try { j = JSON.parse(body); } catch { return ""; }
  m.eventAt = Date.now();
  // whose event it is: a helper has a conversation of its own and says what sort of helper it is; its beginning is told by the one that began it
  const sid = String(j?.sessionId ?? ""), child = e === "substart" || e === "substop" ? String(j?.subagentId ?? "") : j?.subagentType || m.subagents?.has(sid) ? sid : "";
  if (e === "substop") { m.knows.delete(child); helperOver(m, child); for (const [id, c] of m.ownCalls ?? []) if (c.child === child) m.ownCalls!.delete(id); if (m.subagents?.delete(child) && !m.subagents.size) m.subEnd = Date.now(); showMember(m); return ""; }
  if (child && (e === "substart" || e === "pre" || m.subagents?.has(child))) { (m.subagents ??= new Map()).set(child, Date.now()); showMember(m); }
  if (e === "substart") { m.knows.set(child, m.knows.get("") ?? 0); return ""; } // what the one that began it knew
  if (e === "notify") { // (asked by a helper too: the question is on the one screen)
    if (String(j?.notificationType) !== "permission_prompt" || !m.busy) return "";
    Object.assign(m, { blocked: true, byHand: undefined, ask: undefined });
    grokState(m);
    return "";
  }
  if (e === "pre" || e === "post" || e === "fail") return toolHook(m, e, j, child);
  if (child) return "";
  if (sid && sid !== m.session) { m.session = sid; saveMembers(m.tab); }
  if (e === "start") {
    if (m.byHand) Object.assign(m, { blocked: false, byHand: undefined, ask: undefined });
    setMemberState(m, "");
    if (!m.up) comesUp(m);
  } else if (e === "prompt") {
    m.limitAt = undefined;
    if (!m.busy) { m.turnAt = Date.now(); m.running = undefined; m.knows.set("", m.tab.moves ?? 0); }
    m.doing = { k: "think" };
    goesOn(m);
    setTimeout(() => flush(m), 1500); // the person's next word goes into this turn
  } else if (e === "stop") {
    ends(m, 500);
    postLastWords(m, j?.lastAssistantMessage, m.turnAt);
  } else if (e === "cut") { m.helperRuns = undefined; ends(m, 2500); }
  else if (e === "failed") {
    const why = String(j?.error ?? "?");
    log(`grok [${m.tab.id}:${m.id}]: the turn failed (${why.slice(0, 60)})`);
    if (/rate.?limit|usage|quota/i.test(why)) m.limitAt = Date.now();
    ends(m, 20_000); // not at once: what failed now would fail again
  }
  return "";
}

async function toolHook(m: Member, e: "pre" | "post" | "fail", j: any, child: string): Promise<string> {
  const name = String(j?.toolName ?? ""), input = j?.toolInput && typeof j.toolInput === "object" ? j.toolInput : {}, known = TOOL[name] ?? "";
  const from = Date.now(), turn = m.turns, p = m.pty, cwd = typeof j?.cwd === "string" ? j.cwd : homeOf(m), named = input.file_path ?? input.target_file;
  const file = typeof named === "string" ? path.resolve(cwd, named) : undefined, command = known === "Bash" && typeof input.command === "string" ? `${cwd}\n${input.command}` : undefined;
  if (e === "pre") {
    const why = await holdWrite(m, known || name, known === "Write" || known === "Edit" ? file : undefined, child, command);
    if (why) return JSON.stringify({ decision: "deny", reason: why });
    if (!child && (m.turns !== turn || m.pty !== p)) return ""; // interrupted while it waited
  } else if (!child) m.toolAt = Date.now();
  const id = String(j?.toolUseId ?? "");
  // whose call of a Focus tool it is, known by this when it comes to the tool (proxyMcp)
  if (name.startsWith("focus__")) { m.ownCalls ??= new Map(); m.ownCalls.delete(id); if (e === "pre") m.ownCalls.set(id, { name, child }); }
  const does = e === "pre" ? { ...doingOfGrok(name, input), ...(toMain(m.tab, file, command) ? { main: true as const } : {}) } : undefined;
  if (child) helperRuns(m, child, id, does); else { toolRuns(m, id, does); goesOn(m); }
  showMember(m);
  if (e !== "pre" && known === "Bash") afterClaudeGit(m.tab);
  if (e !== "fail" && file && /^(Write|Edit|Read)$/.test(known)) {
    const call = { tool_name: known, tool_input: { file_path: file }, cwd };
    await hookToServer(m.tab, e, call, JSON.stringify(call), Date.now() - from);
  }
  return "";
}

/** What the window read off its screen. */
export function takeGrokScreen(m: Member, s: GrokScreen) {
  if (m.kind !== "grok" || !m.pty) return;
  if (typeof s.ctx === "number" && s.ctx >= 0 && s.ctx <= 100) m.ctx = s.ctx;
  if (typeof s.model === "string" && s.model) m.model = { name: s.model.slice(0, 60), id: s.model.toLowerCase().replace(/[^a-z0-9.]+/g, "-"), effort: typeof s.effort === "string" ? s.effort : null };
  const stood = m.onScreen;
  m.onScreen = s.asks === true || undefined;
  // its own word that it asks may be lost, come while it is taken for free, or be undone by another call of the same step: a question on its screen waits for the person all the same
  if (s.sure === true && !m.blocked && m.eventAt) { Object.assign(m, { blocked: true, ask: undefined }); grokState(m); }
  // answered in its console or on the card: its next word comes only when what it asked for is done. (Its word that it asks comes before the question is drawn: a screen without one is no answer yet)
  else if (stood && !m.onScreen && m.blocked && !m.byHand) {
    if (m.busy) goesOn(m); else { m.blocked = false; grokState(m); flushLater(m, 500); } // (asked by a helper after the turn)
  }
  showMember(m);
}
