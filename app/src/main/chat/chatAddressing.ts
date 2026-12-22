// Whom a message speaks to, and how it reads for an AI: its header, its text, its attachments.
import * as fs from "fs";
import * as path from "path";
import type { MemberKind } from "../../tabTypes";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { nameParts, NAMES } from "../members/names";
import { duoRel } from "../tabs/tabFolders";
import { othersOf } from "../tabs/tabs";
import { duoImgDir, duoLock } from "./chatImages";
import { duoMediaNote } from "./chatMedia";
import { type DuoAgent, type DuoFrom, type DuoMsg, type DuoState, nameOf } from "./chatState";

/** One chat message as an AI gets it: '#n Author (to whom it is addressed; reply to #m Author): text'. The text's further
 *  lines and the attachments are indented under it, so a line inside a message that looks like a header stays its text;
 *  files are relative to the tab's folder. */
export function duoLine(id: string, m: DuoMsg, st: DuoState, agent: DuoAgent): string {
  const re = m.re != null ? st.msgs.find((x) => x.n === m.re) : undefined;
  const lines = m.text ? m.text.split(/\r?\n/) : [];
  const extra = [
    ...(m.images?.length ? [`[images: ${m.images.map((p) => duoRel(id, p)).join(", ")} - chat_media(${m.n}) shows them]`] : []),
    ...(m.media?.length ? duoMediaNote(id, m, agent).split("\n") : []),
  ];
  const about = [m.to ? `to ${m.to.map((x) => (x === agent ? "you" : nameOf(id, x))).join(", ")}` : "", re ? `reply to #${re.n} ${nameOf(id, re.from)}` : ""]
    .filter(Boolean).join("; ");
  const head = `#${m.n} ${nameOf(id, m.from)}${about ? ` (${about})` : ""}` +
    `${m.like ? ` [the user ${m.like > 0 ? "👍" : "👎"}]` : ""}:`;
  return head + (lines.length ? ` ${lines[0]}` : "") + [...lines.slice(1), ...extra].map((l) => `\n  ${l}`).join("");
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** An AI's name in a text: as it is or in its Russian spelling, any case, with a short Russian ending or as @name. */
function nameRe(name: string): RegExp {
  const [base, num] = nameParts(name);
  const forms = [base, ...(NAMES[base]?.split("|") ?? [])]
    .map((n) => (/[ая]$/i.test(n) ? `${escRe(n.slice(0, -1))}(?:а|я|ы|и|е|у|ю|ой|ей)` : `${escRe(n)}(?:а|у|ом|ем|е)?`)); // i18n-ignore: endings
  return new RegExp(`(?<![\\p{L}\\p{N}])@?(?:${forms.join("|")})${num}(?![\\p{L}\\p{N}])`, "iu");
}
const FAMILY: Record<MemberKind, string> = { claude: "claude|клод(?:а|у|ы)?", codex: "chatgpt|gpt|codex|чатгпт|жпт|кодекс" }; // i18n-ignore: how they are called
/** Whom a message names: only they are woken. An AI's name anywhere in it; a message that begins with a family's word
 *  ("Claude, ..." or "Claude and GPT, ...") speaks to all of that family. Nobody named: undefined, everyone wakes. */
export function addressed(id: string, from: DuoFrom, text: string): string[] | undefined {
  const list = othersOf(id, from), hits = new Set(list.filter((m) => m.name && nameRe(m.name).test(text)).map((m) => m.id));
  if (!hits.size) {
    for (let rest = text.trimStart(); ; ) {
      const kind = (["claude", "codex"] as const).find((k) => new RegExp(`^@?(?:${FAMILY[k]})(?![\\p{L}\\p{N}])`, "iu").test(rest));
      if (!kind) break;
      for (const m of list) if (m.kind === kind) hits.add(m.id);
      const next = rest.replace(/^@?[\p{L}\p{N}]+/u, "").replace(/^\s*(?:,|&|\+|(?:и|and)(?=\s))\s*/iu, ""); // i18n-ignore: "and"
      if (next === rest) break;
      rest = next;
    }
  }
  return hits.size ? [...hits] : undefined;
}
/** The message wakes this AI. */
export const wakes = (m: DuoMsg, mid: string) => !m.quiet && (!m.to || m.to.includes(mid));

const DUO_TEXT_MAX = 20_000;
/** A message's text as the chat holds it: one longer than the chat takes goes whole into a file of the chat, its beginning and
 *  the file's place stand in the message. */
export function duoBody(id: string, n: number, text: string): string {
  if (text.length <= DUO_TEXT_MAX) return text;
  const file = path.join(duoImgDir(id), `${n}-text.txt`);
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); duoLock(file); }
  catch (e) { log(`long message: ${e}`); return text; }
  return `${text.slice(0, DUO_TEXT_MAX).trimEnd()}\n\n${tr("main.longText", { n: text.length, file: duoRel(id, file) })}`;
}
