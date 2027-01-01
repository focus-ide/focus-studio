// The chats of a run: every square of an AI has one. A team talks its work over there, an AI alone says there what matters, the user reads
// it on the scheme and writes to them. Plain rules over plain data: who is typed what is seen to in run.ts.
import type { FlowCall, FlowChat, FlowFile, FlowRun, FlowSay, FlowSquare } from "../../flowTypes";

/** So many messages an AI alone in its square may write in a call. */
const ALONE = 20;
export const saysOf = (q: FlowSquare) => q.says ?? ALONE;
export const chatOf = (r: FlowRun, square: string): FlowChat => (r.chats ??= {})[square] ??= { says: [], heard: {} };
const inCall = (r: FlowRun, c: FlowCall) => (r.chats?.[c.square]?.says ?? []).filter((x) => x.call === c.id);

const next = (chat: FlowChat) => Math.max(0, ...chat.says.map((x) => x.n)) + 1;
/** blind: the team of a square where each says first what it thinks itself: until all of them have, their words are sealed. Then they are opened all at once, under new numbers, so that they
 *  are news to everybody, whatever else was heard meanwhile. */
export function say(r: FlowRun, square: string, from: string, text: string, call?: number, agrees = false, files: FlowFile[] = [], blind: string[] = []): FlowSay {
  const chat = chatOf(r, square), spoke = (n: string) => chat.says.some((x) => x.call === call && x.from === n), sealed = !!from && call !== undefined && blind.includes(from) && !blind.every(spoke);
  const s: FlowSay = { n: next(chat), from, text, at: Date.now(), ...(call ? { call } : {}), ...(agrees && !sealed ? { agrees: true as const } : {}), ...(files.length ? { files } : {}), ...(sealed ? { sealed: true as const } : {}) };
  chat.says.push(s);
  if (sealed && blind.every(spoke)) unseal(r, square, call!);
  return s;
}
/** The first words of a blind team are opened: all have spoken, or it goes on without the others. */
export function unseal(r: FlowRun, square: string, call: number) {
  const chat = chatOf(r, square);
  for (const x of chat.says.filter((y) => y.sealed && y.call === call)) {
    chat.says.push(...chat.says.splice(chat.says.indexOf(x), 1));
    x.n = next(chat);
    x.sealed = undefined;
  }
}
/** Whose own first word a call of such a team still lacks. Until it is there nobody gives and nobody agrees; who has spoken waits. */
export const silent = (r: FlowRun, q: FlowSquare, c: FlowCall, all: string[]): string[] => (q.blind && all.length > 1 ? all.filter((n) => !inCall(r, c).some((x) => x.from === n)) : []);
/** What one may read of a chat. name "": the user, who sees everything. */
export const readable = (r: FlowRun, square: string, name: string): FlowSay[] => (r.chats?.[square]?.says ?? []).filter((x) => !name || !x.sealed || x.from === name);
/** What the others and the user wrote that an AI does not know yet. */
export function unheard(r: FlowRun, square: string, name: string): FlowSay[] {
  const upTo = r.chats?.[square]?.heard[name] ?? 0;
  return readable(r, square, name).filter((x) => x.n > upTo && x.from !== name);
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
/** How many messages of AIs a call may still take. The own first word of each of a blind team does not count. */
export const left = (r: FlowRun, q: FlowSquare, c: FlowCall) => { const by = inCall(r, c).flatMap((x) => x.from || []); return Math.max(0, saysOf(q) - by.length + (q.blind ? new Set(by).size : 0)); };
/** Those of a team whose last word in the call is not that they agree; what was agreed on before the user said something does not count any more. all: the
 *  team, the one who gives first; since: the number of the last word the user said elsewhere that holds for this call; upTo: which of them one knew as it agreed. */
export function against(r: FlowRun, c: FlowCall, all: string[], since = 0): string[] {
  const says = inCall(r, c), user = says.filter((x) => !x.from).at(-1)?.n ?? 0;
  return all.slice(1).filter((name) => { const last = says.filter((x) => x.from === name).at(-1); return !last?.agrees || last.n < user || (last.upTo ?? 0) < since; });
}
/** Something was said that an AI has to answer or to go on after: the user's word, another one's; that somebody agrees wakes nobody but
 *  the one who gives, once all of them do or there is nothing more to be said. since: as for against. */
export function wakes(r: FlowRun, q: FlowSquare, c: FlowCall, all: string[], name: string, since = 0): boolean {
  const news = unheard(r, q.id, name);
  if (news.some((x) => !x.from)) return true;
  if (news.some((x) => !x.agrees)) return left(r, q, c) > 0 || name === all[0];
  return news.length > 0 && name === all[0] && (!against(r, c, all, since).length || !left(r, q, c));
}
