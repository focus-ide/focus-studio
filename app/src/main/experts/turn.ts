// One turn of one AI of an expert: its program is started without a terminal, reads what it is told from its input, thinks, and ends. The next turn goes on with the same conversation, by its number. There is no
// window a question could come up in, and none may be asked: what is not allowed beforehand is refused by the program itself. Of Focus it has one tool, git to look only (readGit.ts), and none of the user's servers; it writes nothing and
// runs nothing that changes something. What the user's own settings allow or ask about does not count here: each program gets those of this launch.
import { type ChildProcess, spawn } from "child_process";
import { app } from "electron";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { MemberKind } from "../../tabTypes";
import { isWin } from "../core/env";
import { inFolder, realPath } from "../core/folders";
import { log } from "../core/log";
import { commonBinDirs, findExecutable, killAll } from "../core/processes";
import { tr } from "../core/strings";
import { codexIsHere, codexOwnGround, findCodex } from "../members/codexProgram";
import { findGemini, GEMINI_SERVER } from "../members/geminiProgram";
import { findGrok } from "../members/grokProgram";
import { ruleDir } from "../members/startClaude";
import { grokPlugin, grokTools } from "../members/startGrok";
import { cliEnv } from "../members/startCommon";
import { statusPort } from "../servers/toolAddress";

/** talk: the conversation that goes on; rules: who it is (said once, at the beginning of a conversation); dirs: where it may read; ms: so long it may take. */
export interface Turn { kind: MemberKind; sub?: string; model?: string; effort?: string; talk?: string; rules: string; text: string; dirs: string[]; ms: number }
/** talk: the number of its conversation; lost: the one that was to go on is not there any more. */
export type Said = { text: string; talk?: string } | { why: string; lost?: true };
/** stop: its program ends with everything it started; done answers when it is gone. */
export interface Thinking { done: Promise<Said>; stop(): void }

/** What a program says in a line of its output. text: its last message so far; over: the turn has ended. */
interface Heard { talk?: string; text?: string; over?: true; why?: string; hint?: string }
interface Launch { args: string[]; input: string; env?: Record<string, string>; hear(j: any): Heard }

/** Those at work, by the number their programs call Focus with. dirs: what is open to them; reads: where a Gemini or a Grok may read. */
const turns = new Map<string, { dirs: string[]; reads: string[] }>();
let count = 0;
/** What is open to a turn; undefined: it is over. */
export const openTo = (no: string): string[] | undefined => turns.get(no)?.dirs;
const gitAt = (no: string) => `http://127.0.0.1:${statusPort}/expert-git?t=${no}`;

const EXE: Record<MemberKind, () => string | null | undefined> = { claude: () => findExecutable("claude", commonBinDirs), codex: () => (codexIsHere() ? findCodex() : undefined), gemini: () => findGemini(), grok: () => findGrok() };
export const programOf = (kind: MemberKind): string | undefined => EXE[kind]() ?? undefined;

/** An empty folder where all of them start: no settings, hooks, servers or rules of a project lie there, and their conversations are not among those of the tab. */
export function room(): string {
  const dir = path.join(app.getPath("userData"), "experts", "room");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Claude Code. --restricted leaves the user's and the project's settings out and keeps the file tools within the folders named; --tools: there are no other ones, so none that writes, runs or asks, and of servers only the one with git; dontAsk and
 *  --permission-prompts none: what would be asked is refused. The user's servers, plugins, hooks, skills and its memory stay out too. */
function claude(t: Turn, tmp: string, no: string): Launch {
  const file = (name: string, text: string) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
  return {
    args: ["-p", "--output-format", "stream-json", "--verbose", "--restricted", "--tools", "Read,Glob,Grep,WebSearch,WebFetch", "--allowedTools", "WebSearch,WebFetch,mcp__focus__git",
      "--permission-mode", "dontAsk", "--permission-prompts", "none", "--strict-mcp-config", "--mcp-config", file("mcp.json", JSON.stringify({ mcpServers: { focus: { type: "http", url: gitAt(no) } } })), "--disable-slash-commands", "--no-chrome",
      "--settings", file("settings.json", JSON.stringify({ disableAllHooks: true, remoteControlAtStartup: false, permissions: { allow: ["WebSearch", "WebFetch", "mcp__focus__git", ...t.dirs.map((d) => `Read(${ruleDir(d)}/**)`)] } })),
      "--append-system-prompt-file", file("rules.md", t.rules), ...t.dirs.flatMap((d) => ["--add-dir", d]),
      ...(t.model ? ["--model", t.model] : []), ...(t.effort ? ["--effort", t.effort] : []), ...(t.talk ? ["--resume", t.talk] : [])],
    input: t.text, env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_ARTIFACT: "1", ENABLE_TOOL_SEARCH: "false" },
    hear: (j) => (j.type === "system" && j.subtype === "init" ? { talk: j.session_id }
      : j.type === "result" ? { over: true, talk: j.session_id, ...(j.is_error || typeof j.result !== "string" ? { why: String(j.result || j.errors?.[0] || j.subtype || "?") } : { text: j.result }) } : {}),
  };
}

