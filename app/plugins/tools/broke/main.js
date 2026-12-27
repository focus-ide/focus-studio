// What an edit broke. The project is copied twice (versions.js): as it was at a commit and as it is now. The tests run in
// both, again when the two disagree, so that a test which changes on its own is told from one the edit broke. A command can
// also be run by both on the same data; where their outputs part, the data is cut down to a short example that still parts them.
import fs from "node:fs";
import path from "node:path";
import { versions, command, fill, Cannot } from "../_lib/versions.js";
import { fromLines, fromJunit, told, PASS, FAIL } from "./results.js";

const TESTS = ["broken", "flaky", "gone", "failing", "run"];
const ALL = [...TESTS, "differs"];

export async function run(job) {
  const tests = TESTS.some((id) => job.on(id)) && job.set.test.trim() !== "", same = job.on("differs") && job.set.command.trim() !== "";
  if (!job.set.test.trim()) for (const id of TESTS) job.unchecked(id, "no-test");
  if (!job.set.command.trim()) job.unchecked("differs", "no-run");
  if (!tests && !same) return;
  const given = job.files.project[0], project = fs.statSync(given).isDirectory() ? given : path.dirname(given);
  let v;
  try { v = await versions(project, job.set.base.trim(), job.set.share); } catch (e) {
    if (!(e instanceof Cannot)) throw e;
    for (const id of ALL) job.unchecked(id, e.message);
    return;
  }
  try {
    job.fact("base", undefined, undefined, v.base);
    job.fact("changed", v.changed);
    for (const n of v.notes) job.fact(n, undefined, undefined, { names: [...v.shared, ...v.refused].join(", ") });
    if (!(await prepare(job, v))) return;
    if (tests) await compareTests(job, v);
    if (same) await compareOutputs(job, v);
  } finally { await v.remove(); }
}

