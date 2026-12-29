// Codex's session files: which one is whose, and what the AI and its helpers do, read from the lines as they are written.
import * as fs from "fs";
import * as path from "path";
import type { LimitWin, MemberDoing } from "../../tabTypes";
import { postLastWords } from "../chat/chatMessages";
import { saveMembers } from "../chat/chatState";
import { projectKey } from "../core/folders";
import { afterClaudeGit } from "../git/gitFetch";
import { sleep } from "../core/processes";
import { toMain } from "../git/holdWrites";
import { everyoneIn, homeOf, type Member, presentIn, type Running, tabs } from "../tabs/tabs";
import { memberMark } from "./agentRules";
import { takeLimits } from "./limits";
import { cut, doingOfCommand, doingOfFocusTool, helpersOf, setMemberState, showMember } from "./memberState";
import { codexHome } from "./subscriptions";
import { flush } from "./terminalInput";

// Codex (ChatGPT): working or not, its live line and its numbers come from its session file
// (~/.codex/sessions/.../rollout-*.jsonl: task_started / task_complete, the calls it makes, token_count with rate_limits).

/** Codex's own terminal signals in its output: its state (OSC 7501 "state=idle|working|blocked|done", blocked = it
 *  waits for the person) and its notifications (OSC 9 "Approval requested: <command>", turned on for this launch). */
