// Where workflows are looked for, anew each time, so that a file put there is found at once: the tab's own folder (a scheme for this
// tab alone), the person's folder of plugins, the ones that come with Focus. The first that has the name counts.
import { createHash } from "crypto";
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { inFolder } from "../core/folders";
import { log } from "../core/log";
import { builtinPluginsDir } from "../core/paths";
import { tr, uiLang } from "../core/strings";
import { lock } from "./store";

export interface Found { name: string; file: string; from: "tab" | "own" | "focus" }

export const readyRoot = () => path.join(builtinPluginsDir(), "workflow");
export const helpFile = () => path.join(readyRoot(), "WORKFLOW.md");
/** The person's plugins: an update of Focus never touches them. */
export const ownPlugins = () => path.join(app.getPath("userData"), "plugins");
export const ownRoot = () => path.join(ownPlugins(), "workflow");
export const tabRoot = (home: string) => path.join(home, "workflow");

const inDir = (dir: string, from: Found["from"]): Found[] => {
  try { return fs.readdirSync(dir).filter((n) => /\.ts$/i.test(n) && !/\.d\.ts$/i.test(n)).sort().map((n) => ({ name: n.replace(/\.ts$/i, "").normalize("NFC"), file: path.join(dir, n), from })); }
  catch { return []; }
};
/** Those that come with Focus have names in the interface's language; without any in it, the English ones. */
export function ready(): Found[] {
  for (const lang of [uiLang(), "en"]) { const l = inDir(path.join(readyRoot(), lang), "focus"); if (l.length) return l; }
  return [];
}
export const own = () => inDir(ownRoot(), "own");
export const ofTab = (home: string) => inDir(tabRoot(home), "tab");

export function findFlow(home: string, name: string): Found | undefined {
  const key = (n: string) => n.normalize("NFC").toLowerCase();
  // (one opened before the interface's language was changed keeps its name)
  return [...ofTab(home), ...own(), ...ready(), ...["ru", "en"].flatMap((l) => inDir(path.join(readyRoot(), l), "focus"))].find((x) => key(x.name) === key(name));
}
/** What a scheme brings along (scripts, samples) lies beside its file in a folder of its name. */
export const folderOf = (file: string) => file.replace(/\.ts$/i, "");
/** Its files by their paths from it, with "/" between. A link would lead out of it and does not go along: an error. */
export function filesIn(dir: string, under = ""): string[] {
  return fs.readdirSync(path.join(dir, under), { withFileTypes: true }).filter((d) => d.name !== "__pycache__").sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((d) => {
    const at = under ? `${under}/${d.name}` : d.name;
    if (d.isDirectory()) return filesIn(dir, at);
    if (!d.isFile()) throw new Error(`${at} is no plain file but a link: only files may lie in the folder of a scheme, ${dir}.`);
    return [at];
  });
}
const known = new Map<string, { mark: string; print: string }>();
/** What a file holds, by a print of it. This is looked at before every call: a file whose size and times are the same is not read again. */
function printOf(file: string): string {
  const s = fs.statSync(file), mark = `${s.size}:${s.mtimeMs}:${s.ctimeMs}`, was = known.get(file);
  if (was?.mark === mark) return was.print;
  const print = createHash("sha1").update(fs.readFileSync(file)).digest("hex");
  if (Date.now() - s.ctimeMs > 2000) keepPrint(file, mark, print); // (one that is just being written may change within the same moment)
  return print;
}
/** So many of them are kept, the oldest go. */
const MOST_KNOWN = 50_000;
function keepPrint(file: string, mark: string, print: string) { known.delete(file); known.set(file, { mark, print }); if (known.size > MOST_KNOWN) known.delete(known.keys().next().value!); }
/** What each of them holds. */
export const printsOf = (dir: string): Record<string, string> => Object.fromEntries(filesIn(dir).map((f) => [f, printOf(path.join(dir, f))]));
/** The files of a folder (there may be none) and of those that come into it, by their places in it. more: the place of each, and where it lies now. */
const withMore = (from: string, more: Record<string, string>) => [...(isDir(from) ? filesIn(from).map((f) => [f, path.join(from, f)]) : []), ...Object.entries(more).flatMap(([at, dir]) => filesIn(dir).map((f) => [`${at}/${f}`, path.join(dir, f)]))];
/** The folder as it is at this moment, for one run: what happens to it later, wherever it lies, does not reach that run. */
export async function freeze(from: string, to: string, more: Record<string, string> = {}): Promise<Record<string, string>> {
  for (const [f, file] of withMore(from, more)) {
    const copy = path.join(to, f);
    await fs.promises.mkdir(path.dirname(copy), { recursive: true });
    await fs.promises.copyFile(file, copy);
    lock(copy, true);
    const sum = createHash("sha1"); // (read in pieces beside the copying: a big folder would hold up the window)
    for await (const part of fs.createReadStream(copy)) sum.update(part as Buffer);
    const s = fs.statSync(copy);
    keepPrint(copy, `${s.size}:${s.mtimeMs}:${s.ctimeMs}`, sum.digest("hex"));
  }
  fs.mkdirSync(to, { recursive: true });
  return printsOf(to);
}
/** A copy that is not what it was: files that were changed or are gone come back from where they were taken, when that still holds the same. What is left for the
 *  user: lost - to be put back by hand; more - those that were not there. */