/** What a Codex could do besides reading: everything of it is off. */
const CODEX_OFF = ["apps", "plugins", "remote_plugin", "hooks", "multi_agent", "multi_agent_v2", "memories", "goals", "image_generation", "browser_use", "browser_use_external", "computer_use", "in_app_browser", "tool_suggest", "skill_mcp_dependency_install"];
/** Codex. Its commands run in the read-only sandbox, and approval "never": what the sandbox stops is not asked about, it fails. Without the user's config.toml (their servers, their word on approvals) and without
 *  their rules, which could let a command out of the sandbox. A sandbox that does not come up lets no command run. */
function codex(t: Turn, _tmp: string, no: string): Launch {
  const own = codexOwnGround(t.sub), set = (k: string, v: string) => ["-c", `${k}=${v}`]; // (a bare word is a string to Codex: no quotes that a command line could lose)
  const common = ["--json", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", ...set("approval_policy", "never"), ...set("sandbox_mode", "read-only"), ...set("web_search", "live"), ...CODEX_OFF.flatMap((f) => set(`features.${f}`, "false")), ...set("mcp_servers.focus.url", gitAt(no)), ...set("mcp_servers.focus.default_tools_approval_mode", "approve"),
    ...(isWin ? set("windows.sandbox", own.sandbox ?? "unelevated") : []), ...(own.login ? set("cli_auth_credentials_store", own.login) : []),
    ...(t.model ? ["-m", t.model] : []), ...(t.effort ? set("model_reasoning_effort", t.effort) : [])];
  let last = "";
  return {
    args: ["exec", "--sandbox", "read-only", "-C", room(), ...(t.talk ? ["resume", ...common, t.talk] : common), "-"],
    input: t.talk ? t.text : `${t.rules}\n\n${t.text}`,
    hear: (j) => (j.type === "thread.started" ? { talk: j.thread_id }
      : j.type === "item.completed" && j.item?.type === "agent_message" ? { text: (last = String(j.item.text ?? "")) }
      : j.type === "turn.completed" ? { over: true, text: last }
      : j.type === "turn.failed" ? { over: true, why: String(j.error?.message ?? "?") }
      : j.type === "error" ? { hint: String(j.message ?? "") } : {}), // (it may be one it gets over by itself)
  };
}

/** The tools an adviser on Gemini may use, by their names: the rules below do not know the ones that ask the user, start helpers or set timers. */
const GEMINI_TOOLS = /^(read_(file|url\w*)|view_\w+|list_(dir|directory|files)|grep\w*|find_\w+|glob|search_\w+|fetch_url)$/;
/** The tool of Focus as the CLI calls it: by the plugin and the server it comes from. */
const GEMINI_GIT = { server: GEMINI_SERVER, tool: "git" };
const deny = (reason: string) => JSON.stringify({ decision: "deny", reason });
const pathsIn = (v: unknown): string[] => (typeof v === "string" ? (path.isAbsolute(v) || /^file:/i.test(v) ? [v] : []) : v && typeof v === "object" ? Object.values(v).flatMap(pathsIn) : []);
/** The answer to its hook before a tool: servers/toolAddress.ts, /expert?t=. (No answer: its rules decide alone.) What the hook refuses it goes on without; what only its rules refuse ends its turn, when there is
 *  nobody to ask: so the folders are looked at here too. */
