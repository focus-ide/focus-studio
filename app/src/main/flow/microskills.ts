// The microskills: short instructions in a craft that come with Focus. One is a folder: MICROSKILL.md (its text, for an AI), microskill.json (this shape), texts.json (its name and a line about it in
// the languages of Focus). The one who leads reads those for leading; the others a scheme hands to its AIs, .does("…", { microskills: ["3d-concept"] }): Focus puts the whole text into each of their calls.
import * as fs from "fs";
import * as path from "path";
import type { FlowScheme } from "../../flowTypes";
import { builtinPluginsDir } from "../core/paths";
import { allSquares } from "./graph";
import { filesIn, folderOf, isDir, ofTab, ownPlugins } from "./places";

/** Whom it is for: the one who leads a work, those who make something, those who check it. */
const FOR = { lead: "For you, the one who leads: read it before you write the scheme", does: "For those who make something", checks: "For those who check" };
interface Spec { id: string; v: number; for: keyof typeof FOR; group: string }
export interface Microskill { dir: string; spec: Spec; texts: Record<string, { name?: string; about?: string }>; text: string }

/** The copy in the folder of a call; where they lie in the folder of a scheme. */
export const COPY = "microskills.md", INSIDE = "microskills";
export const isId = (id: string) => /^[a-z0-9][a-z0-9-]*$/.test(id);
const own = () => path.join(ownPlugins(), "microskill");
export const ownMicroskills = own;
/** Where they are looked for, the first that has the name counts. folder: the scheme's own. */
const roots = (folder?: string) => [...(folder ? [path.join(folder, INSIDE)] : []), own(), path.join(builtinPluginsDir(), "microskill")];
const idsIn = (root: string): string[] => { try { return fs.readdirSync(root).filter((n) => isId(n) && isDir(path.join(root, n))).sort(); } catch { return []; } };
const idsNow = (folder?: string) => [...new Set(roots(folder).flatMap(idsIn))].sort();
export const microskillsOf = (s: FlowScheme): string[] => [...new Set(allSquares(s).flatMap((q) => q.microskills ?? []))];

/** One by its name. What is wrong with it, or that there is none, is thrown in words. */
export function microskill(id: string, folder?: string): Microskill {
  const dir = roots(folder).map((r) => path.join(r, id)).find(isDir);
  if (!dir || !isId(id)) throw new Error(`there is no microskill "${id}". There are: ${idsNow(folder).join(", ") || "none"}. (Looked for in ${INSIDE}/ of the scheme's own folder, in ${own()}, among those of Focus.)`);
  const read = (f: string) => fs.readFileSync(path.join(dir, f), "utf8").replace(/^\uFEFF/, ""), json = (f: string) => (fs.existsSync(path.join(dir, f)) ? JSON.parse(read(f)) : {});
  try {
    const spec: Spec = { id, v: 1, for: "does", group: "", ...json("microskill.json") }, text = read("MICROSKILL.md").trim();
    if (spec.id !== id) throw new Error(`microskill.json: id is "${spec.id}", its folder "${id}"`);
    if (!FOR[spec.for]) throw new Error(`microskill.json: for is one of ${Object.keys(FOR).join(", ")}`);
    if (!text) throw new Error("MICROSKILL.md is empty");
    return { dir, spec, texts: json("texts.json"), text };
  } catch (e) { throw new Error(`the microskill "${id}" cannot be read (${dir}): ${e instanceof Error ? e.message : e}`); }
}
/** Every one that can be handed to somebody, by the names people see: those of the user and of Focus. */
export const microskillList = (lang: string): { id: string; name: string; about: string }[] => idsNow().flatMap((id) => { try { microskill(id); return [{ id, ...calledSo(id, lang) }]; } catch { return []; } });
/** The texts of all that a scheme names, by their names. */
export const textsOf = (s: FlowScheme, folder: string): Record<string, string> => Object.fromEntries(microskillsOf(s).map((id) => [id, microskill(id, folder).text]));
/** Its name and the line about it; the English ones where another language has none. */
export function calledSo(id: string, lang: string, folder?: string): { name: string; about: string } {
  let texts: Microskill["texts"] = {};
  try { ({ texts } = microskill(id, folder)); } catch { /* its name is all that is known */ }
  return { name: texts[lang]?.name ?? texts.en?.name ?? id, about: texts[lang]?.about ?? texts.en?.about ?? "" };
}
/** Those that a scheme names and that do not lie in its folder: where each comes to lie there when the folder is taken along. */
export const away = (s: FlowScheme, folder: string): Record<string, string> =>
  Object.fromEntries(microskillsOf(s).map((id) => [id, microskill(id, folder).dir] as const).filter(([id, dir]) => dir !== path.join(folder, INSIDE, id)).map(([id, dir]) => [`${INSIDE}/${id}`, dir]));
