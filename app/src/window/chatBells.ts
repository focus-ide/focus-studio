// The alarms the AIs set for themselves, in the chat: one short line each - whose and when. What it says is a click away, that it
// rang needs no line of its own, and one set after another joins the line of the one before.
import type { Bell, ChatMsg } from "../bridge.js";
import type { MemberInfo } from "../tabTypes.js";
import { CLOCK, hhmm } from "./alarmRow.js";
import { h } from "./helpers.js";
import { lang, t } from "./i18n.js";
import { whoLine } from "./llmIcons.js";
import { fullName } from "./members.js";

/** A message as the list has it. earlier: the alarms of that AI that rang before this one, with nothing said between. */
export type Line = ChatMsg & { earlier?: Bell[] };

/** So many times stand in a line, the last ones. */
const TIMES = 3;

/** Whether the person sees the message in the list: not how a workflow goes on (the scheme shows it), nor that an AI's alarm rang. */
export const listed = (m: ChatMsg) => !m.onScheme && !m.bell?.rang;
/** The new alarm in the line of the one before it: of the same AI, over, nothing between. */
export function joined(last: Line | undefined, m: ChatMsg, runs: (aid: string) => boolean): Line | undefined {
  if (!last?.bell || !m.bell || last.bell.by !== m.bell.by || (last.alarm && runs(last.alarm))) return undefined;
  return { ...m, earlier: [...(last.earlier ?? []), last.bell] };
}
/** The messages as the list shows them. */
export function lines(all: ChatMsg[], runs: (aid: string) => boolean): Line[] {
  const out: Line[] = [];
  for (const m of all) if (listed(m)) { const j = joined(out.at(-1), m, runs); if (j) out[out.length - 1] = j; else out.push(m); }
  return out;
}

/** "11:38"; of another day - with its date. */
function stamp(at: number): string {
  const d = new Date(at), far = d.toDateString() !== new Date().toDateString();
  return far ? `${d.toLocaleDateString(lang(), { day: "numeric", month: "short" }).replace(".", "")} ${hhmm(d)}` : hhmm(d);
}
/** The line: "Claude John: alarms 11:34, 11:36"; a click shows what they say. open: it was shown before the line was drawn anew. */
export function bellLine(m: Line, all: MemberInfo[], open: boolean): HTMLElement {
  const b = m.bell!, bells = [...(m.earlier ?? []), b], mem = all.find((x) => x.id === b.by), name = mem ? fullName(mem) : b.name;
  const when = (bells.length > TIMES ? "… " : "") + bells.slice(-TIMES).map((x) => stamp(x.at)).join(", ");
  const line = h("div", "chat-msg from-focus chat-bell"), head = h("button", "chat-bell-head"), icon = h("span", "alarm-ic"), says = h("div", "chat-bell-says");
  icon.innerHTML = CLOCK;
  head.append(icon, whoLine(t(bells.length > 1 ? "alarm.lines" : "alarm.line", { name, when }), all));
  head.title = b.words;
  // the same words of alarms in a row are said once
  for (const x of bells.filter((x, i) => x.words !== bells[i + 1]?.words)) says.append(h("p", "", `${stamp(x.at)}  ${x.words}`));
  const show = (on: boolean) => { says.hidden = !on; line.classList.toggle("open", on); head.setAttribute("aria-expanded", String(on)); };
  show(open);
  head.addEventListener("click", () => show(says.hidden));
  line.append(head, says);
  return line;
}