export function expertHook(body: string, turn: string): string {
  let name = "", args: unknown;
  try {
    const j = JSON.parse(body);
    if (typeof j?.toolName === "string") return grokAnswer(j.toolName, j.toolInput, turn);
    ({ name = "", args } = j?.toolCall ?? {});
  } catch { /* no name: refused */ }
  const call = args as { ServerName?: string; ToolName?: string } | undefined;
  if (name === `mcp_${GEMINI_GIT.server}_${GEMINI_GIT.tool}` || (name === "call_mcp_tool" && call?.ServerName === GEMINI_GIT.server && call.ToolName === GEMINI_GIT.tool)) return "{}"; // (it looks at the folders itself)
  if (!GEMINI_TOOLS.test(String(name))) return deny(ONLY_READS);
  return reads(String(name), args, turn);
}
const ONLY_READS = "You advise here: you may read files, git with its tool, and the web, nothing else. Nobody can be asked. Go on without it.";
function within(paths: string[], turn: string): string {
  const dirs = turns.get(turn)?.reads ?? [], far = paths.find((p) => !dirs.some((d) => inFolder(realPath(d), realPath(p)))); // (a link in a folder that is open may lead out of it)
  return far ? deny(`${far} is outside of what you may read here: ${dirs.join(", ")}. Go on without it; if it matters, say in your answer that you have not seen it.`) : "{}";
}
const texts = (input: unknown) => Object.entries(input && typeof input === "object" ? input : {}).filter((x): x is [string, string] => typeof x[1] === "string");
const isPath = (k: string) => /(file|path|directory|dir|folder)$/i.test(k);
/** What a field named so holds is a path, from the folder it stands in when it is not a full one. */
const namedIn = (input: unknown) => texts(input).filter(([k]) => isPath(k)).map(([, v]) => (/^file:/i.test(v) ? v : path.resolve(room(), v.replace(/^~(?=[\\/]|$)/, () => os.homedir()))));
/** A pattern of names that leaves its folder. */
const leaves = (input: unknown) => texts(input).some(([k, v]) => !isPath(k) && /pattern|glob|include|filter/i.test(k) && /(^|[\\/])\.\.([\\/]|$)/.test(v));
/** Whether a tool that reads stays within the folders; what it looks for in the files is no path. */
function reads(name: string, input: unknown, turn: string): string {
  const own = /grep/.test(name) ? Object.fromEntries(Object.entries(input && typeof input === "object" ? input : {}).filter(([k]) => !/^(pattern|regex|query)$/i.test(k))) : input;
  return leaves(own) ? deny(ONLY_READS) : within([...namedIn(own), ...pathsIn(own)], turn);
}
/** What an adviser on Grok may use: its tools that read, those that look up others, git of Focus. */
const GROK_TOOLS = /^(read_file|list_dir|glob|grep|web_search|web_fetch|search_tool|use_tool|GetDynamicTools)$/;
/** The same for Grok, whose own rules do not hold its reading within folders: this hook alone does (without its answer no tool runs). */
function grokAnswer(name: string, input: unknown, turn: string): string {
  const inner = (input as { tool_name?: unknown })?.tool_name;
  if (name === "focus__git" || (name === "use_tool" && inner === "focus__git")) return "{}";
  if (!GROK_TOOLS.test(name) || name === "use_tool") return deny(ONLY_READS);
  if (!/^(read_file|list_dir|glob|grep)$/.test(name)) return "{}";
  return reads(name, input, turn);
}
/** Gemini (the Antigravity CLI). Its settings for this launch take the place of the user's: their modes and their lists of what is allowed and asked about do not count; deny goes before everything else. */
function gemini(t: Turn, tmp: string, no: string): Launch {
  const dir = path.join(tmp, ".agents", "plugins", "focus"), settings = path.join(tmp, "settings.json"), json = (f: string, v: unknown) => fs.writeFileSync(f, JSON.stringify(v, null, 2));
  turns.get(no)!.reads.push(tmp, room());
  fs.mkdirSync(dir, { recursive: true });
  json(path.join(dir, "plugin.json"), { name: "focus" });
  json(path.join(dir, "mcp_config.json"), { mcpServers: { focus: { url: gitAt(no) } } });
  json(path.join(dir, "hooks.json"), { focus: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: `curl -s -m 5 -X POST --data-binary @- "http://127.0.0.1:${statusPort}/expert?t=${no}"`, timeout: 10 }] }] } });
  json(settings, {
    agentMode: "", toolPermission: "request-review", allowNonWorkspaceAccess: false, trustedWorkspaces: [room(), tmp],
    permissions: { allow: ["read_url(*)", `mcp(${GEMINI_GIT.server}/${GEMINI_GIT.tool})`, ...t.dirs.map((d) => `read_file(${d})`)], ask: [], deny: ["write_file(*)", "command(*)", "execute_url(*)", "download_url(*)"] },
  });
  return {
    args: ["--input-format", "stream-json", "--output-format", "stream-json", "--no-server", "--disable-slash-commands", "--settings", settings, "--add-dir", tmp,
      ...(t.model ? ["--model", t.model] : []), ...(t.effort ? ["--effort", t.effort] : []), ...(t.talk ? ["--conversation", t.talk] : [])],
    input: `${JSON.stringify({ event: "user", message: { content: t.talk ? t.text : `${t.rules}\n\n${t.text}` } })}\n`,
    hear: (j) => (j.event === "init" ? { talk: j.conversation_id }
      : j.event === "result" ? { over: true, ...(j.result?.conversation_id ? { talk: j.result.conversation_id } : {}), ...(j.result?.status === "SUCCESS" ? { text: String(j.result.response ?? "") } : { why: String(j.result?.error || j.result?.status || "?") }) } : {}),
  };
}

