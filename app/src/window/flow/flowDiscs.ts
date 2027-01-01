// The makers of the steps as large discs with a white mark: every family in its colour, several of one family in shades of it; the user, a program, a
// stage. From these colours come the ribbons too: from the one who gives to the one who takes.
import type { MemberInfo } from "../../tabTypes.js";
import { h } from "../helpers.js";
import { t } from "../i18n.js";
import { aiMark } from "../subs.js";
import { sign } from "./flowParts.js";

/** From the light to the dark of a disc. */
export type Hue = readonly [string, string];
const AIS: Record<string, readonly Hue[]> = {
  claude: [["#ffb489", "#cc5426"], ["#ffa9b6", "#c23d55"], ["#ffd98a", "#b98312"], ["#f2b9a6", "#a8573f"]],
  codex: [["#5cf0c4", "#118a68"], ["#b4ee86", "#4c8c22"], ["#7be6f2", "#137f90"], ["#e2ec8c", "#7c8a1e"]],
  gemini: [["#cdbcff", "#6a45d6"], ["#f0b6f2", "#9a3fa6"], ["#b9c4ff", "#4557c4"], ["#dccbe8", "#7d5a94"]],
  grok: [["#7be9f7", "#0d8aa3"], ["#a6e3ea", "#37707c"], ["#6fc6e2", "#0b5a78"], ["#d2f7ff", "#2f9db3"]],
};
export const YOU: Hue = ["#8dc0ff", "#2566dd"], CODE: Hue = ["#9db4cc", "#3c4a5e"], STAGE_HUE: Hue = ["#a9c4e4", "#4a6488"], DONE: Hue = ["#6fe6ae", "#1f8a5c"];
export const hueOf = (x: Pick<MemberInfo, "kind" | "tint">): Hue => { const l = AIS[x.kind] ?? AIS.claude; return l[Math.max(0, x.tint || 0) % l.length]; };

const dressed = <E extends HTMLElement>(el: E, [a, b]: Hue, tip: string): E => { el.style.setProperty("--a", a); el.style.setProperty("--b", b); el.title = tip; return el; };
/** An AI: a click tells of it. */
export function aiDisc(info: Pick<MemberInfo, "kind" | "tint" | "sub">, name: string, open?: (at: HTMLElement) => void, cls = ""): HTMLElement {
  const el = dressed(h(open ? "button" : "i", `flow-disc ${cls}`.trim()), hueOf(info), name);
  const mark = aiMark(info);
  for (const x of [mark, ...Array.from(mark.querySelectorAll<HTMLElement>("img"))]) { x.removeAttribute("title"); if (x instanceof HTMLImageElement && x.classList.contains("llm")) x.src = x.src.replace(/llm\/(\w+)\.png$/, "llm/white/$1.png"); }
  el.append(mark);
  if (open) { el.setAttribute("aria-label", name); el.addEventListener("click", (e) => { e.stopPropagation(); open(el); }); }
  return el;
}
/** The user: a little person, white and full as the marks of the AIs. */
const PERSON = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="7.300" r="4.500"/><path d="M3.500 20.300c0-4.500 3.600-7 8.500-7s8.500 2.500 8.500 7c0 .700-.500 1.200-1.200 1.200H4.700c-.700 0-1.200-.500-1.200-1.200z"/></svg>';
export const youDisc = (cls = "") => { const el = dressed(h("i", `flow-disc you ${cls}`.trim()), YOU, t("flow.you")); el.innerHTML = PERSON; return el; };
/** The small mark of an expert, where one AI has the mark of its family. */
export const expertMark = () => { const el = h("i", "flow-xmark"); el.innerHTML = sign("expert"); return el; };
/** A step without an AI, by a sign. */
export const signDisc = (icon: Parameters<typeof sign>[0], hue: Hue, tip = "", cls = "") => { const el = dressed(h("i", `flow-disc ${cls}`.trim()), hue, tip); el.innerHTML = sign(icon); return el; };
