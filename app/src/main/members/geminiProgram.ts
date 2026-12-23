// The Antigravity CLI (Google's Gemini): where it is, its conversations, the models it offers, the person's own settings (read only).
import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { log } from "../core/log";
import { commonBinDirs, findExecutable, home } from "../core/processes";
import type { CodexModel } from "./codexProgram";

/** agy where its installer puts it (that folder comes into PATH only with the next sign-in to the system), else in PATH. */
export const findGemini = (): string | undefined =>
  findExecutable("agy", [...(process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, "agy", "bin")] : []), ...commonBinDirs]);

/** Focus's name among the servers of its tools: "<plugin>_<server>" (writePlugin). */
export const GEMINI_SERVER = "focus_focus";

const cliHome = path.join(home, ".gemini", "antigravity-cli");

/** When a conversation was last written to; undefined: it is not on this computer. */
export function geminiSessionAt(id: string): number | undefined {
  if (!/^[\w-]+$/.test(id)) return undefined;
  const base = path.join(cliHome, "conversations", `${id}.db`);
  const at = [base, `${base}-wal`].flatMap((f) => { try { return [fs.statSync(f).mtimeMs]; } catch { return []; } });
  return at.length ? Math.max(...at) : undefined;
}

/** The person's own settings: what Focus gives for a launch stands in place of the same words there, so theirs go along. */
export function geminiOwn(): { trusted: string[]; allow: string[]; ask: string[]; deny: string[] } {
  let j: any;
  try { j = JSON.parse(fs.readFileSync(path.join(cliHome, "settings.json"), "utf8")); } catch { /* none yet */ }
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return { trusted: list(j?.trustedWorkspaces), allow: list(j?.permissions?.allow), ask: list(j?.permissions?.ask), deny: list(j?.permissions?.deny) };
}

/** The effort of a model that has no levels of its own: nothing is said of it at the start. */
export const NO_EFFORT = "auto";
const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"]; // from the least; the program lists them in no order
let modelList: Promise<CodexModel[]> | undefined;
/** The models it offers ("agy models": a line per model and effort, "gemini-4-neon-high<tab>Gemini 4 Neon (High)"), asked once per
 *  app start; none before the sign-in: asked again. */
export function geminiModels(): Promise<CodexModel[]> {
  return (modelList ??= new Promise<CodexModel[]>((resolve) => {
    const exe = findGemini();
    if (!exe) { modelList = undefined; resolve([]); return; }
    execFile(exe, ["models"], { encoding: "utf8", windowsHide: true, timeout: 60_000 }, (err, out) => {
      const all = new Map<string, CodexModel>();
      for (const l of String(out ?? "").split(/\r?\n/)) {
        const [slug, name] = l.split("\t").map((x) => x.trim());
        if (!name || !/^[\w.-]+$/.test(slug)) continue;
        const effort = new RegExp(`-(${EFFORTS.join("|")})$`).exec(slug)?.[1], id = effort ? slug.slice(0, -effort.length - 1) : slug;
        const m = all.get(id) ?? { slug: id, name: effort ? name.replace(/\s*\([^)]*\)$/, "") : name, efforts: [], input: [] };
        m.efforts.push(effort ?? NO_EFFORT);
        all.set(id, m);
      }
      if (!all.size) { modelList = undefined; if (err) log(`agy models: ${err.message.split("\n")[0]}`); }
      for (const m of all.values()) m.efforts.sort((a, b) => EFFORTS.indexOf(a) - EFFORTS.indexOf(b));
      resolve([...all.values()]);
    });
  }));
}
