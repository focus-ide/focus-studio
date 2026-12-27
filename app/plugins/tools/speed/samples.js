// Samples for speed: small git projects made on the spot. Most programs print a number about themselves, read by set.metric,
// so that the answer does not hang on how fast this machine starts a process; the programs are started with {node}.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const git = (dir, ...args) => execFileSync("git", ["-c", "user.name=sample", "-c", "user.email=sample@example.invalid", "-c", "core.autocrlf=false", ...args], { cwd: dir, stdio: "ignore", windowsHide: true });

/** Git keeps its objects read-only, and a folder with read-only files will not go away on Windows when the samples are done. */
function writable(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) writable(p); else fs.chmodSync(p, 0o666);
  }
}

/** A project in git with one commit of prog.js, then prog.js changed and not committed. */
async function repo(kit, before, after) {
  const dir = path.join(kit.dir, "project");
  fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  fs.writeFileSync(path.join(dir, "prog.js"), before);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "one");
  fs.writeFileSync(path.join(dir, "prog.js"), after);
  writable(path.join(dir, ".git"));
  return `project=${dir}`;
}

const says = (ms) => `console.log("took ${ms} ms");\n`;
/** A number from a list, the next one each run of either version: a counter both copies share, in the folder that holds them. */
const counted = (expr) => `const fs = require("fs"), p = require("path").join(__dirname, "..", ".count");
const c = (+(fs.existsSync(p) && fs.readFileSync(p, "utf8")) || 0) + 1;
fs.writeFileSync(p, String(c));
console.log("took " + (${expr}) + " ms");
`;
const NOISE = "[40, 90, 55, 130, 35, 100, 70, 45, 120, 60, 85, 50, 95, 42, 66, 110][(c - 1) % 16]";
const metric = { metric: "took (\\d+(?:\\.\\d+)?) ms", unit: "ms", warmup: 0, busy: false };

