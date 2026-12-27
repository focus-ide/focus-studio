// The tools from the command line, for whoever writes one: a hidden Electron without Focus around it. `electron out/main/tools/cli.js list | help <id> |
// run <id> [role=]file… --out folder [--set '{…}'] [--sheet file] | test <id> [sample]`, --lang ru. FOCUS_TOOLS_DIR: the folder a tool is being written in. A "--" before
// the words lets role=C:/… through: Electron takes that for an address and does not start.
import { app } from "electron";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { endBlenders } from "./envBlender";
import { order, runTool, toolHelp, toolNamed } from "./toolHost";
import type { Tool } from "./toolSpec";

/** A piece of a sample: what the tool has to say of files made with a fault put into them on purpose. finds: so many by each check (true: some); what is not named there may not be
 *  found, unless loose; unchecked: checks that have to say so; wrong: a part of the words with which the call is refused. */
interface Sample { name: string; set?: Record<string, unknown>; expect: { verdict?: string; finds?: Record<string, number | true | [number, number]>; unchecked?: string[]; loose?: boolean; wrong?: string } }

const argv = process.argv.slice(process.argv.findIndex((a) => /cli\.js$/.test(a)) + 1).filter((a, i) => i || a !== "--"), opt = (n: string) => { const i = argv.indexOf(`--${n}`); return i < 0 ? undefined : argv.splice(i, 2)[1]; };
const say = (t: string) => { try { fs.writeSync(1, `${t}\n`); } catch { /* whoever read it has closed the pipe (head): the work ends as it should, with its Blender */ } };
const never = new AbortController().signal;

/** A folder of ours goes whole. Git leaves its objects read-only, and Windows does not delete such files; what a link leads to is not ours. */
function away(dir: string) {
  const free = (p: string) => {
    const s = fs.lstatSync(p);
    if (s.isSymbolicLink()) return;
    if (!(s.mode & 0o200)) fs.chmodSync(p, s.mode | (s.isDirectory() ? 0o700 : 0o200));
    if (s.isDirectory()) for (const n of fs.readdirSync(p)) free(path.join(p, n));
  };
  try { free(dir); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); } catch { /* the system's folder for such things */ }
}

/** Every sample is made anew and shown to the tool: what it missed, what it found where nothing is. */
async function test(t: Tool, only: string | undefined, lang: string): Promise<boolean> {
  const at = path.join(os.tmpdir(), `focus-tool-${t.spec.id}-${process.pid}`), makers = [["samples.js", "node"], ["samples.py", "blender"]].filter(([f]) => fs.existsSync(path.join(t.dir, f))) as [string, "node" | "blender"][];
  if (!makers.length) { say(`${t.spec.id} has no samples: samples.js (or samples.py for Blender).`); return false; }
  const sum = new Map<string, { put: number; got: number; false: number }>(), of = (c: string) => sum.get(c) ?? sum.set(c, { put: 0, got: 0, false: 0 }).get(c)!;
  let bad = 0, all = 0;
  try {
    for (const [code, env] of makers) {
      fs.mkdirSync(at, { recursive: true });
      for (const s of await order(t, { op: "samples", out: at, code }, env, never) as Sample[]) {
        if (only && s.name !== only) continue;
        const dir = path.join(at, String(++all)), out = path.join(dir, "answer"), wrong: string[] = [];
        fs.mkdirSync(dir, { recursive: true });
        const { files } = await order(t, { op: "make", out: dir, code, name: s.name }, env, never) as { files: string[] }, from = Date.now();
        try {
          const r = await runTool({ tool: t.spec.id, files, set: s.set, out, lang }), e = s.expect;
          const n = (c: string) => r.found.filter((f) => f.check === c).reduce((k, f) => k + (f.n ?? 1), 0);
          if (e.wrong) wrong.push("it was to be refused");
          if (e.verdict && e.verdict !== r.verdict) wrong.push(`the answer is ${r.verdict}, not ${e.verdict}`);
          for (const [c, x] of Object.entries(e.finds ?? {})) {
            const k = n(c), ok = x === true ? k > 0 : Array.isArray(x) ? k >= x[0] && k <= x[1] : k === x;
            of(c).put++;
            if (ok) of(c).got++; else wrong.push(`${c}: ${k}, not ${x === true ? "any" : Array.isArray(x) ? x.join(" to ") : x}`);
          }
          if (!e.loose) for (const c of new Set(r.found.map((f) => f.check))) if (e.finds?.[c] === undefined) { of(c).false++; wrong.push(`${c}: a false alarm (${n(c)})`); }
          for (const c of e.unchecked ?? []) if (!r.unchecked.some((u) => u.check === c)) wrong.push(`${c}: it did not say that it could not check it`);
          if (wrong.length && only) say(r.text);
        } catch (e) { const text = e instanceof Error ? e.message : String(e); if (!s.expect.wrong || !text.includes(s.expect.wrong)) wrong.push(text); }
        if (wrong.length) bad++;
        say(`${wrong.length ? "BAD" : "ok "} ${s.name} (${((Date.now() - from) / 1000).toFixed(1)} s)${wrong.map((x) => `\n      ${x}`).join("")}`);
      }
    }
  } finally { away(at); }
  if (sum.size) say(["", "check: caught of planted, false alarms", ...[...sum].sort().map(([c, x]) => `  ${c}: ${x.got} of ${x.put}, ${x.false}`)].join("\n"));
  say(`${all - bad} of ${all} samples as they should be.`);
  return !bad;
}

