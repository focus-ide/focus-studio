// Typing into an AI's terminal: when it is ready for it, and never over what the person is doing there.
import { steersNow, takeNews } from "../chat/chatDelivery";
import { chatDue } from "../chat/chatReading";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { moving } from "../git/repoLock";
import { type Member, tabs } from "../tabs/tabs";
import { startOver } from "./memberLifecycle";
import { asksPerson, helpersOf, isBusy, showMember } from "./memberState";

/** Typed as a paste, then Enter (as a person's message goes in). over: whether the Enter went to the terminal the text was
 *  put into (it may have ended or been started again in between). */
export function typeIn(m: Member, text: string, over?: (sent: boolean) => void) {
  const p = m.pty;
  if (!p) { over?.(false); return; }
  // control characters in a text could end the paste and act as keys
  p.write(`\x1b[200~${text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")}\x1b[201~`);
  setTimeout(() => {
    const sent = m.pty === p;
    if (sent) p.write("\r");
    over?.(sent);
  }, 150);
}

/** A line for an AI (a slash command, Focus's word), typed in once it is up and free. */
export function memberSend(m: Member, text: string) {
  if (m.gone || !text.trim()) return;
  m.inbox.push(text);
  flush(m);
}

export const flushLater = (m: Member, ms: number) => { clearTimeout(m.flushTimer); m.flushTimer = setTimeout(() => flush(m), ms); };

/** What waits for an AI goes into its terminal when it is up and free: never into one that asks the person something.
 *  The person's own word in the chat (and Focus's word that the tab's folder moved) goes into a working one at once. */
export function flush(m: Member) {
  if (m.gone || !tabs.has(m.tab.id) || !m.pty || !m.up || asksPerson(m)) return;
  if (m.again && !isBusy(m)) return; // about to be restarted by the person: the new process takes them
  const chat = () => chatDue(m);
  if (!m.inbox.length && !m.switchTo && !chat()) return;
  const busy = isBusy(m), steer = busy && steersNow(m);
  if (busy && !steer) { // its turn's end asks again; a spinner alone (Claude) has no such end
    if (m.kind === "claude" && m.state !== "busy") flushLater(m, 1600);
    return;
  }
  if (!busy && m.tab.repo && moving.has(projectKey(m.tab.repo))) { flushLater(m, 1000); return; } // it would begin to work in a folder that is on its way
  // The last one typed in may not have reached its turn yet: the next waits for that turn (a slash command starts none).
  // Into a working turn only a moment between two pastes is needed.
  const wait = (m.sentAt ?? 0) + (steer || m.sentCmd ? 1500 : 4000) - Date.now();
  if (wait > 0) { flushLater(m, wait); return; }
  const more = () => { if (m.inbox.length || m.switchTo || chat()) flushLater(m, m.sentCmd ? 1600 : 4500); };
  // Gemini would keep a model named in its console as the person's own setting: it starts again with it, its conversation goes on
  if (!steer && m.switchTo && m.kind === "gemini" && !helpersOf(m)) { void startOver(m, true); return; }
  if (!steer && m.switchTo && m.kind !== "gemini") {
    const s = m.switchTo;
    m.switchTo = undefined;
    m.sentAt = Date.now();
    m.sentCmd = true;
    m.model = { name: s.model, id: s.model, effort: s.effort };
    showMember(m);
    const p = m.pty;
    p.write(`/model ${s.model} --reasoning=${s.effort}`); // typed as keys, as a person would; Codex answers "Model changed to ..."
    setTimeout(() => { if (m.pty === p) p.write("\r"); }, 150);
    more();
    return;
  }
  // What came to the chat meanwhile goes in as one batch, made now (what it has read since is left out). It waits on, and so
  // does a line of the inbox, until its Enter is in.
  const box = m.inbox, next = !steer && box.length ? { text: box[0], over: (sent: boolean) => { if (sent) box.shift(); } } : takeNews(m);
  if (!next) return;
  const text = next.text;
  m.sentAt = Date.now();
  m.sentTurns = m.turns ?? 0;
  m.sentCmd = !steer && /^\/\w/.test(text);
  if (m.kind === "codex" && !steer && !m.sentCmd && m.rollout) m.busy = true; // its task_started follows; task_complete frees it
  typeIn(m, text, (sent) => {
    next.over(sent);
    if (!sent) log(`${m.kind} [${m.tab.id}:${m.id}]: its terminal went before the Enter; what was typed in waits for the next one`);
    if (!m.gone && tabs.has(m.tab.id)) more();
  });
}
