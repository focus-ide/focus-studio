// The models an AI of a tab can be given: each program says itself which it offers (Claude Code, Codex, Gemini's CLI, Grok Build).

/** A model a program offers: what it is asked for by, full name with version, its effort levels and default; runs: the id its
 *  status line then names (Claude's alias "opus" runs claude-opus-5-6). */
export interface CodexModel { slug: string; name: string; efforts: string[]; def?: string; input: string[]; runs?: string }
/** The one of the list an id means: what is asked for, else what runs. */
export const modelIn = (list: CodexModel[], id: string | undefined) => list.find((x) => x.slug === id) ?? list.find((x) => x.runs && x.runs === id);

/** The full name of a Claude model id its list does not have (claude-opus-4-20250514 -> "Opus 4"); undefined for another id. */
export function claudeModelName(id: string): string | undefined {
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id.toLowerCase());
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[3] ? `${m[2]}.${m[3]}` : m[2]}` : undefined;
}
/** Claude's models a row per family, in the order Claude gives them: the family is the first word of the name. */
export function families(list: CodexModel[]): CodexModel[][] {
  const rows = new Map<string, CodexModel[]>();
  for (const x of list) { const f = x.name.split(" ")[0]; rows.set(f, [...(rows.get(f) ?? []), x]); }
  return [...rows.values()];
}

/** "gpt-6.3-astra" -> "GPT-6.3 Astra" (a model Codex's list does not name). */
export const niceSlug = (s: string) => s.replace(/^gpt-/i, "GPT-").replace(/^(GPT-[\d.]+)-(?=[a-z])/i, "$1 ")
  .replace(/(^|[\s-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
