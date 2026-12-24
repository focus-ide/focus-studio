// Focus's own failures: caught, cleaned like a problem report and sent on their own (Settings -> General, on by default);
// a start also looks whether the previous run ended without a normal exit.
import { app, BrowserWindow, ipcMain } from "electron";
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import { readTabState } from "../chat/chatState";
import { argValue, screenshotPath } from "../core/env";
import { log, logFile, T0 } from "../core/log";
import { appRoot, serverDir } from "../core/paths";
import { loadSettings, saveSettings } from "../core/settings";
import { claudeVersion } from "../members/claudeStatusLine";
import type { Place } from "../tabs/tabs";
import { loadState } from "../window/windowState";
import { cleanReport, escRx, installId, postReport, reportUrl } from "./problemReports";

// Only what Focus itself does wrong goes: the error, its call stack and the versions; after a run that ended without a
// normal exit the error lines of Focus's own log - never screenshots, memory dumps or what a page wrote. The text passes the same cleaner as the reports above; the frames keep only paths inside the app.

const crashOn = () => loadSettings().crashReports !== false;
const crashFile = () => path.join(app.getPath("userData"), "crash-reports.json");
/** Present while Focus runs: found at a start = the previous run ended without a normal quit. */
const runMarker = () => path.join(app.getPath("userData"), "running.json");
interface CrashState { version?: string; sigs?: string[]; day?: string; count?: number; queue?: { text: string; at: number }[] }
const CRASHES_PER_DAY = 5, CRASH_QUEUE = 10;
const crashSeen = new Set<string>(); // this run: a repeated error stops here, before any work
/** A start that failed quits at once, before a report could go: the marker stays and the next start reports it. */
let keepRunMarker = false;
let crashCaptures = 0, crashDepth = 0, crashFlushing = false;

function loadCrashState(): CrashState {
  try { return JSON.parse(fs.readFileSync(crashFile(), "utf8")) as CrashState; } catch { return {}; }
}
function saveCrashState(s: CrashState) {
  try { fs.writeFileSync(crashFile(), JSON.stringify(s)); } catch { /* next time */ }
}

/** Paths of Focus's own files become "<app>/…" (public code, they say where it broke) and are kept from the cleaner,
 *  which would cut them; returns the text with placeholders and a function that puts the app paths back. */
function protectAppPaths(text: string): { text: string; restore: (s: string) => string } {
  const kept: string[] = [];
  let s = text;
  const roots = [...new Set([app.getAppPath(), appRoot, process.resourcesPath, serverDir()])]
    .filter((r) => r && r.length > 3).sort((a, b) => b.length - a.length);
  const keep = (rest: string) => { kept.push(`<app>${rest.replace(/\\/g, "/")}`); return `\u0001${kept.length - 1}\u0001`; };
  for (const r of roots) {
    const fwd = r.replace(/\\/g, "/");
    for (const v of [pathToFileURL(r).href, `file:///${fwd}`, r, fwd])
      s = s.replace(new RegExp(`${escRx(v)}((?:[\\\\/][\\w.@-]+)*)`, "gi"), (_m, rest: string) => keep(rest));
  }
  // .NET frames carry the build machine's source paths: from the server folder on
  s = s.replace(/(\bin )\S[^\r\n]*?[\\/]server((?:[\\/][\w.-]+)+\.cs)(?=:line \d)/g, (_m, pre: string, rest: string) => pre + keep(`/server${rest}`));
  s = s.replace(/\bnode:[\w/]+/g, (m) => { kept.push(m); return `\u0001${kept.length - 1}\u0001`; });
  return { text: s, restore: (t) => t.replace(/\u0001(\d+)\u0001/g, (_m, i: string) => kept[Number(i)] ?? "") };
}

/** Words of the last session's tabs and recent folders: a crash at a start (no tabs yet) may name them in the log. */
function savedWords(): string[] {
  const st = loadState(), out: string[] = [];
  for (const t of st?.tabs ?? []) {
    const p: Partial<Place> = (t.home ? readTabState(t.home)?.place : t) ?? {};
    out.push(t.title ?? "", t.topic ?? "", path.basename(p.project ?? ""), path.basename(p.repo ?? ""), p.branch ?? "", p.parent ?? "", p.reviewBranch ?? "");
  }
  for (const p of st?.recent ?? []) out.push(path.basename(p));
  return out.filter(Boolean);
}

/** Focus crashed somewhere: a report is cleaned, queued in userData and sent - no window, only a line in focus.log.
 *  Never throws: it runs inside the error handlers themselves. */
