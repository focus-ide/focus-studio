// What a program that checks says of the work, when the scheme's author did not tell how it is read: each test or error it names is a remark of its own, known again by its name. Runs in
// the scheme's own process, as the author's code would.
import type { FlowChecked, FlowRemark } from "../../flowTypes";
import type { Ran } from "./build";

interface Failed { name: string; says?: string; check: "tests" | "errors" }

/** How test programs name in one line what failed; the first group is its name, the second one what it says of it. */
const TESTS = [
  /^test (.+) \.\.\. FAILED$/, /^FAILED (?!\()(\S+?(?:\[.*?\])?)(?: - (.+))?$/, /^ERROR (\S+::\S+?(?:\[.*?\])?)(?: - (.+))?$/, /^(?:FAIL|ERROR): (.+ \(.+\))$/, /^rspec \S+ # (.+)$/, /^\d+\) (\S+::\S.*)$/, /^(\S.* > .+) FAILED$/,
  /^\s*\d+ - (.+) \((?:Failed|Timeout|Not Run|SEGFAULT)\)$/, /^\s*Failed (\S.+?) \[.*\]$/, /^\s*\[?FAIL(?:ED)?\]? +(?!\(|.*\bpassed\b)(\S.*?)(?: \[.*\])?$/,
];
/** The same of compilers: the place, and what is wrong there. */
const ERRORS = [/^(.+?[:(]\d+[:,]\d+\)?)(?::| -) (?:-? ?)?((?:fatal )?error\b.*)$/i, /^(\S+\.go:\d+:\d+): (.+)$/];
const TAP = /^(\s*)(not )?ok \d+(?: -)? ?(.*?)(?:\s+#\s*(.*))?$/, TICK = /^(\s*)(?:(✔|✓|√)|✖|✗|×|✘|⨯|✕) (?!failing tests)(.+?)(?: \(?\d[\d.,]* ?m?s\)?)?$/, GO = /^\s*--- FAIL: (\S+)/, JEST = /^\s*● (?!Console)(.*[^:\s])\s*$/;
/** A test that is named as passed, besides those of TAP and with a tick. */
const PASSED = [/^test (.+) \.\.\. ok$/, /^(\S+::\S+?(?:\[.*?\])?) PASSED\b/, /^(.+ \(.+\)) \.\.\. ok$/, /^\s*Passed (\S.+?) \[.*\]$/];
/** The head Jest and Vitest put over what failed in a file. */
const FILE = /^\s*FAIL\s+(\S+\.\w+)(?: \(.*\)| \[.*\])?$/, RUSTC = /^(error(?:\[\w+\])?: .+)$/;
const FORMS = [...TESTS, ...ERRORS, TICK, GO, JEST, FILE, RUSTC, /^\s*not ok \d/];
/** A command that itself runs only some of the tests, those that are touched or failed the last time. */
const SOME = /^--(?:only-?changed|changed\w*|only-?failures|lf|last-?failed|find-?related-?tests)(?:=|$)/i;
const TOLD = 12_000;
const bare = (name: string) => name.replace(/[(:]\d+[:,]\d+\)?$/, "").trim();

/** Why it failed, in the lines right under its name. */
const under = (lines: string[], at: number) => { const rest = lines.slice(at + 1, at + 16), end = rest.findIndex((l) => FORMS.some((f) => f.test(l))); return (end < 0 ? rest : rest.slice(0, end)).find((l) => /error\b|assert|expected|panic|exception|\bgot\b|!=/i.test(l))?.trim(); };

/** Results that stand in one another by their indent, the outer one after the inner ones: only the innermost are tests by themselves. named: the outer one's name goes before theirs. */
class Nest {
  private all: { indent: number; name: string; failed: boolean; says?: string }[] = [];
  private readonly outer = new Set<string>();
  constructor(private readonly named: boolean) {}
  take(indent: number, name: string, failed: boolean, says?: string) {
    const inner = this.all.filter((x) => x.indent > indent);
    this.all = this.all.filter((x) => x.indent <= indent);
    if (inner.length) this.outer.add(name);
    this.all.push(...(inner.length ? inner.map((x) => ({ ...x, indent, name: this.named ? `${name} > ${x.name}` : x.name })) : [{ indent, name, failed, says }]));
  }
  tests(failed: boolean) { return this.all.filter((x) => x.failed === failed && !this.outer.has(x.name)); }
}

/** Every failure once, and the names of what passed. */
function named(text: string): { failed: Failed[]; passed: string[] } {
  const out = new Map<string, Failed>(), passed = new Set<string>(), lines = text.split("\n"), tap = new Nest(true), ticks = new Nest(false), files = new Map<string, string | undefined>(), told = new Set<string>();
  const add = (name: string, check: Failed["check"], says?: string) => { if (name && !out.has(name)) out.set(name, { name, check, ...(says ? { says } : {}) }); };
  // the whole names of Jest and Vitest are there: the lines with a cross name the same tests by their last word
  const whole = lines.some((l) => JEST.test(l) || /^\s*FAIL\s+\S+\.\w+ > /.test(l));
  let file = "", go: string[] = [], mocha = false;
  for (const [i, line] of lines.entries()) {
    let m = TAP.exec(line);
    if (m) { if (!/^(?:todo|skip)/i.test(m[4] ?? "")) tap.take(m[1].length, m[3], !!m[2], m[2] && under(lines, i)); continue; }
    if ((m = TICK.exec(line))) { if (!whole) ticks.take(m[1].length, m[3], !m[2], m[2] ? undefined : under(lines, i)); continue; }
    for (const f of PASSED) if ((m = f.exec(line))) passed.add(m[1]);
    if ((m = FILE.exec(line))) { file = m[1]; if (!files.has(file)) files.set(file, under(lines, i)); continue; }
    if (/^\s*PASS\s/.test(line)) file = "";
    if ((m = JEST.exec(line))) {
      if (/^Test suite failed to run/.test(m[1])) files.set(file, under(lines, i)); else { told.add(file); add(file ? `${file} › ${m[1].trim()}` : m[1].trim(), "tests", under(lines, i)); }
      continue;
    }
    if ((m = GO.exec(line))) { go.push(m[1]); add(m[1], "tests", under(lines, i)); continue; }
    if ((m = /^FAIL\t(\S+)(?:\t| (\[.*\]))/.exec(line))) { // its package, told after its tests
      for (const name of go) { const x = out.get(name)!; out.delete(name); add(`${m[1]} ${name}`, "tests", x.says); }
      go = [];
      if (m[2]) add(m[1], "errors", m[2]);
      continue;
    }
    if (/^\s+\d+ failing$/.test(line)) { mocha = true; continue; }
    if (mocha && (m = /^\s+\d+\) (.+)$/.exec(line))) { // the suites and the test stand under one another, the last one with a colon
      const parts = [m[1]];
      while (!parts.at(-1)!.endsWith(":") && parts.length < 8 && lines[i + parts.length]?.trim()) parts.push(lines[i + parts.length].trim());
      if (parts.at(-1)!.endsWith(":")) add(parts.join(" > ").slice(0, -1), "tests", under(lines, i + parts.length - 1));
      continue;
    }
    if ((m = RUSTC.exec(line))) { const at = /^\s*--> (.+?):\d+:\d+$/.exec(lines[i + 1] ?? ""); if (at) add(`${at[1]}: ${m[1]}`, "errors", m[1]); continue; }
    if ((m = /^ERROR (?:collecting )?([^\s:]+)(?: - (.+))?$/.exec(line))) { add(m[1], "errors", m[2]); continue; }
    const test = TESTS.find((f) => f.test(line)), error = test ? undefined : ERRORS.find((f) => f.test(line));
    if (test) { m = test.exec(line)!; add(m[1].trim(), "tests", m[2]?.trim() ?? under(lines, i)); } else if (error) { m = error.exec(line)!; add(`${bare(m[1])}: ${m[2].trim()}`, "errors", m[2].trim()); }
  }
  for (const x of [...tap.tests(true), ...ticks.tests(true)]) add(x.name, "tests", x.says);
  for (const x of [...tap.tests(false), ...ticks.tests(false)]) passed.add(x.name);
  for (const [name, says] of files) if (!told.has(name)) add(name, "tests", says);
  return { failed: [...out.values()].filter((x) => ![...out.keys()].some((y) => y.startsWith(`${x.name}/`))), passed: [...passed].filter((x) => !out.has(x)) }; // (a test of Go is named with those inside it)
}

/** ran: what the program did; argv: how it was called. An exit code other than 0 without a name of what failed is one remark by itself; no exit code at all says nothing of the work. A code 0 beside
 *  names of what failed is the code of something else, a pipe or a script. What failed before is mended when it is named as passed now, or when all was run, ended well and nothing of what was said is
 *  lost; in every other case it was not looked at. */
export function failures(ran: Ran, argv: string[] = []): { text: string; points: (Omit<FlowRemark, "hard"> & { hard?: boolean })[]; checked: FlowChecked[] } {
  if (ran.timedOut || ran.code === null) throw new Error(ran.timedOut ? `The program did not end in time (${ran.seconds} s).` : "The program was stopped from outside.");
  const { failed, passed } = named(ran.text), last = ran.text.split("\n").filter((l) => l.trim()), text = ran.text.slice(-TOLD) || `(it said nothing, exit code ${ran.code})`, some = failed.slice(0, 5).map((x) => x.name).join("; ");
  const checked: FlowChecked[] = [...(ran.ok && !failed.length ? ["code", ...(ran.cut || argv.some((x) => SOME.test(x)) ? [] : ["tests", "errors"])] : []).map((check) => ({ check })), ...passed.map((key) => ({ check: "tests", key }))];
  if (ran.ok) return { text, points: failed.length ? [{ what: `It ended with code 0, and yet names what failed: ${some}`, key: "ends well", check: "code", cause: some, hard: false }] : [], checked };
  if (!failed.length) return { text, points: [{ what: `It ended with code ${ran.code}`, key: "", check: "code", cause: last.find((l) => /error|fail|exception/i.test(l)) ?? last.at(-1) ?? "" }], checked };
  return { text, points: failed.map(({ name, says, check }): FlowRemark => ({ what: name, key: name, check, ...(says ? { cause: says } : {}) })), checked };
}