export function mended(dir: string, was: Record<string, string>, from: string): { lost: string[]; more: string[] } {
  const now = isDir(dir) ? printsOf(dir) : {}, lost: string[] = [];
  for (const f of Object.keys(was)) if (was[f] !== now[f]) try {
    const own = path.join(from, f), copy = path.join(dir, f);
    if (printOf(own) !== was[f]) throw new Error("it is another one by now");
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    if (fs.existsSync(copy)) lock(copy, false);
    fs.copyFileSync(own, copy);
    lock(copy, true);
    log(`a workflow's folder: ${f} is put back into ${dir}`);
  } catch { lost.push(f); }
  return { lost, more: Object.keys(now).filter((f) => !Object.hasOwn(was, f)) };
}
/** Takes such a copy away. */
export function melt(dir: string) {
  if (!isDir(dir)) return;
  try { for (const f of filesIn(dir)) lock(path.join(dir, f), false); } catch { /* the next line says what is in the way */ } // (what is locked cannot be deleted)
  fs.rmSync(dir, { recursive: true, force: true });
}
/** A scheme's file with its folder, into another place. more: what comes into the folder there. */
export function copyFlow(file: string, dir: string, more: Record<string, string> = {}) {
  const own = folderOf(file);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(file, path.join(dir, path.basename(file)));
  for (const [f, from] of withMore(own, more)) {
    const to = path.join(dir, path.basename(own), f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    lock(to, false); // (one that was taken out of a run's folder)
  }
}
/** Folders under workflow/ of the tab that a scheme names, but that do not go with it. */
export function strangers(home: string, file: string, source = fs.readFileSync(file, "utf8")): string[] {
  const own = path.basename(folderOf(file)).toLowerCase(), named = [...source.matchAll(/\bworkflow[\\/]+([^\\/"'`\r\n]+)/g)].map((m) => m[1].trim());
  return [...new Set(named)].filter((n) => ![own, "runs"].includes(n.toLowerCase()) && !/[<>:|?*$]/.test(n) && isDir(path.join(tabRoot(home), n)));
}
export const isDir = (d: string) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };

/** A file as it is named to the AIs and the user: within the tab's folder from there, else whole. */
export const shownFile = (home: string, file: string) => (inFolder(home, file) ? path.relative(home, file).replace(/\\/g, "/") : file);

/** The types of a scheme's file lie beside the schemes, for an editor. */
export function putTypes(dir: string) {
  const name = "focus-workflow.d.ts", from = path.join(readyRoot(), name), to = path.join(dir, name);
  try { if (fs.existsSync(dir) && (!fs.existsSync(to) || !fs.readFileSync(from).equals(fs.readFileSync(to)))) fs.copyFileSync(from, to); } catch (e) { log(`the types of workflows: ${e}`); }
}
/** The person's folder with a word on what it is for: made at the start, so that the AIs may write there. */
export function prepareOwn() {
  const readme = path.join(ownRoot(), "README.md");
  try {
    fs.mkdirSync(ownRoot(), { recursive: true });
    putTypes(ownRoot());
    if (!fs.existsSync(readme)) fs.writeFileSync(readme, `# Workflow\n\n${tr("flow.readme")}\n\n- ${tr("flow.readmeHelp")}: ${helpFile()}\n- ${tr("flow.readmeReady")}: ${readyRoot()}\n`);
  } catch (e) { log(`the plugins' folder: ${e}`); }
}