function reportCrash(part: string, reason: string, message: string, stack: string, extra = "") {
  try {
    if (crashDepth > 0 || crashCaptures >= 20) return; // a failure of the reporter itself, or a storm: stop here
    crashDepth++;
    try {
      // the signature: the message without its numbers and the top frames with app paths (the same on every computer)
      const frames = stack.split(/\r?\n/).filter((l) => /^\s*at\s/.test(l)).slice(0, 4).map((l) => { const p = protectAppPaths(l.trim()); return p.restore(p.text); });
      const sig = crypto.createHash("sha256").update([part, message.replace(/\d+/g, "#").slice(0, 300), ...frames].join("\n")).digest("hex").slice(0, 20);
      if (crashSeen.has(sig)) return;
      crashSeen.add(sig);
      crashCaptures++;
      log(`crash (${part}, ${reason}): ${message.slice(0, 300)}`);
      if (!crashOn()) { log("crash report: not sent (turned off in the settings)"); return; }
      if (!reportUrl()) return; // a development build: nowhere to send
      const st = loadCrashState(), today = new Date().toISOString().slice(0, 10);
      if (st.version !== app.getVersion()) { st.version = app.getVersion(); st.sigs = []; }
      if (st.day !== today) { st.day = today; st.count = 0; }
      if (st.sigs?.includes(sig)) { log("crash report: this crash was sent before for this version"); return; }
      if ((st.count ?? 0) >= CRASHES_PER_DAY) { log(`crash report: not sent (${CRASHES_PER_DAY} today already)`); return; }
      st.sigs = [...(st.sigs ?? []), sig].slice(-200);
      st.count = (st.count ?? 0) + 1;
      saveCrashState(st);
      const up = Math.round(process.uptime());
      const raw = [
        `Focus crash: ${part} (${reason})`,
        `Focus ${app.getVersion()}, Electron ${process.versions.electron}, Chromium ${process.versions.chrome}, Node ${process.versions.node}, ` +
          `${process.platform} ${os.release()} ${process.arch}, up ${Math.floor(up / 3600)} h ${Math.floor((up % 3600) / 60)} min ${up % 60} s`,
        // a JS stack starts with its message already
        "", ...(stack.startsWith(message) ? [] : [message.slice(0, 2000), ""]), ...(stack ? [stack.slice(0, 8000)] : []),
        ...(extra ? ["", extra.slice(0, 8000)] : []),
      ].join("\n");
      void (async () => {
        try {
          const p = protectAppPaths(raw);
          const text = p.restore((await cleanReport(p.text, part === "previous run" ? savedWords() : [])).text).slice(0, 18_000);
          const s2 = loadCrashState();
          s2.queue = [...(s2.queue ?? []), { text, at: Date.now() }].slice(-CRASH_QUEUE);
          saveCrashState(s2);
          await flushCrashes();
        } catch (e) { log(`crash report: not prepared (${e instanceof Error ? e.message : e})`); }
      })();
    } finally { crashDepth--; }
  } catch { /* the reporter must never add a failure of its own */ }
}

/** Send what waits in the queue (also after a start: an offline crash goes next time); a week old is dropped. */
async function flushCrashes() {
  const url = reportUrl();
  if (crashFlushing || !url || !crashOn()) return;
  crashFlushing = true;
  try {
    for (;;) {
      const st = loadCrashState();
      st.queue = (st.queue ?? []).filter((q) => Date.now() - q.at < 7 * 86_400_000);
      const next = st.queue[0];
      if (!next) { saveCrashState(st); return; }
      if (!crashOn()) { log("crash report: switched off, the rest is not sent"); return; } // asked before each one
      const body = Buffer.from(JSON.stringify({
        v: 1, install: installId(), kind: "crash", focus: app.getVersion(), claude: claudeVersion.slice(0, 64),
        os: `${process.platform} ${os.release()}`.slice(0, 64), text: next.text,
      }));
      let res: { ok: boolean; status: number; id: string };
      try { res = await postReport(url, body); } catch (e) {
        log(`crash report: not sent, kept for the next start (${e instanceof Error ? e.message : e})`);
        return;
      }
      // refused as it is (400, 413): it would be refused again; anything else (busy, full, nobody at the address) goes next time
      if (!res.ok && res.status !== 400 && res.status !== 413) { log(`crash report: not sent (${res.status}), kept for the next start`); return; }
      log(res.ok ? `crash report sent: ${res.id}` : `crash report: refused by the server (${res.status}), dropped`);
      const now = loadCrashState();
      now.queue = (now.queue ?? []).filter((q) => q.at !== next.at || q.text !== next.text);
      saveCrashState(now);
    }
  } catch (e) {
    log(`crash report: ${e instanceof Error ? e.message : e}`);
  } finally { crashFlushing = false; }
}

const errText = (e: unknown) => (e instanceof Error ? { message: `${e.name}: ${e.message}`, stack: e.stack ?? "" } : { message: String(e), stack: "" });

/** The run's marker stays although Focus exits: the next start reports a run that did not end well. */
export function keepMarker() { keepRunMarker = true; }

let rejectionsLogged = 0;
export function watchUncaughtErrors() {
  // Main process errors: caught as early as the module loads.
  process.on("uncaughtException", (e) => {
    try { log(`uncaught exception: ${e instanceof Error ? e.stack ?? e.message : e}`); } catch { /* ignore */ }
    const x = errText(e);
    reportCrash("main process", "uncaught exception", x.message, x.stack);
  });
  process.on("unhandledRejection", (r) => {
    try { if (++rejectionsLogged <= 50) log(`unhandled rejection: ${r instanceof Error ? r.stack ?? r.message : r}`); } catch { /* ignore */ }
    // only real errors with a call stack: a rejected plain value says nothing about where it went wrong
    if (r instanceof Error && r.stack) reportCrash("main process", "unhandled rejection", `${r.name}: ${r.message}`, r.stack);
  });
}

