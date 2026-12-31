// How long a run has really been at work: in all, in each stage and at each step. The user's time to answer is not in it, nor the time Focus is closed or the computer
// sleeps. It is kept with the run; a run that takes the place of an unfinished one about the same goes on counting. Plain rules over plain data.
import type { FlowRun, FlowScheme, FlowTime } from "../../flowTypes";

/** Between two looks at a run no more than this is counted: when more has gone, the computer slept. */
const MOST_MS = 10_000;
/** The stages around a step, the inner ones first. */
function stagesOf(s: FlowScheme, square: string): string[] {
  const out: string[] = [];
  for (let name = s.squares.find((q) => q.id === square)?.stage; name && !out.includes(name); name = s.stages?.find((x) => x.name === name)?.in) out.push(name);
  return out;
}
const none = (): FlowTime => ({ all: 0, stages: {}, steps: {}, go: {} });

/** One more look: at these steps somebody works; call: the call each of them is at. since: the last look. */
export function spend(s: FlowScheme, r: FlowRun, on: Map<string, number>, since: number, now: number) {
  const ms = Math.max(0, Math.min(MOST_MS, now - since));
  if (!on.size || !ms) return;
  const x = r.time ??= none();
  x.all += ms;
  for (const [id, call] of on) {
    x.steps[id] = (x.steps[id] ?? 0) + ms;
    x.go[id] = [call, (x.go[id]?.[0] === call ? x.go[id][1] : 0) + ms];
  }
  for (const name of new Set([...on.keys()].flatMap((id) => stagesOf(s, id)))) x.stages[name] = (x.stages[name] ?? 0) + ms;
}

/** So much of it as the calls of a run tell that was not counted while it went on: from the asking to the parcel, without the user's own. */
export function reckoned(s: FlowScheme, r: FlowRun): FlowTime {
  const x = none(), spans: { id: string; from: number; to: number }[] = [];
  for (const c of r.calls) {
    const q = s.squares.find((y) => y.id === c.square), from = c.askedAt ?? c.at, to = c.doneAt ?? (c.state === "done" ? from : r.endAt ?? from);
    if (!q?.who || to <= from) continue;
    spans.push({ id: q.id, from, to });
    x.go[q.id] = [c.id, to - from];
  }
  const long = (all: { from: number; to: number }[]) => { let sum = 0, end = 0; for (const y of [...all].sort((a, b) => a.from - b.from)) { sum += Math.max(0, y.to - Math.max(end, y.from)); end = Math.max(end, y.to); } return sum; };
  x.all = long(spans);
  for (const id of new Set(spans.map((y) => y.id))) x.steps[id] = long(spans.filter((y) => y.id === id));
  for (const name of new Set(spans.flatMap((y) => stagesOf(s, y.id)))) x.stages[name] = long(spans.filter((y) => stagesOf(s, y.id).includes(name)));
  return x;
}
/** The time of one run after that of the one it goes on from. */
export function after(was: FlowTime | undefined, x: FlowTime): FlowTime {
  if (!was) return x;
  const sum = (a: Record<string, number>, b: Record<string, number>) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, (a[k] ?? 0) + (b[k] ?? 0)]));
  return { all: was.all + x.all, stages: sum(was.stages, x.stages), steps: sum(was.steps, x.steps), go: x.go };
}