/** The last lines a command printed: what it said when it failed. */
function tail(r, most = 3) {
  const lines = `${r.err}\n${r.out}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.slice(-most).join(" | ").slice(0, 240);
}

const secs = (ms) => Math.round(ms / 100) / 10;

/** The command that readies both copies (install, build). False: nothing else can be compared. */
async function prepare(job, v) {
  const line = job.set.prepare.trim();
  if (!line) return true;
  const [o, n] = [await command(fill(line), v.old, job.set.seconds), await command(fill(line), v.now, job.set.seconds)];
  const bad = (r) => r.code !== 0 || r.late;
  if (o.missing && n.missing) return none(job, "no-program");
  if (!bad(o) && bad(n)) {
    job.find("run", { say: n.late ? "run.prepareLate" : "run.prepare", vars: { said: tail(n), seconds: job.set.seconds }, place: line });
    return none(job, "prepare-new", ["run"]);
  }
  if (bad(o) && bad(n)) { job.fact("prepareBoth", undefined, undefined, { said: tail(n) }); return none(job, "prepare-both"); }
  if (bad(o)) return none(job, "prepare-old");
  return true;
}

function none(job, why, except = []) {
  for (const id of ALL) if (!except.includes(id)) job.unchecked(id, why);
  return false;
}

/** One run of the tests in a copy: what the command did and which tests it told of. */
async function suite(job, v, side) {
  const dir = v[side], report = job.set.junit.trim() && inside(dir, job.set.junit.trim());
  if (report) fs.rmSync(report, { force: true });
  const r = await command(fill(job.set.test, fresh(v, side, job.files.data)), dir, job.set.seconds);
  if (report) {
    const xml = fs.existsSync(report) ? fs.readFileSync(report, "utf8") : "";
    return { ...r, tests: fromJunit(xml), lines: [] };
  }
  return { ...r, ...fromLines(`${r.out}\n${r.err}`) };
}

/** Do two runs disagree in anything that matters? */
function disagree(a, b) {
  if ((a.code === 0) !== (b.code === 0) || a.late !== b.late) return true;
  for (const [name, t] of a.tests) if (b.tests.get(name)?.state !== t.state) return true;
  for (const name of b.tests.keys()) if (!a.tests.has(name)) return true;
  return false;
}

async function compareTests(job, v) {
  if (job.set.junit.trim() && !(inside(v.old, job.set.junit.trim()) && inside(v.now, job.set.junit.trim()))) { for (const id of TESTS) job.unchecked(id, "outside"); return; }
  const old = [await suite(job, v, "old")], now = [await suite(job, v, "now")];
  if (old[0].missing && now[0].missing) { for (const id of TESTS) job.unchecked(id, "no-program"); return; }
  // when they disagree, both run again, in turns, so that what changes on its own shows itself
  if (disagree(old[0], now[0])) for (let k = 0; k < job.set.again; k++) {
    const pair = k % 2 ? [[old, "old"], [now, "now"]] : [[now, "now"], [old, "old"]];
    for (const [runs, side] of pair) runs.push(await suite(job, v, side));
  }
  const median = (rs) => rs.map((r) => r.ms).sort((a, b) => a - b)[rs.length >> 1];
  job.fact("tests", undefined, undefined, { old: old[0].tests.size, now: now[0].tests.size, runs: old.length });
  job.fact("seconds", undefined, undefined, { old: secs(median(old)), now: secs(median(now)) });
  if ([...old, ...now].some((r) => r.cut)) job.fact("note.cut");
  const read = old.some((r) => r.tests.size) || now.some((r) => r.tests.size);
  if (!read) for (const id of ["broken", "flaky", "gone", "failing"]) job.unchecked(id, job.set.junit.trim() ? "no-report" : "no-tests-read");
  const blamed = read ? judgeTests(job, old, now) : 0;
  judgeRun(job, old, now, blamed);
}

/** What each test did in every run of each side, and what that makes it. Returns how many failures the edit is blamed for. */
function judgeTests(job, old, now) {
  const names = new Set([...old, ...now].flatMap((r) => [...r.tests.keys()]));
  const nowRead = now.some((r) => r.tests.size), out = { broken: [], flaky: [], gone: [], failing: [] };
  let fixed = 0, both = [];
  for (const name of names) {
    const o = count(old, name), n = count(now, name);
    if (o.pass + o.fail === 0 && n.pass + n.fail === 0) continue;  // skipped on both sides
    if (n.pass + n.fail === 0) { if (nowRead) out.gone.push({ name, skipped: n.skip > 0 }); continue; }
    if (o.pass + o.fail === 0) {
      if (n.fail && n.pass) out.flaky.push({ name, o, n });
      else if (n.fail) out.failing.push({ name, said: said(now, name) });
      continue;
    }
    // broken: passed in every old run and failed in every new one; skipped or missing in some run is not "every"
    if (o.pass === old.length && n.fail === now.length) out.broken.push({ name, said: said(now, name), runs: n.fail });
    else if ((o.pass && o.fail) || (n.pass && n.fail) || (o.pass && n.fail)) out.flaky.push({ name, o, n });
    else if (o.fail && n.pass) fixed++;
    else if (o.fail && n.fail) both.push(name);
  }
  for (const [id, list] of Object.entries(out)) tell(job, id, list);
  if (fixed) job.fact("fixed", fixed);
  if (both.length) job.fact("failBoth", both.length, undefined, { names: both.slice(0, 5).join("; ") });
  return out.broken.length + out.failing.length;
}

function count(runs, name) {
  const c = { pass: 0, fail: 0, skip: 0, runs: runs.length };
  for (const r of runs) {
    const s = r.tests.get(name)?.state;
    if (s === PASS) c.pass++; else if (s === FAIL) c.fail++; else if (s) c.skip++;
  }
  return c;
}

/** What a failed test said, from the first run of the new side where it failed. */
function said(runs, name) {
  for (const r of runs) {
    const t = r.tests.get(name);
    if (t?.state === FAIL) return t.say ?? told(r.lines, t.at);
  }
  return "";
}

function tell(job, id, list) {
  for (const x of list) {
    const vars = { name: x.name, said: x.said ?? "", runs: x.runs ?? 1 };
    if (x.o) Object.assign(vars, { oldFail: x.o.fail, oldRuns: x.o.runs, nowFail: x.n.fail, nowRuns: x.n.runs });
    job.find(id, { say: x.skipped ? `${id}.skipped` : undefined, vars, place: x.name, key: x.name });
  }
}

/** The test command as a whole: it passed before and fails or hangs now, and no test of it says why. */
function judgeRun(job, old, now, blamed) {
  const ok = (r) => r.code === 0 && !r.late, okOld = old.some(ok), okNow = now.some(ok);
  if (now.every((r) => r.late) && !old.every((r) => r.late))
    return job.find("run", { say: "run.late", vars: { seconds: job.set.seconds, old: secs(Math.max(...old.filter((r) => !r.late).map((r) => r.ms))) }, place: job.set.test });
  if (okOld && !okNow) {
    const empty = now.every((r) => !r.tests.size) && old.some((r) => r.tests.size);
    if (empty || !blamed) job.find("run", { say: empty ? "run.empty" : "run.say", vars: { code: now[0].code, said: tail(now[0]) }, place: job.set.test });
  } else if (!okOld && !okNow) job.fact("runBoth", undefined, undefined, { code: now[0].code, said: tail(now[0]) });
}

// ---- the same data through both versions ----

/** What a run printed, with what may differ without meaning anything taken out: where the copies lie, and set.ignore. */
function plain(text, v, ignore) {
  let t = text.replace(/\r\n?/g, "\n");
  const swap = (dir, word) => { for (const d of [dir, dir.replace(/\\/g, "/")]) t = t.split(d).join(word); };
  for (const side of ["old", "now"]) swap(path.join(v.dir, "data", side), "<data>");  // each side's own copy of the data
  for (const dir of [v.old, v.now, v.dir]) swap(dir, "<project>");
  for (const re of ignore) t = t.replace(re, "…");
  return t.split("\n").map((l) => l.trimEnd()).join("\n").trimEnd();
}

/** One run of set.command in a copy, on its own fresh copy of the data: what it printed and the files it was to write, as one text. */
async function produce(job, v, side, files, ignore) {
  const dir = v[side], outs = job.set.outputs.map((f) => inside(dir, f));
  for (const f of outs) fs.rmSync(f, { force: true });
  const r = await command(fill(job.set.command, fresh(v, side, files)), dir, job.set.seconds);
  const parts = [plain(r.out, v, ignore)];
  job.set.outputs.forEach((f, i) => parts.push(`--- ${f}\n${fs.existsSync(outs[i]) ? plain(fs.readFileSync(outs[i], "utf8"), v, ignore) : "(none)"}`));
  parts.push(`--- exit ${r.late ? "late" : r.code}`);
  return { text: parts.join("\n"), missing: r.missing, cut: r.cut, late: r.late, code: r.code };
}

/** The first line where two outputs part, with what each has there. */
function parting(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  const cut = (s) => (s === undefined ? "(end)" : s.length > 160 ? `${s.slice(0, 160)}…` : s);
  return { line: i + 1, old: cut(x[i]), now: cut(y[i]) };
}

async function compareOutputs(job, v) {
  let ignore;
  try { ignore = job.set.ignore.map((s) => new RegExp(String(s), "g")); } catch { return job.unchecked("differs", "bad-ignore"); }
  if (job.set.outputs.some((f) => !inside(v.old, f) || !inside(v.now, f))) return job.unchecked("differs", "outside");
  const run = (side, files) => produce(job, v, side, files, ignore);
  for (const files of job.files.data.length ? job.files.data.map((f) => [f]) : [[]]) {
    const [o, n] = [await run("old", files), await run("now", files)];
    if (o.missing && n.missing) return job.unchecked("differs", "no-program");
    if (o.cut || n.cut) { job.unchecked("differs", "cut"); continue; }
    if (o.late && n.late) { job.unchecked("differs", "late"); continue; }
    if (o.text === n.text) continue;
    const [o2, n2] = [await run("old", files), await run("now", files)];
    const file = files.length ? path.basename(files[0]) : "";
    if (o2.text !== o.text || n2.text !== n.text) {
      const p = parting(o.text, o2.text !== o.text ? o2.text : n2.text);
      job.fact("unsteady.fact", undefined, undefined, { file, line: p.line, old: p.old, now: p.now });
      job.unchecked("differs", "unsteady");
      continue;
    }
    const p = parting(o.text, n.text), vars = { file: file || job.set.command, ...p };
    const small = files.length === 1 && !o.late && !n.late ? await shrink(job, v, files[0], run, o, n) : null;
    if (small) Object.assign(vars, { lines: small.lines, of: small.of, example: small.name });
    job.find("differs", { say: small ? "differs.cut" : "differs.say", vars, place: file || job.set.command });
  }
}

/** The data cut down, line by line, while old and new still part on it and each still ends as it did on the whole
 *  (an input cut so short that both fail to read it is no example): delta debugging, in the time set.shrink allows. */
async function shrink(job, v, file, run, o0, n0) {
  const bytes = fs.readFileSync(file);
  if (bytes.subarray(0, 8192).includes(0)) return null;  // not text
  const text = bytes.toString("utf8"), end = text.endsWith("\n") ? "\n" : "", whole = text.replace(/\n$/, "").split("\n");
  if (whole.length < 2) return null;
  const until = Date.now() + job.set.shrink * 1000, probe = path.join(v.dir, "probe", path.basename(file));
  fs.mkdirSync(path.dirname(probe), { recursive: true });
  const parts = async (lines) => {
    fs.writeFileSync(probe, lines.join("\n") + end);
    const [o, n] = await Promise.all([run("old", [probe]), run("now", [probe])]);
    return o.text !== n.text && o.code === o0.code && n.code === n0.code && !o.late && !n.late && !o.cut && !n.cut;
  };
  let lines = whole, n = 2;
  while (lines.length >= 2 && Date.now() < until) {
    const size = Math.ceil(lines.length / n), pieces = [];
    for (let i = 0; i < lines.length; i += size) pieces.push([i, i + size]);
    let cut = null;
    for (const [a, b] of pieces) if (Date.now() < until && (await parts(lines.slice(a, b)))) { cut = lines.slice(a, b); n = 2; break; }
    if (!cut && pieces.length > 2) for (const [a, b] of pieces) {
      const rest = [...lines.slice(0, a), ...lines.slice(b)];
      if (Date.now() < until && (await parts(rest))) { cut = rest; n = Math.max(n - 1, 2); break; }
    }
    if (cut) { lines = cut; continue; }
    if (n >= lines.length) break;
    n = Math.min(lines.length, n * 2);
  }
  if (lines.length === whole.length) return null;
  const name = `example-${path.basename(file)}`;
  await job.file(name, lines.join("\n") + end);
  return { lines: lines.length, of: whole.length, name };
}

// ---- paths ----

/** A path the settings name inside a copy, or null when it would leave it (by "..", by being absolute, or through a shared folder). */
function inside(dir, rel) {
  const s = String(rel);
  if (!s || path.isAbsolute(s) || s.split(/[\\/]/).includes("..")) return null;
  const to = path.resolve(dir, s);
  let up = path.dirname(to);
  while (!fs.existsSync(up)) up = path.dirname(up);
  const real = fs.realpathSync(up), top = fs.realpathSync(dir);
  return real === top || real.startsWith(top + path.sep) ? to : null;
}

/** The data files as a fresh copy for one run of one side: what a program writes into its input stays with that run. */
function fresh(v, side, files) {
  return files.map((f, i) => {
    const to = path.join(v.dir, "data", side, String(i), path.basename(f));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(f, to);
    return to;
  });
}
