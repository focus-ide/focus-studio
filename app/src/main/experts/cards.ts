// The experts: AIs that the AIs of a tab ask for advice, one or a team. One is a folder: expert.json (this shape), EXPERT.md (its instructions, for its AIs), texts.json (its name and the line by which it is
// chosen, in the languages of Focus). Those that come with Focus can only be switched off; the user's own lie beside their microskills, an update never touches them.
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { ExpertDraft, ExpertMember } from "../../expertTypes";
import type { MemberKind } from "../../tabTypes";
import { builtinPluginsDir } from "../core/paths";
import { writeSafe } from "../core/safeFile";
import { loadSettings, saveSettings } from "../core/settings";
import { tr, uiLang } from "../core/strings";
import { inFolder } from "../core/folders";
import { INSIDE, isId, microskill, ownMicroskills } from "../flow/microskills";
import { filesIn, isDir, ownPlugins } from "../flow/places";
import { toBin } from "../tabs/toBin";

interface Spec { id: string; v: number; members: ExpertMember[]; microskills: string[] }
export interface Card extends Spec { dir: string; builtin: boolean; words: string; texts: Record<string, { name?: string; about?: string }> }

/** In place of a model's name: the best one its program offers now. */
export const STRONGEST = "strongest";
const KINDS: MemberKind[] = ["claude", "codex", "gemini", "grok"], TEAM = 5;
const readyRoot = () => path.join(builtinPluginsDir(), "expert"), ownRoot = () => path.join(ownPlugins(), "expert");
const idsIn = (root: string): string[] => { try { return fs.readdirSync(root).filter((n) => isId(n) && isDir(path.join(root, n))).sort(); } catch { return []; } };
/** Those of Focus first; one of the user's by the same id does not stand in for it. */
export const expertIds = () => [...new Set([readyRoot(), ownRoot()].flatMap(idsIn))];
export const isBuiltin = (id: string) => idsIn(readyRoot()).includes(id);
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isWord = (v: unknown, of: RegExp) => v === undefined || (typeof v === "string" && of.test(v));

/** What is wrong with a team, in words; "": nothing. folder: where its microskills are looked for first. */
function wrong(members: ExpertMember[], microskills: string[], folder?: string): string {
  if (!Array.isArray(members) || !members.length || members.length > TEAM) return tr("expertWhy.team", { most: TEAM });
  for (const m of members) if (!KINDS.includes(m?.kind) || !isWord(m.model, /^\w[\w.\-[\]]*$/) || !isWord(m.effort, /^\w+$/)) return tr("expertWhy.member", { member: JSON.stringify(m) });
  if (!Array.isArray(microskills)) return tr("expertWhy.member", { member: "microskills" });
  for (const id of microskills) try { microskill(String(id), folder); } catch (e) { return said(e); }
  return "";
}
/** One by its id. What is wrong with it, or that there is none, is thrown in words. */
export function card(id: string): Card {
  const dir = [readyRoot(), ownRoot()].map((r) => path.join(r, id)).find(isDir);
  if (!isId(id) || !dir) throw new Error(tr("expertWhy.none", { id }));
  return cardAt(id, dir);
}
/** One that lies in this folder, wherever that is. with: its microskills lie there too (in microskills/). */
function cardAt(id: string, dir: string, with_ = false): Card {
  try {
    const read = (f: string) => fs.readFileSync(path.join(dir, f), "utf8").replace(/^\uFEFF/, ""), json = (f: string) => (fs.existsSync(path.join(dir, f)) ? JSON.parse(read(f)) : {});
    const spec: Spec = { id, v: 1, members: [], microskills: [], ...json("expert.json") }, words = read("EXPERT.md").trim(), bad = wrong(spec.members, spec.microskills, with_ ? dir : undefined);
    if (spec.id !== id) throw new Error(`expert.json: id "${spec.id}", folder "${id}"`);
    if (bad) throw new Error(bad);
    if (!words) throw new Error("EXPERT.md: 0");
    return { ...spec, dir, builtin: isBuiltin(id), words, texts: json("texts.json") };
  } catch (e) { throw new Error(tr("expertWhy.broken", { why: said(e) })); }
}

// ---- a card that came with a scheme: it lies in the scheme's folder and counts nowhere until the user has read it and takes it over ----

