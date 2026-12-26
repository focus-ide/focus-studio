// Where workflows are looked for, anew each time, so that a file put there is found at once: the tab's own folder (a scheme for this
// tab alone), the person's folder of plugins, the ones that come with Focus. The first that has the name counts.
import { app, shell } from "electron";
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
export const openOwn = () => { prepareOwn(); void shell.openPath(ownRoot()); };
