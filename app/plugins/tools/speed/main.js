// Is the new version faster or slower than the old one, and can that be told at all? Both versions are copied (versions.js),
// warmed up, then timed in turns (old-new, new-old, ...), so that a machine getting slower or faster weighs on both alike.
// The answer is a range: from the paired ratios of the runs, a sign-test interval for their median, never one number.
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { versions, command, fill, Cannot } from "../_lib/versions.js";

const ALL = ["slower", "unclear", "drift", "busy"];

class Stop extends Error { constructor(why, vars) { super(why); this.vars = vars; } }

export async function run(job) {
  if (!ALL.some((id) => job.on(id))) return;
  if (!job.set.command.trim()) return none(job, "no-command");
  let metric = null;
  if (job.set.metric) try { metric = new RegExp(job.set.metric); } catch { return none(job, "bad-metric"); }
  const given = job.files.project[0], project = fs.statSync(given).isDirectory() ? given : path.dirname(given);
  let v;
  try { v = await versions(project, job.set.base.trim(), job.set.share); } catch (e) {
    if (e instanceof Cannot) return none(job, e.message);
    throw e;
  }
  try {
    job.fact("base", undefined, undefined, v.base);
    for (const n of v.notes) job.fact(n, undefined, undefined, { names: [...v.shared, ...v.refused].join(", ") });
    job.fact("machine", undefined, undefined, { cores: os.cpus().length, cpu: os.cpus()[0]?.model.trim() ?? "" });
    await measure(job, v, metric);
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    none(job, e.message);
    if (e.vars) job.fact(`${e.message}.fact`, undefined, undefined, e.vars);
  } finally { await v.remove(); }
}

function none(job, why) { for (const id of ALL) job.unchecked(id, why); }

