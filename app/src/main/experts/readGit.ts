// git for the AIs of an expert, to look only. They have no command line: they name a command of the list below and its arguments, and Focus starts git itself, in a repository that the folders opened to them belong
// to. Nothing that writes, fetches or starts another program gets through. They reach it as a tool of a small MCP server (servers/toolAddress.ts, /expert-git?t=<turn>), which is there while their turn lasts.
import type * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { inFolder, isWide, projectKey, realPath } from "../core/folders";
import { log } from "../core/log";
import { runGit } from "../git/gitExe";

/** PATCH: they show differences. The programs a repository's settings may name for showing a file are left out, see below. (branch, tag, stash, remote and config can write as well: for-each-ref and log -g show what they hold.) */
const PATCH = ["log", "show", "diff", "diff-tree"], LOOKS = [...PATCH, "blame", "grep", "status", "ls-files", "ls-tree", "cat-file", "merge-base", "rev-parse", "rev-list", "name-rev", "describe", "shortlog", "for-each-ref", "show-ref"];
/** Options that write a file, read one from anywhere, or start a program. git takes them shortened too, so what one of them begins with is refused - but for the options that are called just so. */
const NOT = ["output", "output-directory", "ext-diff", "textconv", "filters", "no-index", "open-files-in-pager", "file", "contents", "ignore-revs-file", "exclude-from", "show-signature"], FINE = ["text", "exclude", "ignore-rev"];
/** ... and the short ones, by themselves or among others (-nO). */
const notShort = (cmd: string, a: string): boolean =>
  cmd === "grep" ? !/^-(e|[ABCm]\d)/.test(a) && /[fO]/.test(a) : cmd === "blame" ? !/^-L/.test(a) && /[SO]/.test(a) : cmd === "ls-files" ? /X/.test(a) : (PATCH.includes(cmd) || cmd === "shortlog") && !/^-[SGLI]/.test(a) && /O/.test(a);
const MOST = 40_000, MS = 45_000;

/** Why these arguments are not run; "": they are. */
export function gitRefuses([cmd = "", ...args]: string[]): string {
  if (!LOOKS.includes(cmd)) return `git ${cmd} is not among what you may run: ${LOOKS.join(", ")}. (Branches and tags: for-each-ref; the stash: log -g stash. Nothing is fetched or changed.)`;
  const end = args.indexOf("--"), before = end < 0 ? args : args.slice(0, end);
  for (const a of before) {
    const long = /^--([^=]+)/.exec(a)?.[1];
    if (long ? !FINE.includes(long) && NOT.some((n) => n.startsWith(long)) : /^-[^-]/.test(a) && notShort(cmd, a)) return `The option ${a} is not open to you: it writes, starts a program or reads a file from anywhere.`;
  }
  // with a path outside of the repository "git diff" compares any two files of the computer
  const far = cmd === "diff" && args.find((a, i) => (!a.startsWith("-") || (end >= 0 && i > end)) && (path.isAbsolute(a) || /^[a-z]:/i.test(a) || a.split(/[\\/]/).includes("..")));
  return far ? `${far}: paths are relative to the root of the repository and stay within it.` : "";
}

const key = (p: string) => projectKey(realPath(p));
async function rootOf(dir: string): Promise<string | undefined> {
  try { if (!fs.statSync(dir).isDirectory()) dir = path.dirname(dir); } catch { return undefined; }
  const r = await runGit<string>(["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", timeout: MS });
  return r.err || !r.out.trim() ? undefined : path.resolve(r.out.trim());
}
/** The root of the repository that is meant, or why there is none. dirs: what is open to them; the repository one of those lies in is, too. */
async function repository(folder: string, dirs: string[]): Promise<{ root: string } | string> {
  const own = [...new Map((await Promise.all(dirs.map(rootOf))).filter((r) => r !== undefined).map((r) => [key(r), r])).values()].filter((r) => !isWide(r));
  const which = own.length ? `Repositories open to you: ${own.join(", ")}` : `None of the folders open to you lies in a repository: ${dirs.join(", ") || "there are none"}`;
  if (!folder) return own.length === 1 ? { root: own[0] } : `Name the folder of the repository. ${which}.`;
  const root = path.isAbsolute(folder) ? await rootOf(folder) : undefined;
  if (!root) return `${folder} is not a folder within a repository (its full path is needed). ${which}.`;
  if (!own.some((r) => key(r) === key(root)) && (isWide(root) || !dirs.some((d) => inFolder(key(d), key(root))))) return `${root} is not open to you. ${which}. If it matters, say in your answer that you have not seen it.`;
  return { root };
}

