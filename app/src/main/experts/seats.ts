// The team of an expert as it is on this computer now: which program, which model by which name, or why one of them cannot come.
import type { ExpertInfo, ExpertMember } from "../../expertTypes";
import type { MemberKind } from "../../tabTypes";
import { tr, uiLang } from "../core/strings";
import { calledSo } from "../flow/microskills";
import { claudeModels } from "../members/claudeModels";
import { type CodexModel, codexModels } from "../members/codexProgram";
import { geminiModels } from "../members/geminiProgram";
import { grokModels } from "../members/grokProgram";
import { since } from "../members/memberState";
import { claudeVersionNow } from "../members/programs";
import { type Card, card, cardTexts, expertIds, isBuiltin, isOn, STRONGEST } from "./cards";
import { programOf } from "./turn";

export interface Seat { kind: MemberKind; name: string; model?: string; effort?: string; missing?: string }
/** What an adviser on Claude stands on is there from this version on (2.1.x): --restricted and --permission-prompts. */
const CLAUDE_LEAST = 259;
const KIND_NAME: Record<MemberKind, string> = { claude: "Claude", codex: "ChatGPT", gemini: "Gemini", grok: "Grok" };
const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]; // from the least

/** Why its program cannot be taken at all, by a look at the computer alone. */
function noProgram(kind: MemberKind): string | undefined {
  if (!programOf(kind)) return tr("expertWhy.noProgram");
  const v = kind === "claude" ? claudeVersionNow() : "";
  return v && !since(v, CLAUDE_LEAST) ? tr("expertWhy.oldProgram", { version: v, least: `2.1.${CLAUDE_LEAST}` }) : undefined;
}
/** The effort as the model has it: one it does not know becomes the nearest below. */
function effortOf(list: string[] | undefined, want: string | undefined): string | undefined {
  if (!want || !list?.length || list.includes(want)) return want;
  return EFFORTS.slice(0, Math.max(0, EFFORTS.indexOf(want))).reverse().find((e) => list.includes(e));
}
/** What the lists said last, by the AI and the model as a card names it. */
const known = new Map<string, Seat>();
/** ... and what can be shown before they say anything: the programs are asked for their models anew now and then, which takes seconds. */
function seatSoon(m: ExpertMember): Seat {
  const missing = noProgram(m.kind), was = known.get(`${m.kind} ${m.model} ${m.effort}`);
  return was && !missing ? was : { kind: m.kind, name: m.model === STRONGEST || !m.model ? KIND_NAME[m.kind] : m.model, ...(m.effort ? { effort: m.effort } : {}), ...(missing ? { missing } : {}) };
}
/** sub: the subscription it would work under. A model that is not offered is not replaced by another one: then this one does not come. */
async function seatOf(m: ExpertMember, sub?: string): Promise<Seat> {
  const missing = noProgram(m.kind), seat = (name: string, model?: CodexModel, why?: string, id = model?.slug): Seat => ({ kind: m.kind, name, ...(id ? { model: id } : {}), ...(why ? { missing: why } : {}), ...(m.effort ? { effort: effortOf(model?.efforts, m.effort) } : {}) });
  const wants = m.model === STRONGEST ? KIND_NAME[m.kind] : m.model ?? KIND_NAME[m.kind];
  if (missing) return seat(wants, undefined, missing);
  const list = await { claude: () => claudeModels(sub), codex: () => codexModels(sub), gemini: geminiModels, grok: grokModels }[m.kind]();
  if (!m.model) return seat(wants);
  // Claude Code has a name that is always its strongest; the others list their models from the strongest down
  const id = m.model !== STRONGEST ? m.model : m.kind === "claude" ? "opus" : list[0]?.slug, model = list.find((x) => x.slug === id) ?? list.find((x) => x.runs && x.runs === id);
  if (model) return seat(model.name, model);
  if (m.kind === "claude" && !list.length) return seat(m.model === STRONGEST ? "Opus" : wants, undefined, undefined, id); // (its list did not come: the program itself will say)
  return seat(wants, undefined, list.length ? tr("expertWhy.noModel", { model: wants }) : tr("expertWhy.noModels"));
}
export const seatsOf = (c: Card, subs: (kind: MemberKind) => string | undefined = () => undefined) => Promise.all(c.members.map((m) => seatOf(m, subs(m.kind))));
/** Why nobody of a team can answer; undefined: somebody can, and one is enough. */
export function nobody(seats: Seat[]): string | undefined {
  return seats.some((s) => !s.missing) ? undefined : seats.length === 1 ? seats[0].missing : tr("expertWhy.nobody", { why: seats.flatMap((s) => (s.missing ? [`${s.name}: ${s.missing}`] : [])).join("; ") });
}

/** The team as it is known now, without waiting for anything. */
export const seatsSoon = (c: Card): Seat[] => c.members.map(seatSoon);
/** Why none of a team could ever come here: not one of its programs is on this computer. Models and limits come and go, they do not count. */
export const noneHere = (c: Card): string | undefined => nobody(seatsSoon(c).map((s) => ({ ...s, missing: noProgram(s.kind) })));
/** All of them, for the settings. soon: without waiting for the lists of models. */
export const expertList = (soon = false): Promise<ExpertInfo[]> => Promise.all(expertIds().map(async (id): Promise<ExpertInfo> => {
  const own = isBuiltin(id) ? { builtin: true as const } : {};
  try {
    const c = card(id), seats = soon ? seatsSoon(c) : await seatsOf(c), why = nobody(seats);
    if (!soon) c.members.forEach((m, i) => known.set(`${m.kind} ${m.model} ${m.effort}`, seats[i]));
    return { id, ...own, ...cardTexts(c), words: c.words, members: c.members, microskills: c.microskills, on: isOn(id), ...(why ? { why } : {}),
      seats: seats.map(({ model: _model, ...s }) => s), skills: c.microskills.map((x) => ({ id: x, name: calledSo(x, uiLang()).name })) };
  } catch (e) { return { id, ...own, name: id, about: "", words: "", members: [], microskills: [], on: isOn(id), why: e instanceof Error ? e.message : String(e), seats: [], skills: [] }; }
}));
/** Those that can be asked, by a look at the computer alone (the rules an AI starts with do not wait for lists of models). */
export const expertsHere = (): { id: string; about: string }[] => expertIds().filter(isOn).flatMap((id) => {
  try { const c = card(id), { name, about } = cardTexts(c); return c.members.some((m) => !noProgram(m.kind)) ? [{ id, about: `${name}. ${about}` }] : []; } catch { return []; }
});
