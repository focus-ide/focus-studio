// The experts a scheme names, as they are on this computer: who each of them is, what stands in its place, which cards the scheme has with it, why it cannot be asked. The scheme's file is never changed: what
// the user put in the place of an expert lies in experts.json of the scheme's folder.
import * as fs from "fs";
import * as path from "path";
import type { FlowCarried, FlowExpert, FlowScheme } from "../../flowTypes";
import { inFolder } from "../core/folders";
import { log } from "../core/log";
import { writeSafe } from "../core/safeFile";
import { type Card, card, CARRIED, carriedCard, carriedFiles, cardTexts, expertIds, goesAlong, isOn, known } from "../experts/cards";
import { teamNow } from "../experts/consults";
import { noneHere } from "../experts/seats";
import { expertsIn } from "./graph";
import { INSIDE, microskill } from "./microskills";
import { filesIn, folderOf, isDir, ofTab, readyRoot, tabRoot } from "./places";
import { openScheme } from "./scheme";

/** Whom the user put in whose place. */
export type Swaps = Record<string, string>;
const FILE = "experts.json";
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Beside the scheme; of one that comes with Focus, whose folder is not to be written into, in the tab's. */
const placeOf = (home: string, file: string) => path.join(inFolder(readyRoot(), file) ? path.join(tabRoot(home), path.basename(folderOf(file))) : folderOf(file), FILE);
export function swapsOf(home: string, file: string): Swaps {
  try { const all = JSON.parse(fs.readFileSync(placeOf(home, file), "utf8").replace(/^\uFEFF/, "")); return Object.fromEntries(Object.entries(all).filter((x): x is [string, string] => typeof x[1] === "string" && x[1] !== x[0])); } catch { return {}; } // (none, or no file of ours)
}
/** by: who stands in for it from now on, none: it itself again. "" or what did not work. */
export function setSwap(home: string, file: string, expert: string, by?: string): string {
  const at = placeOf(home, file), { [expert]: _was, ...rest } = swapsOf(home, file), all = { ...rest, ...(by && by !== expert ? { [expert]: by } : {}) };
  try { if (Object.keys(all).length) { fs.mkdirSync(path.dirname(at), { recursive: true }); writeSafe(at, `${JSON.stringify(all, null, 2)}\n`); } else fs.rmSync(at, { force: true }); return ""; } catch (e) { return said(e); }
}
export const swapped = (expert: string, swaps: Swaps = {}) => swaps[expert] ?? expert;

const cameWith = (folder: string, id: string): Card | undefined => { try { return carriedCard(folder, id); } catch (e) { log(`experts: the card of "${id}" in ${folder} cannot be read: ${said(e)}`); return undefined; } };
/** folder: that of the scheme. */
export function expertNow(expert: string, swaps: Swaps, folder: string): FlowExpert {
  const id = swapped(expert, swaps), here = expertIds().includes(id), came = here ? undefined : cameWith(folder, id), own = id === expert ? {} : { instead: nameOf(expert, folder) };
  if (!here) return { id, ...(came ? { ...cardTexts(came), carried: true as const } : { name: id, about: "" }), ...own, seats: came?.members.map((m) => ({ kind: m.kind, name: m.kind })) ?? [], state: "none" };
  try {
    const c = card(id), why = noneHere(c); // (who of them is at a limit now is shown, but keeps no run from beginning: one of them is enough, and limits renew)
    return { id, ...cardTexts(c), ...own, seats: teamNow(c).map(({ kind, name, missing }) => ({ kind, name, ...(missing ? { missing } : {}) })), state: !isOn(id) ? "off" : why ? "out" : "ok", ...(why ? { why } : {}) };
  } catch (e) { return { id, name: id, about: "", ...own, seats: [], state: "out", why: said(e) }; }
}
const nameOf = (id: string, folder: string) => { try { return cardTexts(expertIds().includes(id) ? card(id) : cameWith(folder, id) ?? { id, texts: {} }).name; } catch { return id; } };
export const expertsNow = (s: FlowScheme, swaps: Swaps, folder: string): Record<string, FlowExpert> => Object.fromEntries(expertsIn(s).map((x) => [x, expertNow(x, swaps, folder)]));

/** Which of them cannot be asked, in words for the AI that leads; none: a run may begin. */
export function lacking(s: FlowScheme, swaps: Swaps, folder: string): string[] {
  const out: string[] = [];
  for (const [expert, x] of Object.entries(expertsNow(s, swaps, folder))) {
    const { state, why } = x;
    if (state === "ok") continue;
    const name = `the expert "${x.id}"${x.id === expert ? "" : ` (the user put it in the place of "${expert}")`}`;
    out.push(state === "none" ? `${name}: there is none here.${x.carried ? " The scheme has its card with it: the user reads it and adds it with the button \"Add\" at it in the Workflow frame." : ""}` : state === "off" ? `${name} is switched off: the user switches it on, at it in the Workflow frame or in Settings, Experts.` : `${name} cannot come: ${why}.`);
  }
  return out;
}
export const lackWords = (all: string[]) => (all.length ? [`The scheme needs experts that cannot be asked now:`, ...all.map((x) => `- ${x}`), "Or another one takes its place: the user chooses it with \"Replace\" at it in the frame. None of this is for you to do: tell them. (expert_help tells whom there is.)"].join("\n") : "");

/** A card that came with the scheme, for the user to read. */
export function carriedWords(folder: string, id: string): FlowCarried | undefined {
  const held = carriedFiles(folder, id), c = held && cameWith(folder, id); // (the print first: what changes while the card is read is refused then)
  /** What lies there beside its text; its name and its shape are in every microskill. */
  const more = (x: string) => [...held!.files.keys()].filter((f) => f.toLowerCase().startsWith(`${INSIDE}/${x}/`)).map((f) => f.slice(INSIDE.length + x.length + 2)).filter((f) => !["microskill.md", "microskill.json", "texts.json"].includes(f.toLowerCase()));
  return c && { id, ...cardTexts(c), words: c.words, members: c.members, print: held!.print, skills: c.microskills.map((x) => { const kept = known(x), files = kept ? [] : more(x); return { id: x, text: microskill(x, kept ? undefined : c.dir).text, ...(kept ? { kept: true as const } : {}), ...(files.length ? { more: files } : {}) }; }) };
}

/** The cards of the user's own experts that a scheme needs, by their places in its folder; the one that stands in for another too. */
export const expertsAway = (s: FlowScheme, swaps: Swaps): Record<string, string> => Object.assign({}, ...expertsIn(s).flatMap((x) => { try { return [goesAlong(swapped(x, swaps))]; } catch { return []; } }));
/** ... of all the schemes of a tab, for another computer. What a scheme names is read from the built one, not looked for in its text. */
export async function expertsAlong(home: string): Promise<{ rel: string; abs: string }[]> {
  const out: { rel: string; abs: string }[] = [];
  for (const { name, file } of ofTab(home)) try {
    if (!/\.\s*expert\b/.test(fs.readFileSync(file, "utf8"))) continue; // (its file is not run for nothing)
    const b = await openScheme(home, file);
    b.end();
    for (const [at, dir] of Object.entries(b.scheme ? expertsAway(b.scheme, swapsOf(home, file)) : {})) if (!isDir(path.join(folderOf(file), CARRIED, at.split("/")[1]))) out.push(...filesIn(dir).map((f) => ({ rel: `workflow/${name}/${at}/${f}`, abs: path.join(dir, f) })));
  } catch (e) { log(`workflow ${file}: its experts do not go along: ${said(e)}`); }
  return out;
}