async function main(): Promise<boolean> {
  const lang = opt("lang") ?? "en", out = opt("out"), set = opt("set"), sheets = opt("sheet"), [what, id, ...rest] = argv, t = id ? toolNamed(id) : undefined;
  if (!what || what === "list") { say(toolHelp(undefined, lang)); return true; }
  if (!t) { say(toolHelp(id ?? "?", lang)); return false; }
  if (what === "help") { say(toolHelp(id, lang)); return true; }
  if (what === "test") return test(t, rest[0], lang);
  if (what === "run") {
    if (!out) { say("--out: a folder for the answer."); return false; }
    const files = rest.map((f) => f.replace(/^([a-z][a-z0-9]*=)?(.*)$/s, (_m, r: string | undefined, p: string) => `${r ?? ""}${path.resolve(p)}`));
    // (@file: settings that a shell would not let through)
    const r = await runTool({ tool: id, files, set: set ? JSON.parse(set.startsWith("@") ? fs.readFileSync(set.slice(1), "utf8") : set) : undefined, sheets: sheets ? [path.resolve(sheets)] : [], out: path.resolve(out), lang });
    say(`${r.text}\n\n${path.resolve(out)}: report.json${[...r.files, ...r.images].map((f) => `, ${f}`).join("")}. ${r.seconds} s.`);
    return true;
  }
  say(`"${what}": there are list, help, run and test.`);
  return false;
}

/** Electron holds its folder to the very end and writes caches into it on the way out: each run takes away what the ended ones before it left. */
const homes = path.join(os.tmpdir(), "focus-tools-cli");
function alive(pid: number) { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } }
fs.mkdirSync(homes, { recursive: true });
for (const n of fs.readdirSync(homes)) if (/^\d+$/.test(n) && !alive(Number(n))) away(path.join(homes, n));
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
app.setPath("userData", path.join(homes, String(process.pid)));
app.on("window-all-closed", () => undefined);
process.on("uncaughtException", (e) => { say(`${e.stack ?? e}`); app.exit(1); }); // (no window with the words of it)
void app.whenReady().then(main).catch((e) => { say(e instanceof Error ? e.message : String(e)); return false; }).then((ok) => {
  endBlenders();
  setTimeout(() => { away(app.getPath("userData")); app.exit(ok ? 0 : 1); }, 300);
});
