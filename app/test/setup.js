// What the tests stand on: the compiled main process (out/) without Electron. "electron", the terminals and the starting of
// programs are replaced by stand-ins that do nothing, the app's data folder is a temporary one.
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");

const out = path.join(__dirname, "..", "out");
if (!fs.existsSync(path.join(out, "main.js"))) throw new Error("The tests run on the compiled app: npm run build first.");

/** A folder of this test file, gone when it ends. By its long name: Windows may give the folder of temporary files by a short one (RUNNER~1), git and links
 *  tell the long one. */
const tmp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "focus-test-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

const data = path.join(tmp, "data");
fs.mkdirSync(data);
fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ lang: "en", workDir: path.join(tmp, "work") }));
process.env.FOCUS_LANG = "en";

const nothing = () => undefined;
const electron = {
  app: {
    isPackaged: false, getPath: (name) => (name === "userData" ? data : path.join(tmp, name)), getVersion: () => "0.0.0", getLocale: () => "en",
    getPreferredSystemLanguages: () => ["en"], whenReady: () => new Promise(nothing), on: nothing, setPath: nothing, quit: nothing,
  },
  ipcMain: { handle: nothing, on: nothing },
  BrowserWindow: class {}, nativeImage: {}, net: { fetch: (...a) => fetch(...a) }, session: {}, shell: {}, dialog: {}, clipboard: {}, Menu: {}, safeStorage: {},
};
/** Programs the code wanted to start: each a list of the program and its arguments; none of them starts. */
const started = [];
const { execFile: real, fork: realFork, spawn: realSpawn } = require("node:child_process");
let git = false, scheme = false, programs = false;
/** The tests of moves work with real git, in their temporary folder. */
const withGit = () => { git = true; };
/** The tests of a scheme's sandbox and of its programs start the real process of a scheme (flow/schemeWorker.js), that of a precise tool, and node. */
const withScheme = () => { scheme = true; };
/** The tests of the experts start stand-ins of the AIs' programs that lie in their temporary folder, and end them as Focus does; the command for AIs outside runs in node. */
const withPrograms = () => {
  programs = true;
  // those that were stopped last are still on their way out, with their folder here: it could not be deleted under them
  require("node:test").after(async () => { for (let i = 0; i < 750 && process.getActiveResourcesInfo().includes("ProcessWrap"); i++) await new Promise((go) => setTimeout(go, 20)); });
};
const start = (file, args, ...rest) => {
  if (programs && file === "taskkill") return real(file, args, ...rest);
  if (git && path.basename(file, ".exe") === "git") return real(file, args, ...rest);
  started.push([file, ...(Array.isArray(args) ? args : [])]);
  const done = [args, ...rest].find((x) => typeof x === "function");
  if (done) setImmediate(() => done(new Error("no programs in the tests"), "", ""));
  return { on: nothing, unref: nothing, kill: nothing, stdout: { on: nothing }, stderr: { on: nothing }, stdin: { end: nothing } };
};
const refuse = () => { throw new Error("no programs in the tests"); };
const fork = (file, ...rest) => (scheme && (path.basename(file) === "schemeWorker.js" || /plugins[\\/]tools[\\/]_lib[\\/]node\.js$/.test(file)) ? realFork(file, ...rest) : refuse());
const spawn = (file, ...rest) => (((scheme || programs) && file === process.execPath) || (programs && (file.startsWith(tmp) || String(rest[0]?.[3]).startsWith(`""${tmp}`))) ? realSpawn(file, ...rest) : start(file, ...rest));
const stands = {
  electron,
  child_process: { execFile: start, exec: start, spawn, fork, execFileSync: refuse, execSync: refuse, spawnSync: refuse },
  "@lydell/node-pty": { spawn: refuse },
  "electron-updater": { autoUpdater: { on: nothing } },
};
const load = Module._load;
Module._load = function (name, ...rest) { return stands[name.replace(/^node:/, "")] ?? load.call(this, name, ...rest); };

// Focus's log goes to stdout too: not among the results
const write = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => (String(chunk).startsWith("[focus] ") ? true : write(chunk, ...rest));

/** A module of the main process: main("chat/chatState"). */
const main = (name) => require(path.join(out, "main", name));

/** The tests do not depend on how much memory this computer has left. */
main("core/memory").freeMemory = () => 8 * 1024 ** 3;

/** An open tab with AIs: [["m1", "claude", "John"], ...]. */
function addTab(id, members) {
  const { newMember, tabs } = main("tabs/tabs");
  const home = path.join(tmp, id);
  fs.mkdirSync(path.join(home, ".duo"), { recursive: true });
  const tab = { id, home, project: home, thin: false, port: 0, members: [] };
  tab.members = members.map(([mid, kind, name]) => newMember(tab, { id: mid, kind, name, tint: 0 }));
  tabs.set(id, tab);
  return tab;
}

module.exports = { addTab, main, out, started, tmp, withGit, withPrograms, withScheme };
