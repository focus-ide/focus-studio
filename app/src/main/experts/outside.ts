// The way in for AIs that work outside of Focus: a small command (focusExperts.ts) asks the experts through Focus's own address (servers/toolAddress.ts, /experts). Off until the user turns it on. The command
// finds the address and a key that is new at every start in a file of Focus's data folder; without the key nothing is answered. Such a question belongs to no tab (consults.ts, Outsider): the user sees it at
// the top of the window and in the settings.
import * as crypto from "crypto";
import { app } from "electron";
import * as fs from "fs";
import type { IncomingMessage, ServerResponse } from "http";
import * as path from "path";
import { isWin } from "../core/env";
import { isPrivate, isWide, realPath } from "../core/folders";
import { log } from "../core/log";
import { loadSettings, saveSettings } from "../core/settings";
import { tr } from "../core/strings";
import { statusPort } from "../servers/toolAddress";
import { isOn } from "./cards";
import { askExpert, consultsOf, outside, OUTSIDE, type Outsider, ownAsk, release, stopConsult } from "./consults";
import { begun, ended, help, questionFiles } from "./expertCalls";

const BODY_MOST = 1_000_000, DIRS_MOST = 10, NAME_MOST = 60;
const COMMAND = "focus-experts", folder = () => path.join(app.getPath("userData"), "experts"), file = (ext: string) => path.join(folder(), COMMAND + ext);
/** What an AI starts: the same place for every Focus of this data folder, whatever program runs it. */
export const commandPath = () => file(isWin ? ".cmd" : "");
export const isOpen = () => loadSettings().outsideExperts === true;
let key = "";

/** For cmd.exe: the folder of the programs by its variable, so that a user's name in other letters does not stand in the file. */
function cmdPath(p: string): string {
  const local = process.env.LOCALAPPDATA, rel = local ? path.relative(local, p) : "";
  return local && rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? `%LOCALAPPDATA%\\${rel.replace(/%/g, "%%")}` : p.replace(/%/g, "%%");
}
/** The command: its code, and what starts it in Focus's own program as in Node. Written anew at each start: the program may lie elsewhere after an update. */
function placeCommand() {
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(file(".js"), fs.readFileSync(path.join(__dirname, "focusExperts.js")));
  if (isWin) {
    const exe = cmdPath(process.execPath);
    fs.writeFileSync(file(".cmd"), ["@echo off", "setlocal", ...(/[^\x20-\x7e]/.test(exe) ? ["chcp 65001 >nul"] : []), "set ELECTRON_RUN_AS_NODE=1", "set NODE_OPTIONS=", `"${exe}" "%~dp0${COMMAND}.js" %*`, ""].join("\r\n"));
  } else fs.writeFileSync(file(""), `#!/bin/sh\nunset NODE_OPTIONS\nELECTRON_RUN_AS_NODE=1 exec "${process.execPath}" "${file(".js")}" "$@"\n`, { mode: 0o755 });
}
/** Where Focus listens, for the command; a command that is there already hears that the access is off. */
function tellCommand() {
  key = isOpen() ? crypto.randomBytes(32).toString("hex") : "";
  try {
    if (!key && !fs.existsSync(commandPath())) return;
    placeCommand();
    fs.rmSync(file(".json"), { force: true }); // (so that the new one gets its mode)
    fs.writeFileSync(file(".json"), JSON.stringify(key ? { port: statusPort, key } : { off: true }), { mode: 0o600 });
  } catch (e) { log(`${COMMAND}: not written: ${e}`); }
}
/** Focus has started and listens. */
export const startOutside = tellCommand;
/** Focus quits: the command says that it is closed. */
export function endOutside() { key = ""; try { fs.rmSync(file(".json"), { force: true }); } catch { /* nobody listens there */ } }
export function switchOutside(on: boolean) {
  if (on === isOpen()) return;
  saveSettings({ outsideExperts: on });
  tellCommand();
  if (!on) for (const a of outsideAtWork()) stopConsult(OUTSIDE, a.no, tr("expertWhy.byUser")); // (nobody could fetch what comes of it)
  log(`experts: the access from outside is ${on ? "on" : "off"}`);
}

/** What the user gives to an AI outside. */
export function outsideGuide(): string {
  const c = `"${commandPath()}"`;
  return `The user runs Focus, which has experts: strong AIs that give advice. They read, think alone, talk it over and give one answer; they change nothing. You may ask them by a command while Focus is open.

${c} list
${c} ask tech-review --as "<your name>" --question-file q.md [--file <file or folder>]... [--dir <folder>]... [--minutes 5] [--wait]
${c} answer <number> --as "<your name>" [--wait]
${c} stop <number> --as "<your name>"
${c} release tech-review --as "<your name>"
${isWin ? "\nIn PowerShell put & before the command.\n" : ""}
- Ask at a fork that matters, not for every trifle: it is several strong AIs, minutes, and the user's limits.
- They see nothing of your work. Write the whole question into a UTF-8 file: what is to be decided, what the user has already decided, what you lean to and why.
- --dir: a folder they may read, --file: what they are to look at. Without --dir only the folders of the files named are open to them; without both they have the question alone. What matters elsewhere has to be named. (ChatGPT is not held within these folders: it cannot write, but it could read other files of this computer. The others cannot.)
- They can look into the git repositories of these folders themselves (log, diff, show, blame), but fetch and change nothing: for a review name the folder with --dir and in the question the branch or the commits.
- --as: always the same name for yourself. The user sees it, the experts remember what was asked under it, and only it gets the answers.
- --minutes: the term, 2 to 25, 25 without it. Up to 5 there is no discussion: the first thoughts, then the answer.
- With --wait the command ends with the answer. Without it you get a number at once; if a command of yours may not run that long, ask without --wait and come back with answer <number>. The consultation goes on in either case.
- Exit codes: 0 done; 1 refused, or it ended without an answer; 2 a mistake in the command; 3 Focus is closed or the access is off; 4 not answered yet.
- release: once the subject is closed, they forget it.
`;
}

