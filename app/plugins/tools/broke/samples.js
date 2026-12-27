// Samples for broke: small git projects made on the spot, each with a commit and an edit on top of it. Their tests are run by
// a tiny runner printing TAP (or go-like lines, or a JUnit file), started with {node}: the Node that runs Focus's tools.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const GOOD = "exports.add = (a, b) => a + b;\nexports.sub = (a, b) => a - b;\nexports.mul = (a, b) => a * b;\n";
const BAD_SUB = GOOD.replace("a - b", "a + b");
const BAD_MUL = GOOD.replace("a * b", "a + b");

/** A test runner: each test is [name, expression on lib]; style tap, go, pytest (-v with the -rA summary) or junit (single quotes). */
function runner(tests, style = "tap") {
  return `const fs = require("fs"), lib = require("./lib.js");
const tests = [${tests.map(([n, e]) => `[${JSON.stringify(n)}, () => ${e}]`).join(", ")}];
const out = []; let failed = 0;
tests.forEach(([name, f], i) => {
  let ok = false, why = "returned false";
  try { ok = f() === true; } catch (e) { why = e.message; }
  if (!ok) failed++;
  out.push({ name, ok, why });
  if (${JSON.stringify(style)} === "tap") console.log((ok ? "ok " : "not ok ") + (i + 1) + " - " + name + (ok ? "" : "\\n  # " + why));
  if (${JSON.stringify(style)} === "go") console.log("--- " + (ok ? "PASS" : "FAIL") + ": " + name + " (0.00s)");
  if (${JSON.stringify(style)} === "pytest") console.log("tests/test_lib.py::" + name + (ok ? " PASSED" : " FAILED"));
});
if (${JSON.stringify(style)} === "pytest") out.filter((t) => !t.ok).forEach((t) => console.log("FAILED tests/test_lib.py::" + t.name + " - " + t.why));
if (${JSON.stringify(style)} === "junit") fs.writeFileSync("report.xml", "<testsuite>" + out.map((t) => "<testcase classname='lib' name='" + t.name + "'>" + (t.ok ? "" : "<failure message='" + t.why + "'/>") + "</testcase>").join("") + "</testsuite>");
process.exitCode = failed ? 1 : 0;
`;
}

const TESTS = [["adds", "lib.add(2, 3) === 5"], ["subtracts", "lib.sub(5, 3) === 2"], ["multiplies", "lib.mul(2, 3) === 6"]];

const git = (dir, ...args) => execFileSync("git", ["-c", "user.name=sample", "-c", "user.email=sample@example.invalid", "-c", "core.autocrlf=false", ...args], { cwd: dir, stdio: "ignore", windowsHide: true });

/** Git keeps its objects read-only, and a folder with read-only files will not go away on Windows when the samples are done. */
function writable(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) writable(p); else fs.chmodSync(p, 0o666);
  }
}