export default [
  {
    name: "slower by its own numbers",
    make: async (kit) => [await repo(kit, says(50), says(80))],
    set: { ...metric, runs: 6 },
    expect: { verdict: "fault", finds: { slower: 1 } },
  },
  {
    name: "slower by just over least",
    make: async (kit) => [await repo(kit, says(10000), says(10504))],
    set: { ...metric, runs: 6 },
    expect: { verdict: "fault", finds: { slower: 1 } },
  },
  {
    name: "exactly least slower is not slower",
    make: async (kit) => [await repo(kit, says(100), says(105))],
    set: { ...metric, runs: 6 },
    expect: { verdict: "clean" },
  },
  {
    name: "exactly least slower, large numbers",
    make: async (kit) => [await repo(kit, says(10000), says(10500))],
    set: { ...metric, runs: 6 },
    expect: { verdict: "clean" },
  },
  {
    name: "the same with least 150%",
    make: async (kit) => [await repo(kit, says(50), `// tidied\n${says(50)}`)],
    set: { ...metric, runs: 6, slower: { least: 150 } },
    expect: { verdict: "clean" },
  },
  {
    name: "halves exactly drift.least apart is no drift",
    // runs 1-8 print 100, runs 9-16 print 110: the first half of each version against its second, 10% apart
    make: async (kit) => [await repo(kit, counted("c <= 8 ? 100 : 110"), `// tidied\n${counted("c <= 8 ? 100 : 110")}`)],
    set: { ...metric, runs: 8, drift: { least: 10 } },
    expect: { verdict: "clean" },
  },
  {
    name: "faster",
    make: async (kit) => [await repo(kit, says(50), says(30))],
    set: { ...metric, runs: 6 },
    expect: { verdict: "clean" },
  },
  {
    name: "the same",
    make: async (kit) => [await repo(kit, says(50), `// tidied\n${says(50)}`)],
    set: { ...metric, runs: 6 },
    expect: { verdict: "clean" },
  },
  {
    name: "more is better: more frames a second is not slower",
    make: async (kit) => [await repo(kit, says(60), says(90))],
    set: { ...metric, runs: 6, better: "more" },
    expect: { verdict: "clean" },
  },
  {
    name: "numbers too spread to tell",
    make: async (kit) => [await repo(kit, counted(NOISE), `// tidied\n${counted(NOISE)}`)],
    set: { ...metric, runs: 8, drift: false },
    expect: { verdict: "look", finds: { unclear: 1 } },
  },
  {
    name: "the machine gets slower while measuring",
    // both versions alike, each run a little slower than the one before: the turns keep the comparison fair
    make: async (kit) => [await repo(kit, counted("50 + 4 * c"), `// tidied\n${counted("50 + 4 * c")}`)],
    set: { ...metric, runs: 8, slower: { least: 10 } },
    expect: { verdict: "look", finds: { drift: 1 } },
  },
  {
    name: "another program keeps the machine busy",
    // each run leaves a loop spinning for a second and a half, in the pause after it
    make: async (kit) => [await repo(kit, `require("child_process").spawn(process.execPath, ["-e", "const t = Date.now(); while (Date.now() - t < 1500);"], { detached: true, stdio: "ignore", windowsHide: true, cwd: require("os").tmpdir() }).unref();\n${says(50)}`,
      `// tidied\nrequire("child_process").spawn(process.execPath, ["-e", "const t = Date.now(); while (Date.now() - t < 1500);"], { detached: true, stdio: "ignore", windowsHide: true, cwd: require("os").tmpdir() }).unref();\n${says(50)}`)],
    set: { ...metric, runs: 6, busy: { most: 3 } },
    expect: { verdict: "look", finds: { busy: 1 } },
  },
  {
    name: "a command that is busy itself does not make the machine busy",
    make: async (kit) => [await repo(kit, `const t = Date.now(); while (Date.now() - t < 300);\n${says(50)}`, `// tidied\nconst t = Date.now(); while (Date.now() - t < 300);\n${says(50)}`)],
    // "busy" is about the real machine, which the samples do not own: on a machine that other programs already keep busy
    // past the bar, "busy" is the right answer here too. So either is allowed; what must not happen is that the command's
    // own work turns into a remark of another kind
    set: { ...metric, runs: 6, busy: { most: 95 } },
    expect: { finds: { busy: [0, 1] } },
  },
  {
    name: "wall time without a number of its own",
    // the gap is far wider than a busy machine can make the start of a process vary
    make: async (kit) => [await repo(kit, "setTimeout(() => {}, 50);\n", "setTimeout(() => {}, 1500);\n")],
    set: { warmup: 0, runs: 6, busy: false, drift: false, command: "{node} prog.js" },
    expect: { verdict: "fault", finds: { slower: 1 } },
  },
  {
    name: "the new version fails",
    make: async (kit) => [await repo(kit, says(50), "process.exit(3);\n")],
    set: { ...metric, runs: 6 },
    expect: { verdict: "partly", unchecked: ["slower", "unclear"] },
  },
  {
    name: "no number where set.metric looks",
    make: async (kit) => [await repo(kit, says(50), 'console.log("done");\n')],
    set: { ...metric, runs: 6 },
    expect: { verdict: "partly", unchecked: ["slower"] },
  },
  {
    name: "too few runs for a range",
    make: async (kit) => [await repo(kit, says(50), says(80))],
    set: { ...metric, runs: 3 },
    expect: { verdict: "partly", unchecked: ["slower", "unclear"] },
  },
  {
    name: "not a git folder",
    make: async (kit) => [`project=${await kit.file("plain/prog.js", says(50))}`],
    set: { ...metric, runs: 6 },
    expect: { verdict: "partly", unchecked: ["slower"] },
  },
  {
    name: "slower, not asked for",
    make: async (kit) => [await repo(kit, says(50), says(80))],
    set: { ...metric, runs: 6, slower: false },
    expect: { verdict: "clean" },
  },
].map((s) => ({ ...s, set: { command: "{node} prog.js", ...s.set } }));