interface Reply { ok: boolean; text: string; no?: number; open?: boolean }
const no = (text: string): Reply => ({ ok: false, text }), yes = (text: string): Reply => ({ ok: true, text });
const texts = (v: unknown) => (Array.isArray(v) ? v : []).map(String).filter((x) => x.trim());

async function ask(m: Outsider, id: string, msg: any): Promise<Reply> {
  const question = String(msg.question ?? "").trim(), minutes = msg.minutes === undefined ? undefined : Number(msg.minutes);
  if (m.dirs.length > DIRS_MOST) return no(`Not asked: ${DIRS_MOST} folders at most.`);
  for (const d of m.dirs) {
    if (!path.isAbsolute(d) || !fs.existsSync(d) || !fs.statSync(d).isDirectory()) return no(`Not asked: there is no such folder: ${d}.`);
    if (isWide(d) || isWide(realPath(d))) return no(`Not asked: ${d} would open the whole disk or the user's whole folder to them. Name the folder the matter is about.`);
    if (isPrivate(d)) return no(`Not asked: ${d} lies where programs keep sign-ins and keys. Copy what matters into a folder of its own and name that.`);
  }
  const files = questionFiles(question, texts(msg.files), minutes, m.dirs, "Give its full path.", "Copy it into a folder of its own and name it there.");
  if (typeof files === "string") return no(files);
  let r: Awaited<ReturnType<typeof askExpert>>;
  try { r = isOn(id) ? await askExpert(m, id, question, files, minutes) : ""; } catch (e) { r = e instanceof Error ? e.message : String(e); }
  if (typeof r === "string") return no(`Not asked${r ? `: ${r}` : `: "${id}" is switched off`}\n\n${await help("", undefined, `${COMMAND} ask`)}`);
  return { ...yes(`${begun(r, minutes, "--file or --dir")} The answer: answer ${r.no} --as "${m.name}" --wait`), no: r.no };
}
function answer(m: Outsider, n: number): Reply {
  const x = ownAsk(m, n);
  if (!x) return no(`"${m.name}" has no question #${Number.isFinite(n) ? n : "?"}: an answer is given only to the name that asked (--as).`);
  if (x.ask.state === "queued" || x.ask.state === "thinking") return { ...no(`#${n}: ${x.expert} ${x.ask.state === "queued" ? "has not begun yet, another question goes first" : "is still thinking"}.`), open: true };
  return { ok: x.ask.state === "done", text: ended(x) };
}

export async function outsideCall(msg: any): Promise<Reply> {
  const name = String(msg?.as ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MOST) || tr("exp.outsider"), id = String(msg?.name ?? "").trim(), n = Number(msg?.number);
  const m: Outsider = { host: outside(), id: name, name, dirs: texts(msg?.dirs).map((d) => path.resolve(d)) };
  switch (msg?.action) {
    case "list": return yes(await help("", undefined, `${COMMAND} ask`));
    case "ask": return ask(m, id, msg);
    case "answer": return answer(m, n);
    case "stop": {
      const x = ownAsk(m, n);
      if (!x || (x.ask.state !== "queued" && x.ask.state !== "thinking")) return no(`"${m.name}" has no question #${Number.isFinite(n) ? n : "?"} that is still open.`);
      stopConsult(OUTSIDE, n, tr("expertWhy.byAsker"));
      return yes(`#${n} is stopped.`);
    }
    case "release": return release(m, id) ? yes(`${id} is let go: what "${m.name}" asked it is forgotten.`) : no(`There is nothing to let go: "${m.name}" has not asked "${id}".`);
    default: return no(`Focus does not know the request "${msg?.action}".`);
  }
}

/** A request of the command. Whoever does not know the key is not read at all. */
export function outsideRequest(req: IncomingMessage, res: ServerResponse) {
  const say = (code: number, r: Reply) => { if (!res.headersSent) res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(r)); };
  const given = Buffer.from(String(req.headers["x-focus-key"] ?? "")), own = Buffer.from(key);
  const refuse = (code: number, text: string) => { req.resume(); say(code, no(text)); };
  if (!isOpen() || !key) return refuse(403, "The access for external AIs is off in Focus. Only the user can turn it on: Settings -> Experts.");
  if (given.length !== own.length || !crypto.timingSafeEqual(given, own)) return refuse(401, `The key is not that of this Focus: use the command ${commandPath()}.`);
  const chunks: Buffer[] = [];
  let size = 0;
  req.on("data", (d: Buffer) => { size += d.length; if (size <= BODY_MOST) chunks.push(d); });
  req.on("end", () => {
    if (size > BODY_MOST) return say(413, no("Too long."));
    void (async () => outsideCall(JSON.parse(Buffer.concat(chunks).toString("utf8"))))().catch((e) => { log(`experts, from outside: ${e}`); return no(`Focus failed: ${e instanceof Error ? e.message : e}`); }).then((r) => say(200, r));
  });
}
/** Those at work for an AI outside: an update would cut them off. */
export const outsideAtWork = () => consultsOf(OUTSIDE).flatMap((c) => c.asks.filter((a) => a.state === "queued" || a.state === "thinking").map((a) => ({ kind: a.seats[0]?.kind ?? ("claude" as const), name: c.expert.name, tab: c.by.name, no: a.no })));
