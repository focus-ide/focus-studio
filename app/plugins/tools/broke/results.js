// Which tests passed and which failed, read from what a test run printed (or from a JUnit XML file it wrote).
// Each kind of runner has its own line; none of them needs to be told which runner it is.

const PASS = "pass", FAIL = "fail", SKIP = "skip";

/** [pattern, name group, how the state reads from the match] for the lines runners print one test at a time. */
const LINES = [
  // TAP: node --test, tape, mocha --reporter tap, prove …
  [/^(\s*)(not )?ok\s+\d+(?:\s+-)?\s*(.*?)(?:\s*#\s*(skip|todo)\b.*)?$/i, 3, (m) => (m[4] ? SKIP : m[2] ? FAIL : PASS)],
  // pytest -rA or -v
  // pytest -v or -rA; -v and the summary of -rA tell of one test twice: the same name is the same test there
  [/^(PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS)\s+(\S+)/, 2, (m) => state(m[1]), "merge"],
  [/^(\S+::\S+)\s+(PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS)\b/, 1, (m) => state(m[2]), "merge"],
  // go test -v
  [/^\s*--- (PASS|FAIL|SKIP):\s+(\S+)/, 2, (m) => state(m[1])],
  // cargo test
  [/^test\s+(\S+)\s+\.\.\.\s+(ok|FAILED|ignored)\b/, 1, (m) => state(m[2])],
  // dotnet test with normal verbosity
  [/^\s*(Passed|Failed|Skipped)\s+(\S.*?)\s+\[\s*<?\s*\d+(?:\.\d+)?\s*m?s\]\s*$/, 2, (m) => state(m[1])],
  // jest and vitest, verbose
  [/^\s*(?:✓|√|✔)\s+(.+?)(?:\s+\(\d+(?:\.\d+)?\s*m?s\))?\s*$/, 1, () => PASS],
  [/^\s*(?:✕|×|✗|✖)\s+(.+?)(?:\s+\(\d+(?:\.\d+)?\s*m?s\))?\s*$/, 1, () => FAIL],
];

function state(word) {
  const w = word.toLowerCase();
  if (["passed", "pass", "ok", "xfail"].includes(w)) return PASS;
  if (["skipped", "skip", "ignored"].includes(w)) return SKIP;
  return FAIL;
}

/** Adds a test, a second one of the same name gets a number: two tests named alike are still two. */
function put(map, name, value) {
  let key = name.trim() || "(no name)", k = 2;
  while (map.has(key)) key = `${name.trim()} (${k++})`;
  map.set(key, value);
}

/** From printed lines: Map name -> { state, at } (at: the line it was told on, for showing what it said). */
export function fromLines(text) {
  const out = new Map(), lines = text.split(/\r?\n/);
  lines.forEach((line, at) => {
    for (const [re, group, how, merge] of LINES) {
      const m = re.exec(line);
      if (!m) continue;
      const had = merge && out.get(m[group].trim());
      if (had) { if (how(m) === FAIL && had.state !== FAIL) Object.assign(had, { state: FAIL, at }); }
      else put(out, m[group], { state: how(m), at });
      break;
    }
  });
  return { tests: out, lines };
}

const attr = (tag, name) => { const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag); return m ? m[1] ?? m[2] : undefined; };
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** From a JUnit XML report: Map name -> { state, say } (say: the first line of its failure). */
export function fromJunit(xml) {
  const out = new Map(), re = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const tag = m[1], body = m[3] ?? "", cls = attr(tag, "classname"), name = unescape(attr(tag, "name") ?? "");
    const failed = /<(failure|error)\b/.test(body), skipped = /<skipped\b/.test(body);
    const fail = /<(?:failure|error)\b([^>]*)>([^<]*)/.exec(body), say = failed ? unescape(attr(fail?.[1] ?? "", "message") ?? fail?.[2] ?? "") : "";
    put(out, cls ? `${unescape(cls)} > ${name}` : name, { state: failed ? FAIL : skipped ? SKIP : PASS, say: say.split(/\r?\n/)[0].trim() });
  }
  return out;
}

/** The few lines a failed test printed right after its own line: what it says went wrong. */
export function told(lines, at, most = 3) {
  const out = [];
  for (let k = at + 1; k < lines.length && out.length < most; k++) {
    const l = lines[k];
    if (!l.trim()) continue;
    if (LINES.some(([re]) => re.test(l))) break;  // the next test
    out.push(l.trim());
  }
  return out.join(" | ").slice(0, 200);
}

export { PASS, FAIL, SKIP };