/** The project's C# server ended while its tab still used it: the exit code and the last lines of its stderr. */
export function crashServer(code: number | null, signal: string | null, errTail: string[]) {
  const head = errTail.find((l) => /exception|error|fatal/i.test(l)) ?? `exit code ${code}`;
  reportCrash("server", signal ? `ended by ${signal}` : `exit code ${code}`, head.trim(), errTail.filter((l) => /^\s+at\s/.test(l)).join("\n"),
    `Last lines of its stderr:\n${errTail.join("\n")}`);
}

/** The previous run left its marker (no normal quit): one report with the error lines of its end of focus.log. */
function checkPreviousRun() {
  let prev: { started?: string; version?: string; pid?: number } | undefined;
  try { prev = JSON.parse(fs.readFileSync(runMarker(), "utf8")); } catch { /* quit normally, or the first start */ }
  try {
    fs.writeFileSync(runMarker(), JSON.stringify({ started: new Date(T0).toISOString(), version: app.getVersion(), pid: process.pid }));
  } catch { /* no marker: no report next time */ }
  if (!prev?.started) return;
  // its process still alive: another Focus is running, not a crash
  try { if (prev.pid && prev.pid !== process.pid) { process.kill(prev.pid, 0); return; } } catch { /* gone: it did end */ }
  try {
    const file = logFile ?? path.join(app.getPath("userData"), "focus.log");
    const fd = fs.openSync(file, "r"), size = fs.fstatSync(fd).size, len = Math.min(size, 512 * 1024), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    const from = prev.started, to = new Date(T0).toISOString();
    // the previous run's lines: from its start to this one (a line without a time belongs to the one above it)
    const lines: string[] = [];
    let inRun = false, last = "";
    for (const l of buf.toString("utf8").split(/\r?\n/)) {
      const ts = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) /.exec(l)?.[1];
      if (ts) { inRun = ts >= from && ts < to; if (inRun) last = ts; }
      if (inRun) lines.push(l);
    }
    // (a page's console lines are not Focus's words: they may be the person's own page)
    const errs = lines.filter((l) => /error|exception|fatal|failed|crash|rejection|^\s+at\s/i.test(l) && !/^\S+ renderer: /.test(l)).slice(-40);
    const ran = last ? Math.round((Date.parse(last) - Date.parse(from)) / 60_000) : 0;
    reportCrash("previous run", "ended without a normal exit", `The previous run (Focus ${prev.version ?? "?"}, about ${ran} min) ended without a normal exit`,
      "", errs.length ? `Error lines of its log:\n${errs.join("\n")}` : "No error lines in its log.");
  } catch { /* no log: nothing to tell */ }
}

/** Crash watching of the window and Chromium's processes, and the start's checks (called once the window exists). */
export function initCrashReports(w: BrowserWindow) {
  try {
    ipcMain.handle("crash-reports-get", () => crashOn());
    ipcMain.handle("crash-reports-set", (_e, on: boolean) => { saveSettings({ crashReports: !!on }); if (on) void flushCrashes(); });
    if (screenshotPath || argValue("--selftest-repos")) return; // test runs report nothing
    checkPreviousRun();
    // a normal end, Windows shutting down included: no marker, no report next time
    const unmark = () => { try { if (!keepRunMarker) fs.rmSync(runMarker(), { force: true }); } catch { /* ignore */ } };
    app.on("quit", unmark);
    w.on("session-end", unmark);
    const bad = new Set(["crashed", "oom", "abnormal-exit", "launch-failed", "integrity-failure"]);
    // the main window only: the result's hidden copies are the AIs' pages, not Focus
    w.webContents.on("render-process-gone", (_e, d) => {
      if (bad.has(d.reason)) reportCrash("window", `render process ${d.reason}`, `The window's page process is gone: ${d.reason}, exit code ${d.exitCode}`, "");
    });
    app.on("child-process-gone", (_e, d) => {
      if (bad.has(d.reason)) reportCrash(d.type === "GPU" ? "gpu" : `${d.type} process`, d.reason,
        `${d.type} process${d.serviceName ? ` ${d.serviceName}` : ""}${d.name ? ` (${d.name})` : ""} is gone: ${d.reason}, exit code ${d.exitCode}`, "");
    });
    ipcMain.on("renderer-crash", (e, x: { message?: unknown; stack?: unknown; how?: unknown }) => {
      if (e.sender !== w.webContents || !x) return;
      const message = String(x.message ?? "").slice(0, 2000);
      if (/^ResizeObserver loop/.test(message) || message === "Script error.") return; // harmless, or nothing to go by
      reportCrash("window", String(x.how ?? "error").slice(0, 40), message, String(x.stack ?? "").slice(0, 8000));
    });
    setTimeout(() => void flushCrashes(), 20_000); // what an earlier run could not send, once the start has settled
  } catch (e) { log(`crash reports: ${e}`); }
}
