// The models an AI of a tab can be given: Claude's families with their versions and effort levels, and ChatGPT's (Codex)
// as Codex itself lists them.

/** Claude's model families and the versions offered for each, newest first. */
const VERSIONS: Record<string, string[]> = {
  opus: ["5.5", "5", "4.8", "4.7", "4.6", "4.5"],
  sonnet: ["5.5", "5", "4.6", "4.5"],
  haiku: ["5.5", "4.5"],
  fable: ["5.2", "5.1", "5"],
  mythos: ["5.2", "5.1", "5"],
};
const MODELS = Object.keys(VERSIONS);
/** A version's model id: claude-opus-4-7. */
const versionId = (family: string, v: string) => `claude-${family}-${v.replace(".", "-")}`;

// A version this list does not know yet (a new release: "opus" already gives it) is learned from the status line of
// any Claude and kept for later runs: the version row offers it from then on.
const SEEN_KEY = "focus.modelVersions";
const seen: Record<string, string[]> = (() => {
  try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
})();
const newestFirst = (a: string, b: string) => {
  const [a1, a2 = 0] = a.split(".").map(Number), [b1, b2 = 0] = b.split(".").map(Number);
  return b1 - a1 || b2 - a2;
};
/** The versions offered for a family: the known ones and the ones met since, newest first. */
const versionsOf = (family: string) => [...new Set([...(VERSIONS[family] ?? []), ...(seen[family] ?? [])])].sort(newestFirst);
function learnVersion(id: string) {
  // claude-opus-5-6, claude-opus-5-6[1m], claude-opus-4-20250514 (a date, not a minor version)
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id.toLowerCase());
  if (!m || !VERSIONS[m[1]]) return;
  const v = m[3] ? `${m[2]}.${m[3]}` : m[2];
  if (versionsOf(m[1]).includes(v)) return;
  (seen[m[1]] ??= []).push(v);
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* kept for this run */ }
}
/** /effort levels ("auto" = the default). */
export const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max", "auto"];

/** Every Claude model with its version as a full name ("Opus 5.5") and its id (claude-opus-5-5), newest first per family. */
export function claudeModels(): { id: string; name: string; family: string }[] {
  return MODELS.flatMap((f) => versionsOf(f).map((v) => ({ id: versionId(f, v), name: `${f[0].toUpperCase()}${f.slice(1)} ${v}`, family: f })));
}
/** The full name of a Claude model id (claude-opus-5-5[1m] -> "Opus 5.5"); undefined for an id of no known family. */
export function claudeModelName(id: string): string | undefined {
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id.toLowerCase());
  if (!m || !VERSIONS[m[1]]) return undefined;
  learnVersion(id);
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[3] ? `${m[2]}.${m[3]}` : m[2]}`;
}

/** A model ChatGPT's Codex or Gemini's CLI offers ("codex debug models", "agy models"): slug, full name with version, its effort levels and default. */
export interface CodexModel { slug: string; name: string; efforts: string[]; def?: string; input: string[] }
/** "gpt-6.3-astra" -> "GPT-6.3 Astra" (a model Codex's list does not name). */
export const niceSlug = (s: string) => s.replace(/^gpt-/i, "GPT-").replace(/^(GPT-[\d.]+)-(?=[a-z])/i, "$1 ")
  .replace(/(^|[\s-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