/** A project in git: each of commits is { file: text }, laid one over the other; then the edit, not committed (null deletes). */
async function repo(kit, commits, edit = {}) {
  const dir = path.join(kit.dir, "project");
  fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  const lay = (files) => {
    for (const [f, text] of Object.entries(files)) {
      const to = path.join(dir, f);
      if (text === null) fs.rmSync(to, { force: true });
      else { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); }
    }
  };
  commits.forEach((files, i) => { lay(files); git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", `step ${i + 1}`); });
  lay(edit);
  writable(path.join(dir, ".git"));
  return dir;
}

const start = { "lib.js": GOOD, "test.js": runner(TESTS) };
const tests = { test: "{node} test.js", only: ["broken", "run", "failing", "gone", "flaky"] };

/** A program for the same-data samples: prints the lines of its input, sorted. */
const SORT = `const fs = require("fs");
const lines = fs.readFileSync(process.argv[2], "utf8").split("\\n").filter(Boolean);
console.log(lines.sort().join("\\n"));
`;
/** A program that adds a line to its input before it reads it. */
const APPEND = `const fs = require("fs");
fs.appendFileSync(process.argv[2], "seen\\n");
console.log(fs.readFileSync(process.argv[2], "utf8"));
`;
const TURNS = (name) => [name, `(() => { const p = require("path").join(__dirname, "..", ".count"); const n = (+(fs.existsSync(p) && fs.readFileSync(p, "utf8")) || 0) + 1; fs.writeFileSync(p, String(n)); return n % 2 === 1; })()`];
const UNIQUE = SORT.replace("lines.sort()", "[...new Set(lines)].sort()");
const words = Array.from({ length: 64 }, (_, i) => `item ${String((i * 7919) % 1000).padStart(3, "0")}`);
words.splice(50, 0, words[13]);  // one line twice

export default [
  {
    name: "the edit breaks one test, an old failure stays",
    make: async (kit) => [`project=${await repo(kit, [{ ...start, "lib.js": BAD_MUL }], { "lib.js": BAD_MUL.replace("a - b", "a + b") })}`],
    set: tests,
    expect: { verdict: "fault", finds: { broken: 1 } },
  },
  {
    name: "the edit mends a test",
    make: async (kit) => [`project=${await repo(kit, [{ ...start, "lib.js": BAD_MUL }], { "lib.js": GOOD })}`],
    set: tests,
    expect: { verdict: "clean" },
  },
  {
    name: "committed edit, nothing changed since",
    make: async (kit) => [`project=${await repo(kit, [start, { "lib.js": BAD_SUB }])}`],
    set: tests,
    expect: { verdict: "fault", finds: { broken: 1 } },
  },
  {
    name: "a test that changes on its own is not blamed on the edit",
    // it passes on odd runs: a counter both copies share, in the folder that holds them
    make: async (kit) => [`project=${await repo(kit, [{
      ...start,
      "test.js": runner([...TESTS, TURNS("by turns")]),
    }], { "lib.js": `// tidied\n${GOOD}` })}`],
    set: tests,
    expect: { verdict: "look", finds: { flaky: 1 } },
  },
  {
    name: "a new test that changes on its own",
    make: async (kit) => [`project=${await repo(kit, [start], { "test.js": runner([...TESTS, TURNS("by turns")]) })}`],
    set: tests,
    expect: { verdict: "look", finds: { flaky: 1 } },
  },
  {
    name: "a test taken out",
    make: async (kit) => [`project=${await repo(kit, [start], { "test.js": runner(TESTS.slice(0, 2)) })}`],
    set: tests,
    expect: { verdict: "look", finds: { gone: 1 } },
  },
  {
    name: "a new test that fails",
    make: async (kit) => [`project=${await repo(kit, [start], { "test.js": runner([...TESTS, ["divides", "lib.div(6, 3) === 2"]]) })}`],
    set: tests,
    expect: { verdict: "look", finds: { failing: 1 } },
  },
  {
    name: "the edit stops the tests from loading",
    make: async (kit) => [`project=${await repo(kit, [start], { "lib.js": `${GOOD}exports.div = (a, b) => {;\n` })}`],
    set: tests,
    expect: { verdict: "fault", finds: { run: 1 } },
  },
  {
    name: "the edit makes the tests hang",
    make: async (kit) => [`project=${await repo(kit, [start], { "lib.js": GOOD.replace("(a, b) => a + b", "(a, b) => { for (;;); }") })}`],
    set: { ...tests, seconds: 3, again: 0 },
    expect: { verdict: "fault", finds: { run: 1 } },
  },
  {
    name: "go-like test lines",
    make: async (kit) => [`project=${await repo(kit, [{ ...start, "test.js": runner(TESTS, "go") }], { "lib.js": BAD_SUB })}`],
    set: tests,
    expect: { verdict: "fault", finds: { broken: 1 } },
  },
  {
    name: "pytest lines and their summary",
    make: async (kit) => [`project=${await repo(kit, [{ ...start, "test.js": runner(TESTS, "pytest") }], { "lib.js": BAD_SUB })}`],
    set: tests,
    expect: { verdict: "fault", finds: { broken: 1 } },
  },
  {
    name: "a JUnit report",
    make: async (kit) => [`project=${await repo(kit, [{ ...start, "test.js": runner(TESTS, "junit") }], { "lib.js": BAD_SUB })}`],
    set: { ...tests, junit: "report.xml" },
    expect: { verdict: "fault", finds: { broken: 1 } },
  },
  {
    name: "the build fails now",
    make: async (kit) => [`project=${await repo(kit, [{ ...start, "build.js": "console.log('built');\n" }], { "build.js": "throw new Error('cannot build');\n" })}`],
    set: { ...tests, prepare: "{node} build.js" },
    expect: { verdict: "fault", finds: { run: 1 } },
  },
  {
    name: "same data: the edit drops a repeated line",
    make: async (kit) => [
      `project=${await repo(kit, [{ "sort.js": SORT }], { "sort.js": UNIQUE })}`,
      `data=${await kit.file("items.txt", words.join("\n") + "\n")}`,
    ],
    set: { command: "{node} sort.js {data}", only: ["differs"] },
    expect: { verdict: "fault", finds: { differs: 1 } },
  },
  {
    name: "same data: only the time and the folder differ",
    make: async (kit) => [
      `project=${await repo(kit, [{ "sort.js": `console.log("built " + Date.now() + " in " + __dirname);\n${SORT}` }],
        { "sort.js": `console.log("built " + Date.now() + " in " + __dirname);\n${SORT.replace(/lines/g, "rows")}` })}`,
      `data=${await kit.file("items.txt", words.join("\n") + "\n")}`,
    ],
    set: { command: "{node} sort.js {data}", ignore: ["built \\d+"], only: ["differs"] },
    expect: { verdict: "clean" },
  },
  {
    name: "same data: the output changes on its own",
    make: async (kit) => [`project=${await repo(kit, [{ "dice.js": "console.log(Math.random());\n" }], { "dice.js": "// tidied\nconsole.log(Math.random());\n" })}`],
    set: { command: "{node} dice.js", only: ["differs"] },
    expect: { verdict: "partly", unchecked: ["differs"] },
  },
  {
    name: "same data: the program writes into its input",
    make: async (kit) => [
      `project=${await repo(kit, [{ "add.js": APPEND }], { "add.js": `// tidied\n${APPEND}` })}`,
      `data=${await kit.file("items.txt", "first\n")}`,
    ],
    set: { command: "{node} add.js {data}", only: ["differs"] },
    expect: { verdict: "clean" },
  },
  {
    name: "same data: both versions hang",
    make: async (kit) => [`project=${await repo(kit, [{ "spin.js": "for (;;);\n" }], { "spin.js": "// tidied\nfor (;;);\n" })}`],
    set: { command: "{node} spin.js", seconds: 2, only: ["differs"] },
    expect: { verdict: "partly", unchecked: ["differs"] },
  },
  {
    name: "same data: an output outside the project",
    make: async (kit) => [`project=${await repo(kit, [{ "sort.js": SORT }], { "sort.js": UNIQUE })}`],
    set: { command: "{node} sort.js", outputs: ["../elsewhere.txt"], only: ["differs"] },
    expect: { verdict: "partly", unchecked: ["differs"] },
  },
  {
    name: "not a git folder",
    make: async (kit) => [`project=${await kit.file("plain/lib.js", GOOD)}`],
    set: tests,
    expect: { verdict: "partly", unchecked: ["broken", "run"] },
  },
  {
    name: "no test command",
    make: async (kit) => [`project=${await repo(kit, [start], { "lib.js": BAD_SUB })}`],
    set: { only: ["broken", "run"] },
    expect: { verdict: "partly", unchecked: ["broken", "run"] },
  },
  {
    name: "broken tests not asked for",
    make: async (kit) => [`project=${await repo(kit, [start], { "lib.js": BAD_SUB })}`],
    set: { ...tests, broken: false },
    expect: { verdict: "clean" },
  },
];
