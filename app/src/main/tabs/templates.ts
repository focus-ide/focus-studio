// Templates: what a tab begins with - which frames stand where, the workflow, the AIs and the words to them. Each is a folder with
// template.json (and the file of its workflow) in plugins/template: those that come with Focus and the person's own, looked for anew each
// time. A new one is made in an empty tab with the AIs the person adds there, and kept with template_save.
import { app, ipcMain, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { AiPick } from "../../tabTypes";
import { type ModelPick, saveTabState, type TabState, tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { log } from "../core/log";
import { builtinPluginsDir } from "../core/paths";
import { writeSafe } from "../core/safeFile";
import { loadSettings } from "../core/settings";
import { tr, uiLang } from "../core/strings";
import { copyFlow, filesIn, findFlow, folderOf, isDir, own as ownFlows, putTypes, strangers, tabRoot } from "../flow/places";
import { flowAway } from "../flow/run";
import { isSubId } from "../members/subscriptions";
import { tellTitle } from "./tabTitle";
import { memberOf, presentIn, TAB_GONE, type Tab, tabs } from "./tabs";

/** template.json. frames: a ready set or an arrangement (window/arrange.ts); share: the chat's percent of the width; ais: who is settled in the
 *  tab, none - the AI taken last; workflow: the scheme by its name, its file lies here or among the workflows. */
interface Template { about?: string; frames?: string; chat?: { side?: "left" | "right"; share?: number }; workflow?: string; ais?: (AiPick & Partial<ModelPick>)[]; words?: string }
interface Found { name: string; dir: string; t: Template }

const FILE = "template.json";
const ownRoot = () => path.join(app.getPath("userData"), "plugins", "template");
const key = (n: string) => n.normalize("NFC").toLowerCase();

function inDir(root: string): Found[] {
  let names: string[] = [];
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name).sort(); } catch { /* none */ }
  return names.flatMap((n) => {
    const dir = path.join(root, n), file = path.join(dir, FILE);
    try { if (!fs.existsSync(file)) return []; const t = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); return t && typeof t === "object" ? [{ name: n.normalize("NFC"), dir, t }] : []; }
    catch (e) { log(`template ${file}: ${e}`); return []; }
  });
}
/** Those that come with Focus have names in the interface's language; without any in it, the English ones. */
function ready(): Found[] {
  for (const lang of [uiLang(), "en"]) { const l = inDir(path.join(builtinPluginsDir(), "template", lang)); if (l.length) return l; }
  return [];
}
/** Focus ended while a template was being saved: the version before goes back to its place. */
function mend() {
  try { for (const f of fs.readdirSync(ownRoot())) { const m = /^\.(.+)\.old$/.exec(f), to = m && path.join(ownRoot(), m[1]); if (to && !fs.existsSync(to)) fs.renameSync(path.join(ownRoot(), f), to); } } catch { /* none */ }
}
/** The person's own; a workflow of theirs that is in none of these stands among them by itself. */
function own(): Found[] {
  mend();
  const all = inDir(ownRoot()), has = new Set(all.flatMap((x) => [key(x.name), key(String(x.t.workflow ?? ""))]));
  return [...all, ...ownFlows().filter((x) => !has.has(key(x.name))).map((x): Found => ({ name: x.name, dir: "", t: { frames: "workflow", workflow: x.name } }))];
}
const find = (name: string) => [...own(), ...ready()].find((x) => key(x.name) === key(name));

/** What a tab opened from a template begins with, written into its state; answers with its AIs (undefined: nothing is said of them). name "": a
 *  new template is to be made there, nothing stands in it and nobody. */
