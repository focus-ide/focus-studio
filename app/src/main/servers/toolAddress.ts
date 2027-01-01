// The AIs' fixed address: their hooks and MCP calls come here and go on to the server of the folder their tab looks at.
import * as http from "http";
import * as net from "net";
import * as path from "path";
import { inFolder, projectKey, realPath } from "../core/folders";
import { log } from "../core/log";
import { chatCall } from "../chat/chatCalls";
import { expertCall } from "../experts/expertCalls";
import { outsideRequest } from "../experts/outside";
import { gitRequest } from "../experts/readGit";
import { expertHook, openTo } from "../experts/turn";
import { flowCall } from "../flow/flowCalls";
import { templateCall } from "../tabs/templates";
import { toolCall } from "../tools/toolCalls";
import { sleep } from "../core/processes";
import { claudeHook } from "../members/claudeHooks";
import { takeStatusLine } from "../members/claudeStatusLine";
import { helperMoves } from "../members/codexSessions";
import { geminiHook, takeGeminiLine } from "../members/geminiState";
import { grokHook } from "../members/grokState";
import { tellPlace } from "../tabs/tabPlace";
import { aiOf, homeOf, type Member, projectDirs, type Tab, tabs } from "../tabs/tabs";
import { acquireServer, type Server, servers } from "./servers";

export let statusPort = 0;

/**
 * An AI is started once, with this address in its settings: whatever folder the tab's tools look at now, its calls find
 * the server of that folder. /mcp - the 'focus' tools (the tab in the X-Focus-Tab header); /hook?tab=&m=&e= - the hooks of
 * Claude, Gemini and Grok (JSON in, the answer back); /chat?tab= - the chat's and the workflow's calls, from the tab's server; /line?tab=&m= - their status line (its JSON; the empty answer leaves their own empty); /expert?t= - the hook of a Gemini or a Grok that advises; /expert-git?t= - the one tool of those who advise; /experts - an AI outside of Focus that asks them (its own key).
 */
/** A call by a program of this computer to this very address. A web page always names its origin, and one that made its own
 *  name point here (DNS rebinding) comes with that name as the host. */
const ownCall = (req: http.IncomingMessage, port: number) =>
  req.headers.origin === undefined && [`127.0.0.1:${port}`, `localhost:${port}`].includes(String(req.headers.host ?? "").toLowerCase());

export function startStatusServer(): Promise<void> {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      if (!ownCall(req, statusPort)) { res.writeHead(403).end(); return; }
      const u = new URL(req.url ?? "/", "http://x");
      if (u.pathname === "/mcp") { void proxyMcp(req, res).catch((e) => { log(`mcp proxy: ${e}`); if (!res.headersSent) res.writeHead(502).end(); else res.destroy(); }); return; }
      if (u.pathname === "/experts") { outsideRequest(req, res); return; }
      if (u.pathname === "/expert-git") { gitRequest(req, res, openTo(u.searchParams.get("t") ?? "")); return; }
      const m = aiOf(u.searchParams.get("tab") ?? "", u.searchParams.get("m") ?? "");
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        if (u.pathname === "/chat") {
          const id = u.searchParams.get("tab") ?? "";
          void (async () => { const msg = JSON.parse(body), a = String(msg?.action); return a.startsWith("workflow_") ? flowCall(id, msg) : a.startsWith("template_") ? templateCall(id, msg) : /^(tool|microskill)_/.test(a) ? toolCall(id, msg) : a.startsWith("expert_") ? expertCall(id, msg) : chatCall(id, msg); })()
            .catch((e) => { log(`chat call: ${e}`); return `Focus failed: ${e instanceof Error ? e.message : e}`; })
            .then((text) => res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end(text));
          return;
        }
        if (u.pathname === "/expert") { res.writeHead(200, { "Content-Type": "application/json" }).end(expertHook(body, u.searchParams.get("t") ?? "")); return; } // (an adviser is no AI of a tab)
        if (!m || (u.pathname !== "/line" && u.pathname !== "/hook")) { res.writeHead(204).end(); return; }
        if (u.pathname === "/line") { res.writeHead(204).end(); (m.kind === "gemini" ? takeGeminiLine : takeStatusLine)(m, body); return; }
        (m.kind === "gemini" ? geminiHook : m.kind === "grok" ? grokHook : claudeHook)(m, u.searchParams.get("e") ?? "", body).then((answer) => {
          if (answer) res.writeHead(200, { "Content-Type": "application/json" }).end(answer); else res.writeHead(204).end();
        }).catch((e) => { log(`hook: ${e}`); if (!res.headersSent) res.writeHead(204).end(); });
      });
    });
    srv.on("error", (err) => { log(`status channel: ${err}`); resolve(); });
    srv.listen(0, "127.0.0.1", () => { statusPort = (srv.address() as net.AddressInfo).port; log(`status channel on ${statusPort}`); resolve(); });
  });
}

