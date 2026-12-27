// What a program that checks says of the work, when the scheme's author did not tell how it is read: each test or error it names is a remark of its own, known again by its name. Runs in
// the scheme's own process, as the author's code would.
import type { FlowChecked, FlowRemark } from "../../flowTypes";
import type { Ran } from "./build";

/** How test programs and compilers name what failed; the first group is its name, the second one what it says of it. */
const TESTS = [
  /^\s*not ok \d+ -? ?(.+?)(?: # .*)?$/, /^\s*(?:✖|✗|×|✘|⨯) (?!failing tests)(.+?)(?: \(?\d[\d.,]* ?m?s\)?)?$/, /^\s*● (?!Console|Test suite failed)(.+)$/, /^\s*--- FAIL: (\S+)/, /^test (.+) \.\.\. FAILED$/,
  /^FAILED (\S+)(?: - (.+))?$/, /^\s*\[?FAIL(?:ED)?\]? +(?!.*\bpassed\b)(\S.*?)(?: \[.*\])?$/, /^\s*Failed (\S.+?) \[.*\]$/,
];
const ERRORS = [
  /^(.+?[:(]\d+[:,]\d+\)?): (?:-? ?)?((?:fatal )?error\b.*)$/i,
];
const FORMS = [...TESTS, ...ERRORS], TOLD = 12_000;
const bare = (name: string) => name.replace(/[(:]\d+[:,]\d+\)?$/, "").trim();

/** Why it failed, in the lines right under its name. */
const under = (lines: string[], at: number) => { const rest = lines.slice(at + 1, at + 16), end = rest.findIndex((l) => FORMS.some((f) => f.test(l))); return (end < 0 ? rest : rest.slice(0, end)).find((l) => /error\b|assert|expected|panic|exception/i.test(l))?.trim(); };

/** Every failure once. */
function named(text: string): { name: string; says?: string; check: string }[] {
  const out = new Map<string, { name: string; says?: string; check: string }>(), lines = text.split("\n");
  for (const [i, line] of lines.entries()) for (const form of FORMS) {
    const m = form.exec(line);
    if (!m) continue;
    const says = m[2]?.trim() ?? under(lines, i), name = m[2] && /error/i.test(m[2]) && /[:(]\d+[:,]\d+\)?$/.test(m[1]) ? `${bare(m[1])}: ${says}` : m[1].trim();
    if (!out.has(name)) out.set(name, { name, check: TESTS.includes(form) ? "tests" : "errors", ...(says ? { says } : {}) });
    break;
  }
  return [...out.values()];
}

/** ran: what the program did. An exit code other than 0 without a name of what failed is one remark by itself; no exit code at all says nothing of the work. What failed before and is not named
 *  now is mended only when it was looked at again: not when the build broke before the tests began, or the beginning of what was said is lost. */
export function failures(ran: Ran): { text: string; points: FlowRemark[]; checked: FlowChecked[] } {
  if (ran.timedOut || ran.code === null) throw new Error(ran.timedOut ? `The program did not end in time (${ran.seconds} s).` : "The program was stopped from outside.");
  const all = ran.ok ? [] : named(ran.text), last = ran.text.split("\n").filter((l) => l.trim());
  const points = ran.ok ? [] : all.length ? all.map(({ name, says, check }): FlowRemark => ({ what: name, key: name, check, ...(says ? { cause: says } : {}) }))
    : [{ what: `It ended with code ${ran.code}`, key: "", check: "code", cause: last.find((l) => /error|fail|exception/i.test(l)) ?? last.at(-1) ?? "" }];
  const has = (check: string) => all.some((x) => x.check === check), checked = ran.ok ? ["tests", "errors", "code"] : ran.cut || !all.length ? [] : has("tests") ? ["tests", "errors", "code"] : ["errors", "code"];
  return { text: ran.text.slice(-TOLD) || `(it said nothing, exit code ${ran.code})`, points, checked: checked.map((check) => ({ check })) };
}