export function beginWith(name: string, st: TabState, home: string): AiPick[] | undefined {
  st.template = name;
  if (!name) return [];
  const x = find(name);
  if (!x) return undefined;
  const { frames, chat, workflow, ais } = x.t, usual = loadSettings().duoLayout as object | undefined, plain = /^[a-z_]+$/.test(String(frames ?? "none").trim());
  st.template = x.name;
  st.layout = { v: 4, split: {}, yt: { open: false }, swap: true, ...usual, by: "focus", set: plain ? String(frames ?? "none").trim() : "own", ...(plain ? {} : { own: String(frames) }),
    ...(chat?.side ? { swap: chat.side !== "left" } : {}), ...(Number(chat?.share) > 0 ? { chat: Number(chat!.share) } : {}) };
  if (workflow && !/[\\/]/.test(String(workflow))) { // (a name, not a way to a file elsewhere)
    st.flow = String(workflow);
    const file = x.dir && path.join(x.dir, `${workflow}.ts`), to = path.join(tabRoot(home), `${workflow}.ts`), came = [to, folderOf(to)].filter((f) => !fs.existsSync(f));
    if (file && fs.existsSync(file)) try { // the tab works on a copy: the template changes when it is saved
      copyFlow(file, tabRoot(home));
      putTypes(tabRoot(home));
    } catch (e) { // half of it is worth nothing, and another scheme of this name is not what was opened
      log(`template ${x.name}: its workflow is not copied: ${e}`);
      st.flow = undefined;
      st.templateFault = e instanceof Error ? e.message : String(e);
      for (const f of came) fs.rmSync(f, { recursive: true, force: true });
    }
  }
  const list = (Array.isArray(ais) ? ais : []).filter((a) => ["claude", "codex", "gemini", "grok"].includes(a?.kind));
  list.forEach((a, i) => { if (a.model) (st.models ??= {})[`m${i + 1}`] = { model: String(a.model), effort: String(a.effort ?? "auto") }; });
  return list.length ? list.map(({ kind, sub }) => ({ kind, ...(isSubId(sub) ? { sub } : {}) })) : undefined;
}
/** What the AIs of a tab are told of its template, after what a template is. */
export function templateWords({ template, templateFault }: TabState): string {
  if (template === undefined) return "";
  if (!template) return " A NEW TEMPLATE IS BEING MADE IN THIS TAB: the user says what is to stand where. Put the frames as they say at once (a frame with nothing in it yet is right here), " +
    "write the workflow with them if they want one, try it on a small task, and when they say that all is ready propose a name and call template_save; its words tell the AIs of such a tab what is made there and how to begin.";
  const words = String(find(template)?.t.words ?? "").trim();
  const lost = templateFault ? ` ITS WORKFLOW IS NOT HERE, its files could not be copied (${templateFault}): say so, and do not open another one of that name in its place.` : "";
  return ` This tab was opened from the template "${template}".${lost}${words ? ` Its words to you:\n${words}` : ""}`;
}