/** The user's own ones that the schemes of a tab name, for another computer: it has those of Focus, not these. */
export const goAlong = (home: string): { rel: string; abs: string }[] => ofTab(home).flatMap(({ name, file }) => {
  const source = fs.readFileSync(file, "utf8"), folder = folderOf(file);
  return idsIn(own()).filter((id) => ["'", '"', "`"].some((q) => source.includes(`${q}${id}${q}`)) && !isDir(path.join(folder, INSIDE, id)))
    .flatMap((id) => filesIn(path.join(own(), id)).map((f) => ({ rel: `workflow/${name}/${INSIDE}/${id}/${f}`, abs: path.join(own(), id, f) })));
});

const HEAD = "MICROSKILLS: how such work is done well. Where the step, the task or the user say otherwise, their word counts.";
/** The microskills of a call as its AI reads them, whole. */
export const microskillWords = (all: { id: string; text: string }[]): string => (all.length ? [HEAD, ...all.map((x) => `=== ${x.id} ===\n${x.text}`), "=== the end of the microskills ==="].join("\n") : "");
/** ... and as a try shows them: which, of what version, how they begin. */
export const microskillBrief = (ids: string[], folder: string): string => [HEAD, ...ids.map((id) => {
  const { spec, text, dir } = microskill(id, folder);
  return `=== ${id} ===\n(version ${spec.v}, ${text.length} signs, handed over whole; ${path.join(dir, "MICROSKILL.md")}) ${text.replace(/\s+/g, " ").slice(0, 160)}…`;
}), "=== the end of the microskills ==="].join("\n");

/** microskill_help: which there are, those for leading first; with a name its text. */
export function microskillHelp(id: string | undefined, lang: string, folder?: string): string {
  if (id) try { const { spec, text, dir } = microskill(id, folder); return `${id}, version ${spec.v}, ${path.join(dir, "MICROSKILL.md")}\n\n${text}`; } catch (e) { return e instanceof Error ? e.message.replace(/^t/, "T") : String(e); }
  const broken: string[] = [], all = idsNow(folder).flatMap((x) => { try { return [microskill(x, folder).spec]; } catch (e) { broken.push(`- ${e instanceof Error ? e.message : e}`); return []; } });
  const line = (x: Spec) => { const { name, about } = calledSo(x.id, lang, folder); return `- ${x.id}${x.group ? ` [${x.group}]` : ""}: ${name}${about ? `. ${about}` : ""}`; };
  return ["Microskills: short instructions in a craft. microskill_help(name) gives the text of one. Those for makers and checkers you hand to them in the scheme, .does(\"…\", { microskills: [\"name\"] }): Focus puts the whole text into their calls, you need not read it.",
    ...(Object.keys(FOR) as Spec["for"][]).flatMap((k) => { const l = all.filter((x) => x.for === k).sort((a, b) => a.group.localeCompare(b.group)); return l.length ? [`${FOR[k]}:`, ...l.map(line)] : []; }),
    ...(broken.length ? ["Left out:", ...broken] : []), ...(all.length ? [] : ["There are none yet."]), `The user's own lie in ${own()}, those of one scheme in ${INSIDE}/ of its folder: a folder of the name with MICROSKILL.md in it.`].join("\n");
}