/** One command, its output from a character on. */
export async function readGit(dirs: string[], a: { folder?: unknown; args?: unknown; from?: unknown }): Promise<string> {
  const args = Array.isArray(a.args) ? a.args.map(String) : [], from = Math.max(0, Math.floor(Number(a.from) || 0));
  if (args[0] === "git") args.shift();
  const no = args.length ? gitRefuses(args) : 'args is a list: ["log", "--oneline", "-20"].';
  if (no) return no;
  const at = await repository(typeof a.folder === "string" ? a.folder : "", dirs);
  if (typeof at === "string") return at;
  const [cmd, ...rest] = args;
  const { err, out, errOut } = await runGit<string>(["--no-pager", "-c", "core.quotepath=false", "-c", "core.longpaths=true", "-c", "core.fsmonitor=false", "-c", "log.showSignature=false", cmd, ...(PATCH.includes(cmd) ? ["--no-ext-diff"] : []), ...([...PATCH, "blame", "grep"].includes(cmd) ? ["--no-textconv"] : []), ...rest],
    { cwd: at.root, encoding: "utf8", timeout: MS, maxBuffer: 64 * 1024 * 1024, input: "", env: { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1", GIT_LFS_SKIP_SMUDGE: undefined } });
  if (err?.killed && String(err.code) !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return `It took longer than ${MS / 1000} seconds and was stopped. Narrow it down: fewer commits, or paths after "--".`;
  if (out.includes("\0") && !rest.includes("-z")) return `That is no text (${out.length} characters with zeros in it).`;
  const part = out.slice(from, from + MOST), left = out.length - from - part.length;
  return [part.trimEnd() || (from ? "Nothing more." : "(no output)"), ...(left > 0 ? [`[characters ${from} to ${from + part.length} of ${out.length}. Go on with from: ${from + part.length}, or narrow it down: --stat first, then paths after "--".]`] : []),
    ...(err ? [`[git ended with ${err.code}${errOut.trim() ? `: ${errOut.trim().slice(0, 2000)}` : ""}]`] : [])].join("\n");
}

const TOOL = {
  name: "git",
  description: `Look into a git repository of the folders open to you: ${LOOKS.join(", ")}. Nothing is changed or fetched. A long output comes in parts. To judge a branch: merge-base of it and the main one, then diff --stat and diff from there.`,
  inputSchema: {
    type: "object", required: ["args"], additionalProperties: false,
    properties: {
      args: { type: "array", items: { type: "string" }, description: 'The command and its arguments, each by itself, without "git" and without quotes for a shell: ["diff", "--stat", "abc123", "def456", "--", "src"]. Paths are relative to the root of the repository.' },
      folder: { type: "string", description: "The full path of a folder in the repository; may be left out when only one repository is open to you." },
      from: { type: "integer", description: "Go on with a long output from this character." },
    },
  },
  annotations: { title: "git, to look only", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

/** A message of an MCP client. dirs: what the turn it belongs to may see; undefined: that turn is over. Nothing comes back for what asks for no answer. */
export async function gitServer(msg: any, dirs: string[] | undefined): Promise<object | undefined> {
  if (msg?.id === undefined || msg.id === null) return undefined;
  const answer = (result: object) => ({ jsonrpc: "2.0", id: msg.id, result }), fault = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id, error: { code, message } });
  if (!dirs) return fault(-32000, "This turn is over.");
  if (msg.method === "initialize") return answer({ protocolVersion: String(msg.params?.protocolVersion ?? "2025-06-18"), capabilities: { tools: {} }, serverInfo: { name: "focus", version: "1" } });
  if (msg.method === "ping") return answer({});
  if (msg.method === "tools/list") return answer({ tools: [TOOL] });
  if (msg.method !== "tools/call") return fault(-32601, `There is no ${msg.method} here.`);
  if (msg.params?.name !== TOOL.name) return fault(-32602, `There is one tool here: ${TOOL.name}.`);
  const text = await readGit(dirs, msg.params.arguments ?? {}).catch((e) => { log(`expert, git: ${e}`); return `It did not work: ${e instanceof Error ? e.message : e}`; });
  return answer({ content: [{ type: "text", text }] });
}
/** ... as it comes over HTTP: every message gets its answer at once, there is no stream to listen to. */
export function gitRequest(req: http.IncomingMessage, res: http.ServerResponse, dirs: string[] | undefined): void {
  if (req.method !== "POST") { req.resume(); res.writeHead(405, { Allow: "POST" }).end(); return; }
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => void (async () => {
    const back = await gitServer(JSON.parse(Buffer.concat(chunks).toString("utf8")), dirs);
    if (back) res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(back)); else res.writeHead(202).end();
  })().catch((e) => { log(`expert, git: ${e}`); if (!res.headersSent) res.writeHead(400).end(); }));
}
