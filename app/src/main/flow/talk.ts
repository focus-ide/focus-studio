// The chats of a run: every square of an AI has one. A team talks its work over there, an AI alone says there what matters, the user reads
// it on the scheme and writes to them. Plain rules over plain data: who is typed what is seen to in run.ts.
import type { FlowCall, FlowChat, FlowFile, FlowRun, FlowSay, FlowSquare } from "../../flowTypes";

/** So many messages an AI alone in its square may write in a call. */
const ALONE = 20;
export const saysOf = (q: FlowSquare) => q.says ?? ALONE;
export const chatOf = (r: FlowRun, square: string): FlowChat => (r.chats ??= {})[square] ??= { says: [], heard: {} };
const inCall = (r: FlowRun, c: FlowCall) => (r.chats?.[c.square]?.says ?? []).filter((x) => x.call === c.id);

export function say(r: FlowRun, square: string, from: string, text: string, call?: number, agrees = false, files: FlowFile[] = []): FlowSay {
  const chat = chatOf(r, square), s: FlowSay = { n: (chat.says.at(-1)?.n ?? 0) + 1, from, text, at: Date.now(), ...(call ? { call } : {}), ...(agrees ? { agrees: true as const } : {}), ...(files.length ? { files } : {}) };
  chat.says.push(s);
  return s;
}
/** What the others and the user wrote that an AI does not know yet. */
export function unheard(r: FlowRun, square: string, name: string): FlowSay[] {
  const chat = r.chats?.[square], upTo = chat?.heard[name] ?? 0;
  return chat?.says.filter((x) => x.n > upTo && x.from !== name) ?? [];
}
export function hear(r: FlowRun, square: string, name: string, upTo = chatOf(r, square).says.at(-1)?.n ?? 0) {
  const chat = chatOf(r, square);
  chat.heard[name] = Math.max(chat.heard[name] ?? 0, upTo);
}
/** One who begins a new conversation in the middle of a call has heard nothing of what was said in it. */
export function unhear(r: FlowRun, square: string, name: string, call: number) {
  const chat = r.chats?.[square], first = chat?.says.find((x) => x.call === call)?.n;
  if (chat && first !== undefined) chat.heard[name] = Math.min(chat.heard[name] ?? 0, first - 1);
}
/** How many messages of AIs a call may still take. */
export const left = (r: FlowRun, q: FlowSquare, c: FlowCall) => Math.max(0, saysOf(q) - inCall(r, c).filter((x) => x.from).length);
/** Those of a team whose last word in the call is not that they agree; what was agreed on before the user said something does not count any more. all: the
 *  team, the one who gives first. */
export function against(r: FlowRun, c: FlowCall, all: string[]): string[] {
  const says = inCall(r, c), user = says.filter((x) => !x.from).at(-1)?.n ?? 0;
  return all.slice(1).filter((name) => { const last = says.filter((x) => x.from === name).at(-1); return !last?.agrees || last.n < user; });
}
/** Something was said that an AI has to answer or to go on after: the user's word, another one's; that somebody agrees wakes nobody but
 *  the one who gives, once all of them do or there is nothing more to be said. */
export function wakes(r: FlowRun, q: FlowSquare, c: FlowCall, all: string[], name: string): boolean {
  const news = unheard(r, q.id, name);
  if (news.some((x) => !x.from)) return true;
  if (news.some((x) => !x.agrees)) return left(r, q, c) > 0 || name === all[0];
  return news.length > 0 && name === all[0] && (!against(r, c, all).length || !left(r, q, c));
}
