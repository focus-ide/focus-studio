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
/** What each of them holds, by a print of it. */
export const printsOf = (dir: string): Record<string, string> => Object.fromEntries(filesIn(dir).map((f) => [f, createHash("sha1").update(fs.readFileSync(path.join(dir, f))).digest("hex")]));
/** The names of those that are other than they were, came or went. */
export function changedIn(dir: string, was: Record<string, string>): string[] {
  let now: Record<string, string> = {};
  try { now = printsOf(dir); } catch { /* it is gone */ }
  return [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((f) => was[f] !== now[f]);
}
/** The folder as it is at this moment, for one run: what happens to it later, wherever it lies, does not reach that run. */
export async function freeze(from: string, to: string): Promise<Record<string, string>> {
  for (const f of filesIn(from)) {
    await fs.promises.mkdir(path.dirname(path.join(to, f)), { recursive: true });
    await fs.promises.copyFile(path.join(from, f), path.join(to, f));
  }
  fs.mkdirSync(to, { recursive: true });
  return printsOf(to);
}
/** A scheme's file with its folder, into another place. */
export function copyFlow(file: string, dir: string) {
  const own = folderOf(file);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(file, path.join(dir, path.basename(file)));
  if (isDir(own)) for (const f of filesIn(own)) {
    const to = path.join(dir, path.basename(own), f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(own, f), to);
  }
}
/** Folders under workflow/ of the tab that a scheme names, but that do not go with it. */
export function strangers(home: string, file: string): string[] {
  const own = path.basename(folderOf(file)).toLowerCase(), named = [...fs.readFileSync(file, "utf8").matchAll(/\bworkflow[\\/]+([^\\/"'`\r\n]+)/g)].map((m) => m[1].trim());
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
