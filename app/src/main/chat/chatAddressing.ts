// Whom a message speaks to, and how it reads for an AI: its header, its text, its attachments.
import * as fs from "fs";
import * as path from "path";
import type { MemberKind } from "../../tabTypes";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { nameParts, spellings } from "../members/names";
import { relToTab } from "../tabs/tabFolders";
import { othersOf } from "../tabs/tabs";
import { chatImageDir, lockFile } from "./chatImages";
import { clipsNote } from "./chatMedia";
import { type MemberId, type MessageFrom, type ChatMsg, type TabState, nameOf } from "./chatState";

/** One chat message as an AI gets it: '#n Author (to whom it is addressed; reply to #m Author): text'. The text's further
 *  lines and the attachments are indented under it, so a line inside a message that looks like a header stays its text;
 *  files are relative to the tab's folder. */
export function messageLine(id: string, m: ChatMsg, st: TabState, agent: MemberId): string {
  const re = m.re != null ? st.msgs.find((x) => x.n === m.re) : undefined;
  const lines = m.text ? m.text.split(/\r?\n/) : [];
  const extra = [
    ...(m.images?.length ? [`[images: ${m.images.map((p) => relToTab(id, p)).join(", ")} - chat_media(${m.n}) shows them]`] : []),
    ...(m.media?.length ? clipsNote(id, m, agent).split("\n") : []),
  ];
  const about = [m.to && m.from !== "user" ? `to ${m.to.map((x) => (x === agent ? "you" : nameOf(id, x))).join(", ")}` : "", re ? `reply to #${re.n} ${nameOf(id, re.from)}` : "",
    m.alarm && m.from === "user" ? "by an alarm the user set earlier" : ""]
    .filter(Boolean).join("; ");
  const head = `#${m.n} ${nameOf(id, m.from)}${about ? ` (${about})` : ""}` +
    `${m.like ? ` [the user ${m.like > 0 ? "👍" : "👎"}]` : ""}:`;
  return head + (lines.length ? ` ${lines[0]}` : "") + [...lines.slice(1), ...extra].map((l) => `\n  ${l}`).join("");
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** An AI's name in a text: as it is or in its Russian spelling, any case, with a short Russian ending or as @name. */
function nameRe(name: string): RegExp {
  const [base, num] = nameParts(name);
  const forms = [base, ...spellings(base)]
    .map((n) => (/[ая]$/i.test(n) ? `${escRe(n.slice(0, -1))}(?:а|я|ы|и|е|у|ю|ой|ей)` : `${escRe(n)}(?:а|у|ом|ем|е)?`)); // i18n-ignore: endings
  return new RegExp(`(?<![\\p{L}\\p{N}])@?(?:${forms.join("|")})${num}(?![\\p{L}\\p{N}])`, "giu");
}
/** The text names this AI. */
export const mentions = (text: string, name: string) => nameRe(name).test(text);
/** The text with another name in place of this one, in the alphabet each place has. */
export function renamed(text: string, was: string, name: string): string {
  const [base, num] = nameParts(name), ru = spellings(base)[0];
  return text.replace(nameRe(was), (x) => (x.startsWith("@") ? "@" : "") + (ru && /\p{Script=Cyrillic}/u.test(x) ? ru + num : name));
}
const FAMILY: Record<MemberKind, string> = { claude: "claude|клод(?:а|у|ы)?", codex: "chatgpt|gpt|codex|чатгпт|жпт|кодекс", // i18n-ignore: how they are called
  gemini: "gemini|antigravity|дж[еи]мин[аеи]й?|гемини", grok: "grok|грок(?:а|у)?" }; // i18n-ignore: how they are called
/** Whom a message names: an AI's message wakes only them, the user's wakes everyone all the same. An AI's name anywhere in it; a message that begins with a family's word
 *  ("Claude, ..." or "Claude and GPT, ...") speaks to all of that family. Nobody named: undefined, everyone wakes. */
export function addressed(id: string, from: MessageFrom, text: string): string[] | undefined {
  const list = othersOf(id, from), hits = new Set<string>();
  let left = text; // "John 2" is taken out before "John" is looked for
  for (const m of list.filter((x) => x.name).sort((a, b) => b.name!.length - a.name!.length)) {
    const without = left.replace(nameRe(m.name!), " | ");
    if (without !== left) { hits.add(m.id); left = without; }
  }
  if (!hits.size) {
    for (let rest = text.trimStart(); ; ) {
      const kind = (["claude", "codex", "gemini", "grok"] as const).find((k) => new RegExp(`^@?(?:${FAMILY[k]})(?![\\p{L}\\p{N}])`, "iu").test(rest));
      if (!kind) break;
      for (const m of list) if (m.kind === kind) hits.add(m.id);
      const next = rest.replace(/^@?[\p{L}\p{N}]+/u, "").replace(/^\s*(?:,|&|\+|(?:и|and)(?=\s))\s*/iu, ""); // i18n-ignore: "and"
      if (next === rest) break;
      rest = next;
    }
  }
  return hits.size ? list.filter((m) => hits.has(m.id)).map((m) => m.id) : undefined;
}
/** The message wakes this AI: the user's word every one of them (a name in it may be only a mention), an AI's only those it names. */
export const wakes = (m: ChatMsg, mid: string) => !m.quiet && (m.from === "user" || named(m, mid));
/** The message names this AI, or nobody: an answer is expected of it. */
export const named = (m: ChatMsg, mid: string) => !m.to || m.to.includes(mid);

const TEXT_MAX = 20_000;
/** A message's text as the chat holds it: one longer than the chat takes goes whole into a file of the chat, its beginning and
 *  the file's place stand in the message. */
export function messageBody(id: string, n: number, text: string): string {
  if (text.length <= TEXT_MAX) return text;
  const file = path.join(chatImageDir(id), `${n}-text.txt`);
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); lockFile(file); }
  catch (e) { log(`long message: ${e}`); return text; }
  return `${text.slice(0, TEXT_MAX).trimEnd()}\n\n${tr("main.longText", { n: text.length, file: relToTab(id, file) })}`;
}