/** Grok (Grok Build). It gets only its reading tools; the folders they may look into its hook holds (expertHook). What its run would have to ask about is not done. */
function grok(t: Turn, tmp: string, no: string): Launch {
  const told = path.join(tmp, "told.md");
  fs.writeFileSync(told, t.talk ? t.text : `${t.rules}\n\n${t.text}`);
  turns.get(no)!.reads.push(room());
  grokTools(room(), "http://127.0.0.1:${FOCUS_PORT}/expert-git?t=${FOCUS_TURN}");
  let last = "";
  return {
    args: ["--prompt-file", told, "--output-format", "streaming-json", "--permission-mode", "dontAsk", "--tools", "read_file,list_dir,grep,web_search,web_fetch", "--trust",
      "--plugin-dir", grokPlugin("expert", { PreToolUse: ["pre", 15] }, () => "expert?t=${FOCUS_TURN}", true), ...["MCPTool(focus__git)", "WebSearch", "WebFetch"].flatMap((x) => ["--allow", x]), "--deny", "Edit", "--deny", "Bash",
      "--no-subagents", "--no-memory", "--no-plan", ...(t.model ? ["--model", t.model] : []), ...(t.effort && t.effort !== "auto" ? ["--effort", t.effort] : []), ...(t.talk ? ["--resume", t.talk] : [])],
    input: "", env: { FOCUS_PORT: String(statusPort), FOCUS_TURN: no, GROK_SHARED_DAEMON: "0", GROK_DISABLE_AUTOUPDATER: "1", GROK_CLAUDE_MCPS_ENABLED: "0", GROK_CURSOR_MCPS_ENABLED: "0" },
    hear: (j) => (j.type === "text" ? { text: (last += String(j.data ?? "")) }
      : j.type === "tool_call" ? ((last = ""), {}) // (words on the way are not the answer)
      : j.type === "end" ? { over: true, talk: j.sessionId, ...(j.stopReason === "end_turn" ? { text: last } : { why: String(j.stopReason || "?") }) }
      : j.type === "error" ? { hint: String(j.message ?? "") } : {}),
  };
}