/** The last lines a command printed: what it said when it failed. */
const tail = (r) => `${r.err}\n${r.out}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-3).join(" | ").slice(0, 240);

/** CPU time the whole machine spent, all cores together. */
function cpu() {
  let busy = 0, all = 0;
  for (const c of os.cpus()) { const t = c.times, sum = t.user + t.nice + t.sys + t.irq + t.idle; all += sum; busy += sum - t.idle; }
  return { busy, all };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** How busy the machine is while nothing of ours runs: a short pause between runs, in % of all its cores. */
async function quiet(ms) {
  const a = cpu();
  await sleep(ms);
  const b = cpu();
  return b.all > a.all ? (100 * (b.busy - a.busy)) / (b.all - a.all) : 0;
}

async function measure(job, v, metric) {
  const line = job.set.prepare.trim();
  if (line) for (const side of ["old", "now"]) {
    const r = await command(fill(line), v[side], job.set.limit);
    if (r.missing) throw new Stop("no-program");
    if (r.code !== 0 || r.late) throw new Stop(`prepare-${side === "now" ? "new" : "old"}`, { said: tail(r) });
  }
  // set.seconds is for warm-up and timing; it starts after set.prepare
  const until = Date.now() + job.set.seconds * 1000, left = () => (until - Date.now()) / 1000;
  const times = { old: [], now: [] }, busy = [];
  // one timed run; null: the time set.seconds gives ran out during it, and it does not count
  const once = async (side) => {
    if (left() <= 0) return null;
    const data = fresh(v, side, job.files.data), cap = Math.min(job.set.limit, left());
    if (cap <= 0) return null;
    const r = await command(fill(job.set.command, data), v[side], cap);
    if (r.missing) throw new Stop("no-program");
    if (r.late && cap < job.set.limit) return null;
    if (r.code !== 0 || r.late) throw new Stop(`fails-${side === "now" ? "new" : "old"}`, { said: r.late ? `> ${job.set.limit} s` : tail(r) });
    if (!metric) return r.ms;
    if (r.cut) throw new Stop("cut");
    const m = metric.exec(`${r.out}\n${r.err}`), x = m && Number(m[1] ?? m[0]);
    if (!Number.isFinite(x) || x <= 0) throw new Stop("no-metric", { said: tail(r) });
    return x;
  };
  // warm-up runs count against set.seconds too
  warm: for (let k = 0; k < job.set.warmup; k++) for (const side of ["old", "now"]) if ((await once(side)) === null) break warm;
  // in turns: old-new, new-old, ... so that neither always runs first; a pair cut short is dropped whole
  for (let i = 0; i < job.set.runs && left() > 0; i++) {
    const pair = {};
    for (const side of i % 2 ? ["now", "old"] : ["old", "now"]) {
      pair[side] = await once(side);
      if (pair[side] === null) break;
      if (job.on("busy") && left() > 0) busy.push(await quiet(Math.min(job.set.pause, left() * 1000)));
    }
    if (pair.old == null || pair.now == null) break;
    for (const side of ["old", "now"]) times[side].push(pair[side]);
  }
  judge(job, times, busy, metric ? job.set.unit : "ms");
}

/** The data files as a fresh copy for one run of one side, made before the clock starts: what a program writes into its input stays with that run. */
function fresh(v, side, files) {
  return files.map((f, i) => {
    const to = path.join(v.dir, "data", side, String(i), path.basename(f));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(f, to);
    return to;
  });
}

/** The sign-test interval for the median of xs at the given confidence: [low, high] or null when there are too few. */
function interval(xs, confidence) {
  const s = [...xs].sort((a, b) => a - b), n = s.length, tail = (1 - confidence / 100) / 2;
  // P(X <= k) for X ~ Binomial(n, 1/2), step by step
  let p = 0.5 ** n, cum = p, k = 0;
  if (!n || cum > tail) return null;
  while (k + 1 < n) { p = (p * (n - k)) / (k + 1); if (cum + p > tail) break; cum += p; k++; }
  return [s[k], s[n - 1 - k]];
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const quart = (xs, q) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];
/** A log ratio as a change in %, not rounded: judged as it is, rounded only to be shown. */
const pct = (x) => (Math.exp(x) - 1) * 100;
/** Enough digits to tell apart what is compared: three significant ones. */
const shown = (x) => Number(x.toPrecision(3));
const EPS = 1e-12;

/** How far a log ratio may go either way and still be within least %: EPS keeps a ratio of exactly 1 ± least from tipping
 *  over by rounding; 100% and more faster cannot be, so there is no lower bound then. */
function bounds(least) {
  return { up: Math.log1p(least / 100) + EPS, down: least >= 100 ? -Infinity : Math.log1p(-least / 100) - EPS };
}

function judge(job, times, busy, unit) {
  const n = Math.min(times.old.length, times.now.length);
  job.fact("runs", undefined, undefined, { n, warmup: job.set.warmup });
  for (const side of ["old", "now"]) {
    const t = times[side];
    if (t.length) job.fact(`times.${side}`, undefined, undefined, { median: shown(median(t)), low: shown(quart(t, 0.25)), high: shown(quart(t, 0.75)), unit });
  }
  if (job.on("busy")) {
    if (!busy.length) job.unchecked("busy", "too-few");
    else {
      const others = median(busy), most = job.of("busy").most, measured = shown(others);
      job.fact("busy.fact", undefined, undefined, { share: measured });
      if (others > most) job.find("busy", { measured, limit: most, unit: "%", vars: { measured } });
    }
  }
  drift(job, times);
  // pairs as they ran side by side: how much worse the new one did in each, on a log scale
  const more = job.set.better === "more";
  const d = Array.from({ length: n }, (_, i) => Math.log(more ? times.old[i] / times.now[i] : times.now[i] / times.old[i]));
  const ci = interval(d, job.set.confidence);
  if (!ci) { for (const id of ["slower", "unclear"]) job.unchecked(id, "too-few"); return; }
  const least = job.of("slower").least, lo = pct(ci[0]), hi = pct(ci[1]), mid = pct(median(d));
  const vars = { mid: shown(Math.abs(mid)), lo: shown(lo), hi: shown(hi), least, confidence: job.set.confidence };
  const { up, down } = bounds(least);  // the ends are judged on the log scale they were found on
  if (ci[0] > up) {
    job.find("slower", { measured: shown(mid), limit: least, unit: "%", vars });
    if (!job.on("slower")) job.fact("slower.fact", undefined, undefined, vars);
  } else if (ci[1] < down) job.fact("faster", undefined, undefined, { ...vars, lo: shown(-hi), hi: shown(-lo) });
  else if (ci[0] >= down && ci[1] <= up) job.fact("same", undefined, undefined, vars);
  else job.find("unclear", { vars });
}

/** Did the machine change its speed while measuring? The first and the second half of each side, by their medians. */
function drift(job, times) {
  if (!job.on("drift")) return;
  const least = job.of("drift").least, { up, down } = bounds(least);
  if (Math.min(times.old.length, times.now.length) < 4) return job.unchecked("drift", "too-few");
  for (const side of ["old", "now"]) {
    const t = times[side], h = t.length >> 1, r = Math.log(median(t.slice(t.length - h)) / median(t.slice(0, h))), change = pct(r);
    if (r > up || r < down) return job.find("drift", { say: `drift.${side}`, measured: shown(change), limit: least, unit: "%", vars: { change: shown(change) } });
  }
}
