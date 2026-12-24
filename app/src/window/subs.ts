// The subscriptions the AIs work under, as main last told them: whose an AI is, its icon on the AI's mark, its name.
import type { AiPick, MemberKind, SubInfo } from "../tabTypes.js";
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import { llmIcon } from "./llmIcons.js";

let subs: SubInfo[] = [];
export const setSubs = (list: SubInfo[] | null | undefined) => { subs = list ?? []; };
export const allSubs = () => subs;
export const subOf = (ai: AiPick) => subs.find((x) => x.kind === ai.kind && x.id === (ai.sub ?? ""));
const several = (kind: MemberKind) => subs.filter((x) => x.kind === kind).length > 1;
/** What can be taken of a kind: one AI for each of its subscriptions. */
export const picksOf = (kind: MemberKind): AiPick[] => {
  const own = subs.filter((x) => x.kind === kind);
  return own.length ? own.map((x) => ({ kind, ...(x.id ? { sub: x.id } : {}) })) : [{ kind }];
};
/** One word for a kind and its subscription, as the accounts' limits are kept (AllLimits). */
export const aiKey = (ai: AiPick) => (ai.sub ? `${ai.kind}:${ai.sub}` : ai.kind);
/** The name of its subscription when its kind has several of them. */
export const subName = (ai: AiPick) => (several(ai.kind) ? subOf(ai)?.name ?? "" : "");
/** After a word about an AI: the subscription's name, " · Work". */
export const subWord = (ai: AiPick) => { const name = subName(ai); return name ? ` · ${name}` : ""; };
export const subLine = (ai: AiPick) => { const name = subName(ai); return name ? t("subs.line", { name }) : ""; };

/** Two sets of twenty, each of one colour (static/sub/<set>-<name>.png, 96x96, transparent). */
const NAMES = ["home", "work", "office", "screen", "study", "cup", "game", "rocket", "star", "heart", "bolt", "moon", "sun", "leaf", "flask", "key", "crown", "gem", "flag", "paw"];
export const SUB_ICONS = ["blue", "gold"].flatMap((set) => NAMES.map((n) => `${set}-${n}`));
export function subIcon(icon: string): HTMLImageElement {
  const img = h("img", "sub-ic") as HTMLImageElement;
  img.src = `sub/${icon}.png`;
  img.alt = "";
  img.draggable = false;
  img.decoding = "sync";
  return img;
}
/** An AI's mark, its subscription's icon over the corner if it has one. */
export function aiMark(ai: AiPick): HTMLElement {
  const mark = llmIcon(ai.kind), icon = subOf(ai)?.icon;
  if (!icon) return mark;
  const box = h("span", "aim");
  box.append(mark, subIcon(icon));
  return box;
}
