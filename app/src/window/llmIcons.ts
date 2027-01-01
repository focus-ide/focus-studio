// The marks of the LLM families (static/llm/<family>.png, 96x96, transparent). An AI of a tab is shown as its family's mark
// and its own name; the family's word stays in the mark's hint and in every text the AIs read. Families no AI of Focus is
// of yet have their marks here too; one that is not in the table gets "other".
import type { MemberInfo, MemberKind } from "../tabTypes.js";

/** Family (the mark's file name): what it is called. */
export const LLM: Record<string, string> = {
  claude: "Claude", gpt: "GPT", gemini: "Gemini", grok: "Grok", deepseek: "DeepSeek", qwen: "Qwen", kimi: "Kimi", glm: "GLM",
  minimax: "MiniMax", mistral: "Mistral", llama: "Llama", copilot: "Copilot", perplexity: "Perplexity", cohere: "Cohere",
  nova: "Nova", nemotron: "Nemotron", phi: "Phi", gemma: "Gemma", doubao: "Doubao", ernie: "ERNIE", hunyuan: "Hunyuan", yi: "Yi",
  step: "Step", mimo: "MiMo", granite: "Granite", jamba: "Jamba", falcon: "Falcon", reka: "Reka", composer: "Composer",
  internlm: "InternLM", baichuan: "Baichuan", spark: "Spark", sarvam: "Sarvam", longcat: "LongCat", smollm: "SmolLM", other: "AI",
};
/** The kinds of AIs, in the order of the menus. */
export const KINDS: MemberKind[] = ["claude", "codex", "gemini", "grok"];
const FAMILY: Record<MemberKind, string> = { claude: "claude", codex: "gpt", gemini: "gemini", grok: "grok" };
/** The family's word of an AI: "Claude", "GPT", "Gemini", "Grok". */
export const familyName = (kind: MemberKind) => LLM[FAMILY[kind]];

/** The mark, as high as the words around it. */
export function llmIcon(kind: MemberKind): HTMLImageElement {
  const f = FAMILY[kind] ?? "other", img = document.createElement("img");
  img.className = "llm";
  img.src = `llm/${f}.png`;
  img.alt = img.title = LLM[f];
  img.draggable = false;
  img.decoding = "sync"; // put anew with its line: no empty frame
  return img;
}
/** An AI as the person sees it: the mark and the name. */
export function whoEl(m: Pick<MemberInfo, "kind" | "name">, cls = ""): HTMLElement {
  const el = document.createElement("span");
  el.className = `who ${cls}`.trim();
  el.append(llmIcon(m.kind), m.name);
  return el;
}
/** A line of words with the AIs' full names in it ("Claude John is typing"): each name shown as the mark and the name. */
export function whoLine(text: string, all: MemberInfo[]): DocumentFragment {
  const out = document.createDocumentFragment();
  const names = all.map((m) => ({ m, full: `${familyName(m.kind)} ${m.name}` })).sort((a, b) => b.full.length - a.full.length);
  for (let rest = text; rest;) {
    let at = -1, hit: (typeof names)[number] | undefined;
    for (const n of names) {
      const i = rest.indexOf(n.full);
      if (i >= 0 && (at < 0 || i < at)) { at = i; hit = n; }
    }
    if (!hit) { out.append(rest); break; }
    if (at) out.append(rest.slice(0, at));
    out.append(whoEl(hit.m));
    rest = rest.slice(at + hit.full.length);
  }
  return out;
}