/** template_save: the tab as it stands becomes a template of the person's own. */
function save(t: Tab, name: string, about: string, words: string): string {
  if (!name || name.length > 60 || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /^[.\s]|[.\s]$/.test(name)) return `"${name}" cannot be the name of a folder. Give the template a plain name.`;
  mend();
  const st = tabState(t.id), was = inDir(ownRoot()).find((x) => key(x.name) === key(name)), dir = was?.dir ?? path.join(ownRoot(), name);
  const l = (st.layout ?? {}) as { set?: string; own?: string; swap?: boolean; chat?: number }, flow = st.flow ? findFlow(t.home, st.flow) : undefined;
  const data: Template = {
    about: about || was?.t.about, frames: l.set === "own" ? l.own : l.set ?? "none", chat: { side: l.swap === false ? "left" : "right", ...(l.chat ? { share: Math.round(l.chat * 10) / 10 } : {}) },
    ...(flow ? { workflow: flow.name } : {}), ais: presentIn(t).map((m) => { const pick = st.models?.[m.id]; return { kind: m.kind, ...(m.sub ? { sub: m.sub } : {}), ...(pick ?? {}) }; }),
    words: words || was?.t.words,
  };
  // the new version is put together beside the old one, then they change places: whatever fails, a whole one stands there
  const next = path.join(path.dirname(dir), `.${path.basename(dir)}.new`), old = path.join(path.dirname(dir), `.${path.basename(dir)}.old`);
  try {
    for (const x of [next, old]) fs.rmSync(x, { recursive: true, force: true });
    fs.mkdirSync(next, { recursive: true });
    if (was) {
      const flows = fs.readdirSync(dir).filter((f) => /\.ts$/i.test(f) && !/\.d\.ts$/i.test(f)), before = new Set(flows.flatMap((f) => [f, folderOf(f)])); // the workflow it had
      for (const f of fs.readdirSync(dir)) if (!before.has(f)) fs.cpSync(path.join(dir, f), path.join(next, f), { recursive: true });
    }
    writeSafe(path.join(next, FILE), `${JSON.stringify(data, null, 2)}\n`);
    if (flow) copyFlow(flow.file, next, flowAway(t.id)); // (with the microskills and the experts it was tried with: elsewhere there may be others, or none)
    if (fs.existsSync(dir)) fs.renameSync(dir, old);
    try { fs.renameSync(next, dir); } catch (e) { if (fs.existsSync(old)) fs.renameSync(old, dir); throw e; }
  } catch (e) { return `Not saved${was ? ", the template stands as it was" : ""}: ${e instanceof Error ? e.message : e}`; }
  finally { fs.rmSync(next, { recursive: true, force: true }); }
  try { fs.rmSync(old, { recursive: true, force: true }); } catch (e) { log(`template ${name}: the version before stays in ${old}: ${e}`); }
  st.template = was?.name ?? name;
  saveTabState(t.id);
  const left = flow ? strangers(t.home, flow.file) : [], its = flow ? path.join(dir, path.basename(folderOf(flow.file))) : "", along = its && isDir(its) ? filesIn(its) : [];
  tellTitle(t);
  return `${was ? "Saved over the template of this name" : "Saved"}: the template "${st.template}", ${dir}. In it: frames ${data.frames}, the chat at the ${data.chat!.side}, ` +
    `${flow ? `the workflow "${flow.name}"${along.length ? ` with the files of its folder workflow/${flow.name}/ (${along.slice(0, 12).join(", ")}${along.length > 12 ? ` and ${along.length - 12} more` : ""})` : ""}` : "no workflow"}, ${data.ais!.map((a) => a.kind).join(" + ") || "no AIs"}${data.words ? ", your words to them" : ", no words to them"}. The user opens it with "+" -> "Templates". ` +
    "What is not in it: the project, the chat, the files of the work." +
    (left.length ? ` ATTENTION: the workflow names ${left.map((n) => `workflow/${n}/`).join(", ")}, which does not go with it: in a new tab it will be missing. Move what the scheme needs into workflow/${flow!.name}/, name it in the scheme by flow.folder, and save again.` : "");
}

/** The templates' calls of the AIs of the chat. */
export function templateCall(id: string, msg: any): string {
  const t = tabs.get(id), str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (!t) return TAB_GONE;
  if (!memberOf(id, str(msg?.agent))) return "You are not in this tab's chat any more.";
  return msg.action === "template_save" ? save(t, str(msg.name), str(msg.about), str(msg.words)) : `Focus does not know the request "${msg.action}".`;
}

export function registerTemplateIpc() {
  // the "+" menu: which there are, looked for each time it opens
  const said = (l: Found[]) => l.map(({ name, t }) => ({ name, about: String(t.about ?? "") }));
  ipcMain.handle("template-list", () => { const mine = own(); return { ready: said(ready().filter((x) => !mine.some((y) => key(y.name) === key(x.name)))), own: said(mine) }; });
  ipcMain.on("template-folder", () => { try { fs.mkdirSync(ownRoot(), { recursive: true }); } catch (e) { log(`the templates' folder: ${e}`); } void shell.openPath(ownRoot()); });
}

/** What a new tab's chat begins with. */
export const templateLine = (st: TabState): string => (st.templateFault ? tr("template.notCopied", { name: st.template ?? "", why: st.templateFault }) : st.template ? tr(st.flow ? "template.opened" : "template.plain", { name: st.template }) : tr("template.toMake"));
