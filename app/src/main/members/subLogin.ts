// Settings -> AI subscriptions: signing in to one more, whose login it is, a name and an icon for it, deleting it. The sign-in is
// the AI's program's own: it opens the page in the browser, the person signs in there, and it keeps the login in the
// subscription's folder. Focus sees neither the password nor the login.
import { execFile, spawn } from "child_process";
import * as crypto from "crypto";
import { ipcMain, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { IPty } from "@lydell/node-pty";
import type { SubInfo, SubLogin, SubStatus } from "../../tabTypes";
import { win } from "../core/appState";
import { log } from "../core/log";
import { commonBinDirs, findExecutable, killTree } from "../core/processes";
import { tr } from "../core/strings";
import { waitGone } from "../git/branchCopies";
import { memberOf, tabs } from "../tabs/tabs";
import { syncGuideSkill } from "../window/guide";
import { findCodex } from "./codexProgram";
import { dropLimits } from "./limits";
import { memberRemove, stopMember } from "./memberLifecycle";
import { cliEnv } from "./startCommon";
import { forgetSub, hasSubs, isSubId, putSub, subDir, type SubKind, subOf, subs } from "./subscriptions";
import { firstRunDone } from "./trust";

const program = (kind: SubKind): string | undefined => (kind === "claude" ? findExecutable("claude", commonBinDirs) : findCodex() ?? undefined);
const isShim = (exe: string) => /\.(cmd|bat)$/i.test(exe);
const tellSubs = () => win?.webContents.send("subs", subs());

/** What a program answers to a short command under a subscription; "" when it does not. */
function ask(kind: SubKind, id: string, args: string[]): Promise<string> {
  const exe = program(kind);
  if (!exe) return Promise.resolve("");
  return new Promise((resolve) => {
    execFile(isShim(exe) ? `"${exe}"` : exe, args, { env: cliEnv({ kind, sub: id || undefined }), encoding: "utf8", windowsHide: true, timeout: 20_000, shell: isShim(exe) },
      (_e, out) => resolve(String(out ?? "")));
  });
}

/** "max_20x" -> "Max 20x"; "prolite" is Pro too. */
const planName = (s: unknown) => String(s ?? "").replace(/^prolite$/, "pro").replace(/_/g, " ").replace(/^[a-z]/, (c) => c.toUpperCase());

async function claudeStatus(id: string): Promise<SubStatus> {
  try {
    const j = JSON.parse(await ask("claude", id, ["auth", "status"]));
    return { in: j.loggedIn === true, ...(j.email ? { email: String(j.email) } : {}), ...(j.subscriptionType ? { plan: planName(j.planTier || j.subscriptionType) } : {}) };
  } catch { return { in: false }; }
}
/** Codex tells it as a server for other programs does: a line asked, a line answered. */
function codexStatus(id: string): Promise<SubStatus> {
  const exe = program("codex");
  if (!exe) return Promise.resolve({ in: false });
  return new Promise((resolve) => {
    const p = spawn(isShim(exe) ? `"${exe}"` : exe, ["app-server"], { env: cliEnv({ kind: "codex", sub: id || undefined }), windowsHide: true, shell: isShim(exe), stdio: ["pipe", "pipe", "ignore"] });
    const done = (s: SubStatus) => { clearTimeout(timer); killTree(p.pid); resolve(s); };
    const timer = setTimeout(() => done({ in: false }), 20_000);
    const say = (x: object) => p.stdin.write(`${JSON.stringify(x)}\n`);
    let rest = "";
    p.on("error", () => done({ in: false }));
    p.stdin.on("error", () => undefined); // gone already
    p.stdout.on("data", (d) => {
      const lines = (rest + d).split("\n");
      rest = lines.pop() ?? "";
      for (const l of lines) {
        let j: any;
        try { j = JSON.parse(l); } catch { continue; }
        if (j.id === 1) { say({ method: "initialized" }); say({ id: 2, method: "account/read", params: { refreshToken: false } }); }
        if (j.id !== 2) continue;
        const a = j.result?.account;
        done({ in: !!a, ...(a?.email ? { email: String(a.email) } : {}), ...(a?.planType ? { plan: planName(a.planType) } : {}) });
      }
    });
    say({ id: 1, method: "initialize", params: { clientInfo: { name: "focus", title: "Focus", version: "1" } } });
  });
}
const statusOf = (kind: SubKind, id: string) => (kind === "claude" ? claudeStatus(id) : codexStatus(id));

/** The sign-in under way: one at a time. fresh: of a subscription that is not on the list yet. */
let now: { sub: SubInfo; fresh: boolean; pty: IPty; text: string; url?: string; timer: NodeJS.Timeout } | undefined;
const tellLogin = (x: SubLogin) => win?.webContents.send("sub-login", x);
const LOGIN_MS = 15 * 60_000;
/** Wide: the page's long address stays in one line. */
const COLS = 3000;

/** Starts the program's own sign-in. "" or why it cannot. */
function login(kind: SubKind, id: string | undefined, name: string, icon?: string): string {
  const exe = program(kind), known = id ? subOf(kind, id) : undefined;
  if (!exe) return tr(kind === "claude" ? "main.noClaude" : "main.noCodex");
  stopLogin();
  const sub: SubInfo = known ?? { id: crypto.randomBytes(4).toString("hex"), kind, name, icon }, dir = subDir(sub.id);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const pty = require("@lydell/node-pty") as typeof import("@lydell/node-pty");
    const p = pty.spawn(exe, kind === "claude" ? ["auth", "login"] : ["login"], { name: "xterm-256color", cols: COLS, rows: 40, cwd: dir, env: cliEnv({ kind, sub: sub.id }) });
    const me: NonNullable<typeof now> = { sub, fresh: !known, pty: p, text: "", timer: setTimeout(() => {
      if (now !== me) return;
      stopLogin();
      tellLogin({ error: tr("subs.loginLate") });
    }, LOGIN_MS) };
    now = me;
    log(`subscription ${sub.id} (${kind}): signing in`);
    p.onData((d) => {
      me.text = (me.text + d).slice(-40_000);
      const url = /https:\/\/[^\s\x00-\x1f"'<>]+(?=[\s\x00-\x1f])/.exec(me.text)?.[0];
      if (now === me && url && url !== me.url) tellLogin({ url: (me.url = url) });
    });
    p.onExit(({ exitCode }) => { if (now === me) void ended(me, exitCode); });
    return "";
  } catch (e) {
    if (!known) dropDir(dir);
    return String(e instanceof Error ? e.message : e);
  }
}

/** Its program ended: signed in, or not. */
async function ended(me: NonNullable<typeof now>, code: number) {
  clearTimeout(me.timer);
  const { sub } = me, st = await statusOf(sub.kind, sub.id);
  if (now !== me) return;
  now = undefined;
  log(`subscription ${sub.id} (${sub.kind}): sign-in ended (${code}), ${st.in ? "signed in" : "not signed in"}`);
  if (!st.in) {
    if (me.fresh) dropDir(subDir(sub.id));
    tellLogin({ error: tr("subs.loginFailed") });
    return;
  }
  if (sub.kind === "claude") { const why = firstRunDone(sub.id); if (why) log(`subscription ${sub.id}: ${why}`); }
  if (me.fresh) putSub(sub);
  if (sub.kind === "claude") syncGuideSkill();
  tellSubs();
  tellLogin({ done: true });
}

/** The person gave the sign-in up. */
function stopLogin() {
  const me = now;
  if (!me) return;
  now = undefined;
  clearTimeout(me.timer);
  const pid = me.pty.pid;
  try { me.pty.kill(); } catch { /* gone */ }
  killTree(pid);
  if (me.fresh) void waitGone([pid], 5000).then(() => dropDir(subDir(me.sub.id)));
}
/** The folder of a sign-in that did not come about: nothing of the person's is in it. */
function dropDir(dir: string) {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }); } catch (e) { log(`subscription's folder stays: ${e}`); }
}