const reviving = new Map<string, Promise<void>>();
/** The server of the folder the tab looks at now: waited for while the tab comes up, started again if it died. */
export async function serverOf(tab: Tab): Promise<Server | undefined> {
  const end = Date.now() + 120_000;
  while (tab.starting && tabs.has(tab.id) && Date.now() < end) await sleep(150);
  if (!tabs.has(tab.id)) return undefined;
  const key = projectKey(tab.project), here = servers.get(key);
  if (here) { try { await here.ready; } catch { return undefined; } return here; }
  let job = reviving.get(key);
  if (!job) reviving.set(key, job = (async () => {
    const s = await acquireServer(tab.project);
    const all = [...tabs.values()].filter((t) => projectKey(t.project) === key && !t.starting);
    s.users = Math.max(1, all.length);
    for (const t of all) { t.port = s.port; t.serverError = undefined; tellPlace(t); }
    log(`server started again: ${tab.project}`);
  })().catch((e) => log(`server not started again: ${e}`)).finally(() => reviving.delete(key)));
  await job;
  return servers.get(projectKey(tab.project));
}

/** One request of an AI's MCP client, passed on as it is; the server it went to lives until it is answered. A call by one of
 *  its helpers is marked so (X-Focus-Helper): the chat is their AI's, its news does not end in a helper's talk. */