export function codexSignals(m: Member, d: string) {
  const s = (m.oscRest ?? "") + d;
  m.oscRest = undefined;
  let changed = false;
  for (const x of s.matchAll(/\x1b\](7501|9);([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) {
    if (x[1] === "7501") {
      const st = /(?:^|:)state=([a-z]+)/.exec(x[2])?.[1];
      if (!st) continue;
      const on = st === "blocked";
      if (on !== !!m.blocked) { m.blocked = on; changed = true; }
      if (!on && m.ask) { m.ask = undefined; changed = true; }
    } else if (!/^\d+;/.test(x[2])) { // OSC 9;4;… is a progress bar, not a notification
      m.ask = x[2].slice(0, 500);
      changed = true;
    }
  }
  // an unfinished sequence at the end waits for the next chunk
  const at = s.lastIndexOf("\x1b]");
  if (at >= 0 && s.length - at < 600 && !/\x07|\x1b\\/.test(s.slice(at))) m.oscRest = s.slice(at);
  if (!changed) return;
  codexState(m);
  if (!m.blocked) flush(m);
}
/** Codex's state as the window shows it: waiting for the person, in a turn, done with one. */
export const codexState = (m: Member) => setMemberState(m, m.blocked ? "wait" : m.busy ? "busy" : m.state ? "done" : "");

/** The first line of a session file (its meta) and whether its opening messages carry the word; the files grow huge, so
 *  only their start is read. root: it is a helper's, started in that conversation. */
function rolloutHead(file: string, word: string): { id?: string; cwd?: string; at: number; has: boolean; root?: string } | undefined {
  try {
    const fd = fs.openSync(file, "r"), buf = Buffer.alloc(Math.min(fs.fstatSync(fd).size, 1 << 20));
    try { fs.readSync(fd, buf, 0, buf.length, 0); } finally { fs.closeSync(fd); }
    const text = buf.toString("utf8"), meta = JSON.parse(text.split("\n", 1)[0])?.payload;
    const helper = meta?.thread_source === "subagent" || !!meta?.source?.subagent;
    return { id: meta?.id && String(meta.id), cwd: meta?.cwd && String(meta.cwd), at: Date.parse(meta?.timestamp), has: text.includes(word),
      ...(helper ? { root: String(meta.session_id ?? meta.parent_thread_id ?? "") } : {}) };
  } catch { return undefined; } // not a session file or still being written
}

/** Codex's session files of today and yesterday (a file stands in the folder of the day it began) under its subscription. */
function newRollouts(sub?: string): string[] {
  const now = new Date(), out: string[] = [];
  for (const d of [now, new Date(now.getTime() - 86_400_000)]) {
    const dir = path.join(codexHome(sub), "sessions", String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0"));
    try { for (const n of fs.readdirSync(dir)) if (n.startsWith("rollout-") && n.endsWith(".jsonl")) out.push(path.join(dir, n)); } catch { /* no such day */ }
  }
  return out;
}

/** The session file of a Codex that started a new conversation: the one begun after it in the tab's folder whose rules
 *  carry its mark (several may run in one folder). */
function findRollout(m: Member): string | undefined {
  const taken = new Set([...tabs.values()].flatMap((t) => [...t.members, ...(t.workers ?? [])]).filter((x) => x !== m).map((x) => x.rollout));
  const alone = everyoneIn(m.tab).filter((x) => x.kind === "codex" && x.sub === m.sub).length === 1;
  let best: { p: string; at: number; id?: string } | undefined;
  for (const p of newRollouts(m.sub)) {
    if (taken.has(p)) continue;
    try { if (fs.statSync(p).mtimeMs < m.started - 2000) continue; } catch { continue; }
    const h = rolloutHead(p, memberMark(m));
    if (!h?.cwd || h.root !== undefined || projectKey(h.cwd) !== projectKey(homeOf(m)) || !(h.at >= m.started - 5000) || !(h.has || alone)) continue;
    if (!best || h.at < best.at) best = { p, at: h.at, id: h.id };
  }
  if (best?.id && best.id !== m.session) { m.session = best.id; saveMembers(m.tab); }
  return best?.p;
}

/** A call Codex makes, in a word: its calls go through one tool as a line of JS (tools.exec_command({cmd:"..."})). */
function doingOfCodex(p: any): Running | undefined {
  const type = String(p?.type ?? "");
  if (type === "reasoning" || /_output$/.test(type)) return { k: "think" };
  if (type === "web_search_call") return { k: "web", what: cut(String(p?.action?.query ?? ""), 32) || undefined };
  if (!/_call$/.test(type) || p?.name === "wait") return undefined;
  const input = String(p?.input ?? p?.arguments ?? ""), call = /tools\.(\w+)\s*\(/.exec(input)?.[1] ?? String(p?.name ?? "");
  if (call === "exec_command" || call === "shell") {
    const cmd = /\bcmd["']?\s*:\s*("(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|'(?:[^'\\]|\\.)*')/.exec(input)?.[1];
    let text = cmd?.slice(1, -1) ?? "";
    if (cmd?.startsWith('"')) try { text = JSON.parse(cmd); } catch { /* as it is */ }
    return doingOfCommand(text);
  }
  if (call === "apply_patch") {
    const file = /\*\*\* (?:Update|Add|Delete) File: ((?:[^\n\r\\"`]|\\\\|\\(?!n))+)/.exec(input)?.[1];
    return { k: "edit", ...(file ? { what: path.basename(file.trim().replace(/\\+/g, "/")) } : {}) };
  }
  if (call === "view_image") return { k: "look" };
  if (call === "update_plan") return { k: "plan" };
  const own = /^mcp__focus__(\w+)$/.exec(call)?.[1];
  if (own) return doingOfFocusTool(own);
  return call && call !== "exec" ? { k: "tool", what: cut(call.replace(/^mcp__/, "").replace(/__/g, ": "), 32) } : undefined;
}

/** Its calls under way: each until its output comes. A script that goes on in the background answers with the number of its cell and
 *  is asked for its end by "wait" calls. */
function noteCall(m: Member, p: any) {
  const id = String(p?.call_id ?? ""), all = (m.running ??= new Map<string, Running>()), input = String(p?.input ?? p?.arguments ?? "");
  if (!id) return;
  if (/_call$/.test(String(p.type))) {
    const d: Running | undefined = p.name === "wait" ? { k: "think", what: /"cell_id"\s*:\s*"?([^",}\s]+)/.exec(input)?.[1] }
      : MOVES.test(input) ? { k: "git" } : doingOfCodex(p);
    if (d) all.set(id, { ...d, ...(p.name !== "wait" && toMain(m.tab, undefined, input) ? { main: true } : {}), at: Date.now() });
    return;
  }
  const was = all.get(id), cell = /^Script running with cell ID (\S+)/.exec(typeof p.output === "string" ? p.output : String(p.output?.[0]?.text ?? ""))?.[1];
  all.delete(id);
  if (was?.k === "think") { if (!cell) all.delete(`cell ${was.what}`); } else if (was && cell) all.set(`cell ${cell}`, was);
}
const MOVES = /\bmcp__focus__(open_branch|use_project|jump_here|review_branch)\b/;
/** The call that moves the tab came: whether a helper of its made it (its own session file has no such call then). What it does
 *  besides is up to date after that. */
export async function helperMoves(m: Member): Promise<boolean> {
  for (let i = 0; m.rollout && i < 6; i++) {
    if (i) await sleep(100);
    readRollout(m);
    if ([...(m.running?.values() ?? [])].some((d) => d.k === "git" && !d.what)) return false;
  }
  readHelpers(m);
  if (helpersOf(m)) return true;
  m.running = undefined; // its file is behind
  return false;
}

/** What was added to a session file since it was last read, line by line; undefined: nothing. */
function newLines(file: string, at: { pos: number; rest: string }): string[] | undefined {
  let size = 0;
  try { size = fs.statSync(file).size; } catch { return undefined; }
  if (size < at.pos) { at.pos = 0; at.rest = ""; }
  if (size === at.pos) return undefined;
  const fd = fs.openSync(file, "r"), buf = Buffer.alloc(size - at.pos);
  try { fs.readSync(fd, buf, 0, buf.length, at.pos); } finally { fs.closeSync(fd); }
  at.pos = size;
  const lines = (at.rest + buf.toString("utf8")).split("\n");
  at.rest = lines.pop() ?? "";
  return lines;
}

/** Whose helper a session file is: the conversation it was started in, "" for one that is nobody's. */
const helperRoots = new Map<string, string>();
/** Codex's helpers: each has a session file of its own; the last turn's start or end in it tells whether it works. */
export function readHelpers(m: Member) {
  if (!m.session) return;
  const kids = (m.kids ??= new Map());
  for (const p of newRollouts(m.sub)) {
    if (kids.has(p) || p === m.rollout) continue;
    let root = helperRoots.get(p);
    if (root !== undefined && root !== m.session) continue;
    try { if (fs.statSync(p).mtimeMs < m.started) continue; } catch { continue; } // of an earlier run of its program: ended with it
    if (root === undefined) {
      const h = rolloutHead(p, "");
      if (!h) continue; // its first line is still being written
      helperRoots.set(p, (root = h.root ?? ""));
    }
    if (root === m.session) kids.set(p, { pos: 0, rest: "", busy: false, at: 0 });
  }
  for (const [p, k] of kids) {
    const lines = newLines(p, k);
    if (!lines) continue;
    k.at = Date.now();
    for (const l of lines) {
      const w = /"type":"(task_started|task_complete|turn_aborted)"/.exec(l.slice(0, 300))?.[1];
      if (w) k.busy = w === "task_started";
    }
  }
  showMember(m);
}

/** New lines of Codex's session file: working or not, what it does, context, limit windows. */
export function readRollout(m: Member) {
  if (!m.rollout) {
    m.rollout = findRollout(m);
    if (!m.rollout) return;
    m.pos = 0; m.rest = "";
  }
  const lines = newLines(m.rollout, m);
  if (!lines) return;
  let ended = false, changed = false, words: unknown;
  for (const l of lines) {
    let j: any;
    try { j = JSON.parse(l); } catch { continue; }
    const p = j?.payload ?? {};
    // each turn's context names the model and effort Codex really runs
    if (j?.type === "turn_context" && typeof p.model === "string") {
      m.model = { name: p.model, id: p.model, effort: typeof p.effort === "string" ? p.effort : m.model?.effort ?? null };
      changed = true;
      continue;
    }
    if (j?.type === "response_item") { noteCall(m, p); const d = doingOfCodex(p); if (d) { m.doing = d; changed = true; } continue; }
    if (j?.type !== "event_msg") continue;
    m.eventAt = Date.now();
    if (p.type === "task_started") { m.busy = true; m.turnAt = Date.now(); m.running = undefined; m.doing = { k: "think" }; changed = true; }
    else if (p.type === "task_complete" || p.type === "turn_aborted") { m.busy = false; ended = changed = true; words = p.last_agent_message; }
    else if (p.type === "token_count") {
      const used = p.info?.last_token_usage?.total_tokens, all = p.info?.model_context_window;
      if (typeof used === "number" && typeof all === "number" && all > 0) m.ctx = Math.min(100, (used / all) * 100);
      const wins: { five?: LimitWin; week?: LimitWin } = {};
      for (const w of [p.rate_limits?.primary, p.rate_limits?.secondary]) {
        const min = Number(w?.window_minutes) || 0;
        if (min > 0 && typeof w.used_percent === "number")
          wins[min <= 24 * 60 ? "five" : "week"] = { pct: w.used_percent, resets: Number(w.resets_at) || Math.round(Date.now() / 1000) + min * 60, len: min * 60 };
      }
      const at = Math.min(Date.parse(j.timestamp) || Date.now(), Date.now()); // (the file of a resumed conversation is read from its start)
      takeLimits(m, wins.five, wins.week, at, at);
      changed = true;
    }
  }
  if (!changed) return;
  setMemberState(m, m.blocked ? "wait" : m.busy ? "busy" : m.state ? "done" : "");
  if (ended && !m.busy) { afterClaudeGit(m.tab); postLastWords(m, words); flush(m); }
}