/** Started as it is; what npm put there on Windows is a .cmd, which only the command line starts. */
function start(exe: string, args: string[], env: Record<string, string>): ChildProcess {
  const how = { cwd: room(), env, windowsHide: true, detached: !isWin }; // (elsewhere it leads its group: killAll ends that)
  if (!isWin || !/\.(cmd|bat)$/i.test(exe)) return spawn(exe, args, how);
  if ([exe, ...args].some((a) => /["%\r\n]/.test(a))) throw new Error(`${path.basename(exe)}: " %`);
  return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `"${[exe, ...args].map((a) => `"${a}"`).join(" ")}"`], { ...how, windowsVerbatimArguments: true });
}

/** It has said its last word and does not end: so long it may still take. */
const LINGER_MS = 15_000;
const LOST = /no (conversation|session|rollout|thread)\b[^\n]*\bfound|(conversation|session|thread)\b[^\n]*\bnot found/i;
const brief = (s: string) => { const l = s.replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+/g, " ").trim(); return l.length > 300 ? `${l.slice(0, 299)}…` : l; };

export function think(t: Turn): Thinking {
  let stop = () => { /* not started */ };
  const done = new Promise<Said>((resolve) => {
    const exe = programOf(t.kind);
    if (!exe) { resolve({ why: tr("expertWhy.noProgram") }); return; }
    const no = String(++count);
    let tmp = "", p: ChildProcess | undefined, over = false, ends = false, finished = false, talk: string | undefined, text: string | undefined, why = "", hint = "", err = "", rest = "", linger: NodeJS.Timeout | undefined;
    const end = (said: Said) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      clearTimeout(linger);
      turns.delete(no);
      try { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* swept later with the other temporary folders */ }
      if ("why" in said) log(`expert, ${t.kind}: ${said.why}`);
      resolve(said);
    };
    const answer = (): Said => (finished && text?.trim() && !why ? // (a word on the way is not the answer)
      { text: text.trim(), talk } : lost(brief(why || hint || err.trim().split("\n").at(-1) || "") || tr("expertWhy.noAnswer")));
    const lost = (words: string): Said => ({ why: words, ...(t.talk && LOST.test(`${why}\n${hint}\n${err}`) ? { lost: true as const } : {}) });
    /** Everything it started goes with it; only then it is told of. */
    const kill = (said: () => Said) => { if (over || ends) return; ends = true; if (p?.pid) killAll(p.pid, () => end(said())); else end(said()); };
    const timer = setTimeout(() => kill(() => ({ why: tr("expertWhy.timeout", { min: Math.max(1, Math.round(t.ms / 60_000)) }) })), t.ms);
    stop = () => kill(() => ({ why: tr("expertWhy.byUser") }));
    try {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), "focus-"));
      turns.set(no, { dirs: t.dirs, reads: [...t.dirs] });
      const how = { claude, codex, gemini, grok }[t.kind](t, tmp, no);
      p = start(exe, how.args, { ...cliEnv({ kind: t.kind, sub: t.sub }), ...how.env });
      log(`expert, ${t.kind}${t.model ? ` ${t.model}` : ""}: ${t.talk ? `goes on with ${t.talk}` : "a new conversation"}, pid ${p.pid}`);
      const line = (s: string) => {
        let j: any;
        try { j = JSON.parse(s); } catch { return; }
        if (!j || typeof j !== "object") return;
        const h = how.hear(j);
        if (typeof h.talk === "string" && h.talk) talk = h.talk;
        if (h.text !== undefined) text = h.text;
        if (h.hint) hint = h.hint;
        if (h.over) { finished = true; why = h.why ?? ""; linger ??= setTimeout(() => kill(answer), LINGER_MS); }
      };
      p.on("error", (e) => { if (!ends) end({ why: brief(e.message) }); });
      p.on("close", () => { if (rest) line(rest); if (!ends) end(answer()); }); // after the last of its output
      p.stdin!.on("error", () => { /* it has left: "close" says so */ });
      p.stderr!.setEncoding("utf8").on("data", (d: string) => { err = (err + d).slice(-4000); });
      p.stdout!.setEncoding("utf8").on("data", (d: string) => { const all = (rest + d).split("\n"); rest = all.pop() ?? ""; all.forEach(line); });
      p.stdin!.end(how.input);
    } catch (e) { end({ why: brief(e instanceof Error ? e.message : String(e)) }); }
  });
  return { done, stop: () => stop() };
}
