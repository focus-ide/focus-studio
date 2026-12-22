// What this run was started with: the command line, the app's id and data folder, the environment its child processes
// inherit. Loaded before everything else: the other modules read these when they load.
import { app } from "electron";

export function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : undefined;
}

export const screenshotPath = argValue("--screenshot");
export const liveSelftest = !!screenshotPath && !!(argValue("--selftest-live") || argValue("--selftest-ask") || argValue("--selftest-resume"));
// Separate app data for tests (keeps the user's tabs and state untouched).
if (process.env.FOCUS_USER_DATA) app.setPath("userData", process.env.FOCUS_USER_DATA);
export const isWin = process.platform === "win32";
/** Windows app id = build.appId in package.json: the installer's shortcuts carry it; the window must too, or the
 *  taskbar shows it apart from the pinned Focus (with whatever icon the shell has for the bare exe). */
export const APP_ID = "app.focus.studio";
if (isWin && app.isPackaged) app.setAppUserModelId(APP_ID);
// Reading git (status, diff) must not take .git/index.lock: background polls of the panel, the map server and claude
// would otherwise collide with writes (jump, commit) - "index.lock: File exists". Inherited by every child process.
process.env.GIT_OPTIONAL_LOCKS = "0";
