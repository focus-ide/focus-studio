// The AIs' programs: their versions, and an update that installed itself while an AI runs.
import { execFile } from "child_process";
import * as fs from "fs";
import type { MemberKind } from "../../tabTypes";
import { isWin } from "../core/env";
import { log } from "../core/log";
import { commonBinDirs, findExecutable } from "../core/processes";
import { type Member, presentIn, tabs } from "../tabs/tabs";
import { codexIsHere } from "./codexProgram";
import { findGemini } from "./geminiProgram";
import { findGrok } from "./grokProgram";
import { showMember } from "./memberState";

/** The kinds whose programs are on the computer now. Only files are looked at, nothing is started: asked each time a menu
 *  opens. (Outside Windows a claude not found this way may still be known to the login shell: startClaude.) */
export const installedKinds = (): Record<MemberKind, boolean> => ({
  claude: !isWin || !!findExecutable("claude", commonBinDirs), codex: codexIsHere(), gemini: !!findGemini(), grok: !!findGrok(),
});

/** A program's file as it is now: another one in its place is an installed update. */
function programSign(exe: string): string {
  try { const s = fs.statSync(exe); return `${s.size}:${s.mtimeMs}`; } catch { return ""; }
}
const programVersions = new Map<string, Promise<string>>();
const versionsKnown = new Map<string, string>(); // the same, those answered
/** The version a program names itself (asked once per file); "" = no answer. */
function programVersion(exe: string, sign: string): Promise<string> {
  const key = `${exe}|${sign}`;
  let v = programVersions.get(key);
  if (!v) programVersions.set(key, v = new Promise<string>((resolve) => {
    const shim = /\.(cmd|bat)$/i.test(exe);
    execFile(shim ? `"${exe}"` : exe, ["--version"], { encoding: "utf8", windowsHide: true, timeout: 20_000, shell: shim }, (_e, out) => {
      const ver = /\d+(?:\.\d+)+\S*/.exec(String(out ?? ""))?.[0] ?? "";
      if (ver) versionsKnown.set(key, ver); else programVersions.delete(key); // asked again next time
      resolve(ver);
    });
  }));
  return v;
}
/** The version of the claude that would start now, as far as it is known ("" = not yet: it is being asked). */
export function claudeVersionNow(): string {
  const exe = findExecutable("claude", commonBinDirs);
  if (!exe) return "";
  const sign = programSign(exe);
  void programVersion(exe, sign);
  return versionsKnown.get(`${exe}|${sign}`) ?? "";
}
/** The program an AI was started from; its version is asked now, while the file is still this one. */
export function noteProgram(m: Member, exe: string) {
  m.exe = exe; m.exeSign = programSign(exe); m.version = undefined;
  const p = m.pty;
  void programVersion(exe, m.exeSign).then((v) => { if (m.pty === p) m.version ??= v || undefined; });
}
/** An update installed itself while the AI runs (its program's file is another one now, of another version): it runs from
 *  the next start, which only the person asks for. */
export async function checkUpdates() {
  for (const t of tabs.values()) for (const m of presentIn(t)) {
    if (!m.pty || !m.exe || m.update) continue;
    const p = m.pty, sign = programSign(m.exe);
    if (!sign || sign === m.exeSign) continue;
    const now = await programVersion(m.exe, sign);
    if (!now || !m.version || now === m.version || m.pty !== p) continue;
    log(`${m.kind} [${t.id}:${m.id}]: ${now} is installed, ${m.version} runs`);
    m.update = true;
    showMember(m);
  }
}