/** Deletes a subscription from Focus (the window asked first): its AIs leave the open tabs, its login is signed out, its folder
 *  goes to the Recycle Bin. "" or what did not work. */
async function dropSub(id: string): Promise<string> {
  const sub = subs().find((x) => x.id === id);
  if (!id || !sub) return "";
  if (now?.sub.id === id) stopLogin();
  const pids: number[] = [];
  for (const t of tabs.values()) for (const m of t.members.filter((x) => x.sub === id && memberOf(t.id, x.id))) {
    if (m.pty) pids.push(m.pty.pid);
    memberRemove(t.id, m.id);
  }
  for (const t of tabs.values()) for (const m of (t.workers ?? []).filter((x) => x.sub === id && x.pty)) {
    pids.push(m.pty!.pid);
    stopMember(m);
    m.worker!.failed(tr("main.subGone"));
  }
  await waitGone(pids, 5000);
  const dir = subDir(id);
  await ask(sub.kind, id, sub.kind === "claude" ? ["auth", "logout"] : ["logout"]);
  for (const f of [".credentials.json", "auth.json"]) try { fs.rmSync(path.join(dir, f), { force: true }); } catch { /* signed out all the same */ }
  forgetSub(id);
  dropLimits({ kind: sub.kind, sub: id });
  tellSubs();
  log(`subscription ${id} (${sub.kind}) deleted`);
  try { if (fs.existsSync(dir)) await shell.trashItem(dir); }
  catch (e) { return tr("subs.folderStays", { dir, error: String(e instanceof Error ? e.message : e) }); }
  return "";
}

export function registerSubsIpc() {
  ipcMain.handle("subs-get", () => subs());
  ipcMain.handle("sub-status", (_e, kind: string, id: string) => (hasSubs(kind) && (!id || isSubId(id)) ? statusOf(kind, String(id ?? "")) : { in: false }));
  ipcMain.handle("sub-save", (_e, x: SubInfo) => {
    if (!x || !hasSubs(x.kind) || !subOf(x.kind, String(x.id ?? ""))) return;
    putSub({ id: String(x.id ?? ""), kind: x.kind, name: String(x.name ?? ""), icon: x.icon });
    tellSubs();
  });
  ipcMain.handle("sub-login", (_e, x: SubInfo) => (hasSubs(x?.kind) ? login(x.kind, isSubId(x.id) ? x.id : undefined, String(x.name ?? ""), x.icon) : ""));
  ipcMain.handle("sub-login-now", () => (now ? { sub: now.sub, url: now.url } : undefined));
  ipcMain.on("sub-login-code", (_e, code: string) => { now?.pty.write(`${String(code ?? "").replace(/[\x00-\x1f]/g, "").trim()}\r`); });
  ipcMain.handle("sub-login-stop", () => stopLogin());
  ipcMain.handle("sub-delete", (_e, id: string) => dropSub(String(id ?? "")));
}
