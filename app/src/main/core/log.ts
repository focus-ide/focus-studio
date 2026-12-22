// Focus's log and the start-up timing.
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";

// Start-up timing: ms since the process started (FOCUS_LOG shows them as "t+…").
export const T0 = Date.now() - Math.round(process.uptime() * 1000);
export function mark(what: string) { log(`t+${Date.now() - T0} ms ${what}`); }

/** Focus's log: stdout and always a file in the app's data folder (focus.log, the previous one focus.old.log past 5 MB),
 *  so a step that did not happen leaves a trace on the person's computer; FOCUS_LOG puts it elsewhere. */
export let logFile: string | undefined, logWrites = 0;
export function log(msg: string) {
  process.stdout.write(`[focus] ${msg}\n`);
  try {
    logFile ??= process.env.FOCUS_LOG || path.join(app.getPath("userData"), "focus.log");
    if (++logWrites % 200 === 1 && !process.env.FOCUS_LOG && fs.existsSync(logFile) && fs.statSync(logFile).size > 5 * 1048576)
      fs.renameSync(logFile, logFile.replace(/\.log$/, ".old.log"));
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${msg}\n`);
  } catch { /* no log file: stdout only */ }
}