/** experts/<id> of a scheme's folder; its microskills lie within it. */
export const CARRIED = "experts";
export const carriedCard = (folder: string, id: string): Card | undefined => { const dir = path.join(folder, CARRIED, id); return isId(id) && isDir(dir) ? cardAt(id, dir, true) : undefined; };
/** Its files by their places in it, and a print of them all. */
export function carriedFiles(folder: string, id: string): { files: Map<string, Buffer>; print: string } | undefined {
  const dir = path.join(folder, CARRIED, id), h = createHash("sha256");
  if (!isId(id) || !isDir(dir)) return undefined;
  const files = new Map(filesIn(dir).map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  for (const [f, what] of files) h.update(JSON.stringify([f, what.length])).update(what);
  return { files, print: h.digest("hex") };
}
/** It becomes one of the user's own. What they have by the same names stays as it is. print: of its files as the user read them (flowExperts.ts, carriedWords): others are not taken. "" or why not. */
export function takeOver(folder: string, id: string, print: string): string {
  if (expertIds().includes(id) || (isId(id) && fs.existsSync(path.join(ownRoot(), id)))) return tr("expertWhy.taken", { id });
  const to = path.join(ownRoot(), id), made: string[] = [];
  try {
    const c = carriedCard(folder, id), held = carriedFiles(folder, id);
    if (!c || !held) return tr("expertWhy.none", { id });
    if (held.print !== print) return tr("expertWhy.changed");
    const spoilt = c.microskills.find((x) => !known(x) && fs.existsSync(path.join(ownMicroskills(), x)));
    if (spoilt) return tr("expertWhy.spoilt", { id: spoilt });
    // what is written is what the print is of: the folder is not read once more
    const copy = (dir: string, under: string, only?: string[]) => { made.push(dir); for (const [f, what] of held.files) { const low = f.toLowerCase(); if (low.startsWith(under) && (!only || only.includes(low))) { const at = path.join(dir, f.slice(under.length)); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, what); } } };
    for (const x of c.microskills) if (!known(x)) copy(path.join(ownMicroskills(), x), `${INSIDE}/${x}/`);
    copy(to, "", ["expert.md", "texts.json", "expert.json"]);
    if (!isOn(id)) switchExpert(id, true);
    return "";
  } catch (e) { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); return said(e); }
}
/** The user, or Focus, has a microskill of this name. */
export const known = (id: string) => { try { microskill(id); return true; } catch { return false; } };
/** What of an expert goes along with a scheme: of one of the user's own its folder and those of its microskills that are theirs, by their places in the scheme's folder. Every Focus has the others. */
export function goesAlong(id: string): Record<string, string> {
  if (isBuiltin(id) || !expertIds().includes(id)) return {};
  const c = card(id), at = `${CARRIED}/${id}`;
  return { [at]: c.dir, ...Object.fromEntries(c.microskills.flatMap((x) => { const { dir } = microskill(x); return inFolder(ownMicroskills(), dir) ? [[`${at}/${INSIDE}/${x}`, dir]] : []; })) };
}

/** Its name and the line about it: in the interface's language, else in English, else in the one there is. */
export function cardTexts(c: Pick<Card, "id" | "texts">): { name: string; about: string } {
  const of = (k: "name" | "about") => [c.texts[uiLang()], c.texts.en, ...Object.values(c.texts)].find((t) => t?.[k])?.[k];
  return { name: of("name") ?? c.id, about: of("about") ?? "" };
}

const offNow = () => loadSettings().expertsOff ?? [];
export const isOn = (id: string) => !offNow().includes(id);
export function switchExpert(id: string, on: boolean) {
  if (expertIds().includes(id)) saveSettings({ expertsOff: [...offNow().filter((x) => x !== id), ...(on ? [] : [id])] });
}

/** An id out of a name: it names a folder. A name in other letters than Latin gives "expert", "expert-2"... */
function idFor(name: string): string {
  const base = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 40).replace(/-+$/, "") || "expert", all = expertIds();
  for (let n = 1; ; n++) { const id = n === 1 ? base : `${base}-${n}`; if (!all.includes(id)) return id; }
}
/** Keeps an expert of the user's own; without an id a new one. "" or what is wrong. */
export function saveExpert(x: ExpertDraft): string {
  const text = (v: unknown) => String(v ?? "").trim(), line = (v: unknown) => text(v).replace(/\s+/g, " "), name = line(x?.name), about = line(x?.about), words = text(x?.words);
  if (!name) return tr("expertWhy.needName");
  if (!about) return tr("expertWhy.needAbout");
  if (!words) return tr("expertWhy.needWords");
  if (x.id && isBuiltin(x.id)) return tr("expertWhy.builtin");
  if (x.id && !idsIn(ownRoot()).includes(x.id)) return tr("expertWhy.none", { id: x.id });
  const members = (Array.isArray(x.members) ? x.members : []).map((m): ExpertMember => ({ kind: m?.kind, ...(m?.model ? { model: m.model } : {}), ...(m?.effort ? { effort: m.effort } : {}) }));
  const microskills = Array.isArray(x.microskills) ? x.microskills.map(String) : [], id = x.id || idFor(name), dir = path.join(ownRoot(), id);
  let was: Partial<Spec> = {};
  try { was = JSON.parse(fs.readFileSync(path.join(dir, "expert.json"), "utf8")); } catch { /* a new one, or one that is mended */ }
  const bad = wrong(members, microskills);
  if (bad) return bad;
  try {
    fs.mkdirSync(dir, { recursive: true });
    writeSafe(path.join(dir, "EXPERT.md"), `${words}\n`);
    writeSafe(path.join(dir, "texts.json"), JSON.stringify({ [uiLang()]: { name, about } }, null, 2));
    writeSafe(path.join(dir, "expert.json"), JSON.stringify({ id, v: (was.v ?? 0) + 1, members, microskills }, null, 2));
    return "";
  } catch (e) { return said(e); }
}
/** Into the Recycle Bin. "" or what did not work. */
export async function deleteExpert(id: string): Promise<string> {
  if (isBuiltin(id)) return tr("expertWhy.builtin");
  if (!idsIn(ownRoot()).includes(id)) return tr("expertWhy.none", { id });
  try { await toBin(path.join(ownRoot(), id)); } catch (e) { return said(e); }
  saveSettings({ expertsOff: offNow().filter((x) => x !== id) });
  return "";
}