async function proxyMcp(req: http.IncomingMessage, res: http.ServerResponse) {
  const tab = tabs.get(String(req.headers["x-focus-tab"] ?? ""));
  const s = tab && (await serverOf(tab));
  if (!s) { req.resume(); res.writeHead(503, { "Content-Type": "text/plain" }).end("The Focus tab is closed or its server did not start."); return; }
  s.flying++;
  let open = true;
  const over = () => { if (open) { open = false; s.flying--; } };
  const chunks: Buffer[] = [];
  try { for await (const c of req) chunks.push(c as Buffer); } catch (e) { over(); throw e; }
  const body = Buffer.concat(chunks), agent = String(req.headers["x-focus-agent"] ?? ""), head = body.toString("latin1", 0, 8000);
  const m = aiOf(tab.id, agent), calls = m?.subCalls, meta = calls?.size || m?.kind === "gemini" ? body.toString("latin1") : "";
  const call = calls?.size ? /"claudecode\/toolUseId"\s*:\s*"([^"]+)"/.exec(meta)?.[1] : undefined;
  // Gemini names the conversation of the call and the one it was begun in: a helper's differ
  const conv = (k: string) => new RegExp(`"antigravity\\.google/${k}"\\s*:\\s*"([^"]+)"`).exec(meta)?.[1];
  // Grok says nothing of it: its hook for that very call has come just before
  const named = m?.kind === "grok" && m.ownCalls?.size && /"method"\s*:\s*"tools\/call"/.test(head) ? `focus__${/"name"\s*:\s*"(\w+)"/.exec(head)?.[1]}` : undefined;
  const moves = /"name"\s*:\s*"(open_branch|use_project|jump_here|review_branch)"/.test(head);
  const helper = m?.kind === "gemini" ? conv("root_conversation_id") !== conv("conversation_id") : m?.kind === "codex" ? moves && (await helperMoves(m)) : named ? !![...m!.ownCalls!.values()].reverse().find((x) => x.name === named)?.child : !!call && calls!.has(call);
  if (moves) { tab.byHelper ??= new Set(); if (helper) tab.byHelper.add(agent); else tab.byHelper.delete(agent); }
  delete req.headers["x-focus-worker"];
  // x-focus-home: the tab's own folder - canvas_draw takes the window's picture only from there; x-focus-chat: where the server asks for
  // the chat; x-focus-worker: a participant of the tab's workflow, which has a few tools ("experts": theirs too) and no part in the chat
  const headers: http.OutgoingHttpHeaders = { ...req.headers, host: `127.0.0.1:${s.port}`, "x-focus-home": encodeURIComponent(tab.home),
    "x-focus-chat": `http://127.0.0.1:${statusPort}/chat?tab=${encodeURIComponent(tab.id)}`, ...(helper ? { "x-focus-helper": "1" } : {}), ...(m?.worker ? { "x-focus-worker": m.worker.asks ? "experts" : "1" } : {}) };
  if (body.length) { delete headers["transfer-encoding"]; headers["content-length"] = body.length; }
  const out = http.request({ host: "127.0.0.1", port: s.port, method: req.method, path: req.url, headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  out.on("error", (e) => { over(); if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain" }).end(String(e.message)); else res.destroy(); });
  res.on("close", () => { over(); out.destroy(); if (m && /"method"\s*:\s*"tools\/list"/.test(head)) m.toolsAt = Date.now(); });
  out.end(body);
}

/**
 * Claude is started in the tab's own folder and told of no other (each one named at the start would be one more question of
 * trust). In the folder the tab looks at it is let do what it may in its own - read, and edit only when the person's
 * permission mode accepts edits by itself. A tab in a copy only reads the project's main folder: another branch is there.
 * "" = Claude decides as usual (its own rules, the question to the person).
 */
export function folderAccess(m: Member, j: any): string {
  const tool = String(j?.tool_name ?? ""), edit = /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool);
  if (!edit && !/^(Read|Glob|Grep)$/.test(tool)) return "";
  const raw = String(j?.tool_input?.file_path ?? j?.tool_input?.notebook_path ?? j?.tool_input?.path ?? "");
  const abs = path.resolve(typeof j?.cwd === "string" ? j.cwd : homeOf(m), raw || ".");
  if (inFolder(homeOf(m), abs)) return "";
  const [project, repo] = projectDirs(m), copy = m.tab.thin; // (a participant works in the project of its run and has no other)
  const at = [project, edit && copy ? undefined : repo].find((d) => !!d && inFolder(d, abs));
  if (!at || !inFolder(realPath(at), realPath(abs))) return "";
  // folders and files with a dot (.git, .claude, .vscode...) stay the person's to allow, as in Claude's own folder
  if (edit && (j?.permission_mode !== "acceptEdits" || path.relative(at, abs).split(path.sep).some((s) => s.startsWith(".")))) return "";
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow",
    permissionDecisionReason: "The folder this Focus tab works in." } });
}

/** An edit (or, in a thin copy, a read) of a file in the tab's folder, passed on to that folder's server: the change map,
 *  and an asset checked out before Claude opens it. Files elsewhere are not its business. */
export async function hookToServer(tab: Tab, phase: "pre" | "post", j: any, body: string, spent = 0) {
  const tool = String(j?.tool_name ?? "");
  if (!/^(Edit|Write|MultiEdit)$/.test(tool) && !(phase === "pre" && tool === "Read" && tab.thin)) return;
  const file = String(j?.tool_input?.file_path ?? "");
  if (!file || !inFolder(tab.project, path.resolve(typeof j?.cwd === "string" ? j.cwd : tab.home, file))) return;
  const s = servers.get(projectKey(tab.project));
  if (!s) return;
  s.flying++;
  try {
    await fetch(`http://127.0.0.1:${s.port}/hook/${phase}?tab=${encodeURIComponent(tab.id)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(phase === "pre" ? Math.max(2000, 50_000 - spent) : 9000),
    });
  } catch (e) { log(`hook ${phase}: ${e}`); } finally { s.flying--; }
}
