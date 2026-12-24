// What the AIs of a tab ask Focus for (their tools' calls, brought by the tab's server): a frame on the page, a project or
// a branch, another tab, the board, the result, the chat, a report. Each request gets an answer in words for the AI.
import type { JumpAnswer } from "../bridge.js";
import type { FrameKind, FrameSet, MemberKind } from "../tabTypes.js";
import { api } from "./boot.js";
import { showError } from "./confirmDialogs.js";
import { SETS, SET_IDS } from "./frames.js";
import { words } from "./helpers.js";
import { t } from "./i18n.js";
import { KINDS } from "./llmIcons.js";
import { fullName } from "./members.js";
import { ReportNotice } from "./reportDialog.js";
import { toVerdict } from "./reviewVerdict.js";
import { TabPage } from "./tabPage.js";
import { activate, current, openTab, pages } from "./tabs.js";
import type { Socket } from "./tabServer.js";
import { player, saveSoon } from "./windowState.js";
import { parseYoutube } from "./youtube.js";

/** Words added to a board's answer: into the text of one that comes with a picture (JSON {text, image}). */
function withWords(answer: string, more: string): string {
  if (!more) return answer;
  try {
    const o = JSON.parse(answer);
    if (typeof o?.text === "string" && o.image) return JSON.stringify({ ...o, text: o.text + more });
  } catch { /* plain words */ }
  return answer + more;
}

/** As many AIs as open_chat seats in a new tab. */
const TEAM = 6;

export class TabRequests {
  constructor(private readonly page: TabPage) {}

  /** What an AI asked for; the answer for it. */
  async act(msg: any, s: Socket): Promise<string> {
    const id = this.page.info.id, agent = String(msg.agent ?? ""), str = (v: unknown) => (v ? String(v) : undefined);
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    /** The answer of a move or a project's action; the person hears of an error too. */
    const told = (r: string | JumpAnswer) => {
      if (typeof r === "string") return r;
      if (r.error) void showError(r.error.message, r.error.details);
      return r.text;
    };
    switch (msg.action) {
      case "frames": return this.framesTool(msg, agent);
      case "youtube": return this.youtube(msg, agent);
      case "create_pr": return this.page.files.pr(msg.title ?? undefined, msg.description ?? undefined);
      case "focus_projects": return told(await api.focusProjects(id));
      case "add_project": return told(await api.addProjectAt(id, String(msg.path ?? "")));
      case "use_project": case "open_branch": {
        const was = this.page.info, wanted = String(msg.branch ?? "");
        const r = msg.action === "use_project"
          ? await api.useProject(id, String(msg.project ?? ""), str(msg.branch), msg.create === true, str(msg.base))
          : await api.openBranch(id, wanted, msg.create === true, str(msg.base), msg.jump === true);
        const other = typeof r === "object" && "activate" in r && r.activate ? pages.get(String(r.activate)) : undefined;
        if (other && other !== this.page) { if (current === this.page) activate(other); } // the person is in another tab: they stay there
        else if (wanted && this.page.info.branch && (this.page.info !== was || this.page.info.branch === wanted)) this.page.frames.open("git", agent);
        return told(r);
      }
      case "open_chat": return this.openChat(String(msg.message ?? ""), String(msg.title ?? ""), agent, list(msg.kinds));
      case "add_ai": return api.memberInvite(id, agent, list(msg.kinds), String(msg.request ?? ""));
      case "call_user": return this.page.callPerson(agent, String(msg.text ?? ""), String(msg.request ?? ""));
      case "send_to_tab": return this.sendTo(String(msg.tab ?? ""), String(msg.message ?? ""), agent);
      case "report_problem":
        return this.report(String(msg.text ?? ""), String(msg.summary ?? ""), String(msg.kind ?? ""), list(msg.images), Number(msg.pasted ?? 0));
      case "chat_post":
        return api.chatAgentPost(id, agent, String(msg.text ?? ""), num(msg.reply_to), list(msg.images), msg.quiet === true, msg.ask === true, msg.helper === true);
      case "chat_media": return api.chatMedia(id, agent, Number(msg.n), Number(msg.start) || 0, msg.helper === true);
      case "chat_news": return api.chatNews(id, agent);
      case "chat_history": return api.chatHistory(id, agent, num(msg.after), num(msg.last), msg.helper === true);
      case "result": {
        const { type: _t, id: _i, action: _a, op, agent: _g, ...args } = msg;
        const text = await api.resultTool(id, agent, String(op ?? ""), args);
        return op === "open" && (await api.resultState(id).catch(() => undefined))?.url ? text + this.bring("result", agent) : text;
      }
      case "board": {
        const { type: _t, id: _i, action: _a, op, agent: _g, ...args } = msg;
        const unseen = op !== "get" && op !== "shot" ? this.bring("board", agent) : ""; // it draws, or shows something to the person
        return withWords(await this.page.board.tool(String(op ?? ""), args, agent), unseen);
      }
      // these three are the names of the tools the AIs call
      case "duo_title": return api.tabTitle(id, String(msg.text ?? ""));
      case "duo_summary": return api.tabSummary(id, String(msg.text ?? ""));
      // the person's result frame goes with it for the tab's cover (when it is on the screen)
      case "duo_version": return api.versionSave(id, agent, String(msg.message ?? ""), this.page.result.coverRect());
      case "set_topic": {
        const w = this.page.setTopic(String(msg.word ?? ""));
        return w ? `Shown on the tab after its name: "${w}".` : "The tab's topic is cleared.";
      }
      case "jump_here": return told(await api.jumpAsk(id).catch((e): JumpAnswer => {
        const error = { message: words(e) };
        return { text: `The jump cannot happen: ${error.message}`, error };
      }));
      case "review_branch": {
        const r = await api.reviewBranch(id, String(msg.branch ?? ""), str(msg.base));
        if (r.ref && r.title) {
          // The map of this tab now shows that branch: the server first, then the AI's answer (the server waits for the cards).
          this.page.moved({ ...this.page.info, review: true, reviewBranch: r.branch, reviewRef: r.ref, reviewBase: r.base, title: r.title });
          const unseen = this.bring("map", agent);
          if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify({ type: "review", branch: r.ref, parent: r.base, title: r.title }));
          return told(r) + unseen;
        }
        return told(r);
      }
      case "review_verdict": {
        const v = this.page.info.review && this.page.info.reviewRef ? toVerdict(msg.verdict, this.page.info.reviewRef) : undefined;
        if (!this.page.info.review) return "review_verdict works only for a review: call review_branch first.";
        if (!this.page.info.reviewRef) return "Call review_branch first: the verdict belongs to the reviewed branch.";
        if (!v) return "The verdict was not understood: merge (true/false) is required.";
        this.page.verdict?.set(v);
        const unseen = this.bring("git", agent);
        saveSoon();
        return "The verdict card stands at the top of the tab's git panel. Now end your reply with the same verdict as short plain lines." + unseen;
      }
      default: return `Focus does not know the request "${msg.action}".`;
    }
  }

  /** The frames tool: a set chosen by an AI; the answer is what the page shows now. */
  private framesTool(msg: any, agent: string): string {
    const set = String(msg.set ?? "") as FrameSet;
    if (msg.op === "set") {
      if (!SET_IDS.includes(set)) return `No set "${set}". Sets: ${SET_IDS.join(", ")}.`;
      if (!this.page.frames.choose(set, agent, msg.agreed === true))
        return `${this.framesNow()} It stays: say in the chat what you would like to show and why, and when they agree call frames_set again with user_agreed=true.`;
    }
    return this.framesNow();
  }
  private framesNow(): string {
    const { set, frames, by, locked } = this.page.frames.info;
    const who = locked ? "the user themself" : by === "user" ? "the user" : by === "focus" ? "Focus" : this.page.members.name(by);
    return `On the page now: set "${set}" (${frames.join(", ") || "nothing beside the chat"}), chosen by ${who}.` +
      (SETS[set].git && !frames.includes("git") ? " Git has no place there: the tab is in no project yet." : "") +
      ` YouTube is ${this.page.frames.has("youtube") ? "open" : "folded"}.`;
  }
  /** A frame an AI has put something in comes onto the page. When the person's own set has no place for it, the AI hears so
   *  (once until the set changes): the words for its tool's answer. */
  private bring(k: FrameKind, agent: string): string {
    if (this.page.frames.open(k, agent) || this.unseen.has(agent + k)) return "";
    this.unseen.add(agent + k);
    return `\n\nThe ${k} is not on the user's page: they chose the set "${this.page.frames.info.set}" themself and it stays. If they should see it, propose it in the chat, then frames_set with user_agreed=true.`;
  }
  /** Frames the AIs have heard so about (AI + frame). */
  readonly unseen = new Set<string>();

  private youtube(msg: any, agent: string): string {
    if (msg.op === "open") {
      const url = String(msg.url ?? "").trim();
      if (url && !parseYoutube(url)) return `Not a link to a YouTube video or playlist: ${url}`;
      this.page.frames.open("youtube", agent);
      if (url) player.open(url);
      return url ? `The video opens in the user's tab and plays: ${url}` : `The YouTube frame is open. ${player.describe()}`;
    }
    if (msg.op === "fold") { this.page.frames.video(false); return `The YouTube frame is folded into its bar. ${player.describe()}`; }
    if (msg.op === "pause") player.pause();
    if (msg.op === "play") player.play();
    return player.describe();
  }

  // ---------- other tabs ----------

  /** A message from this tab to another: headed with this tab's name and id, so it can be answered. */
  private letter(text: string, agent: string) {
    return `${t("tabs.msgFrom", { title: this.page.label, id: this.page.info.id, who: this.page.members.name(agent) })}\n${text.trim()}`;
  }

  /** open_chat: a new tab of this project opens in the background; its chat starts with the message. */
  private async openChat(message: string, title: string, agent: string, asked: string[]): Promise<string> {
    if (!message.trim()) return "open_chat needs a message: the task for the new tab.";
    const kinds = KINDS.filter((k) => asked.includes(k)).length === new Set(asked).size ? (asked as MemberKind[]) : [];
    if (asked.length && (!kinds.length || kinds.length > TEAM)) return `The tab was not opened. kinds: one entry for each AI, ${KINDS.join(", ")}, up to ${TEAM} of them.`;
    const own = this.page.members.get(agent)?.kind;
    const name = title.replace(/\s+/g, " ").trim().slice(0, 40);
    const r = await openTab({ message: this.letter(message, agent), ...(this.page.info.repo ? { repo: this.page.info.repo } : {}),
      kinds: kinds.length ? kinds : own && [own], by: { tab: this.page.info.id, ai: agent } }, undefined, true);
    if (!(r instanceof TabPage)) return `The tab was not opened${typeof r === "string" ? `: ${r}` : "."}`;
    if (name) { r.setName(name); api.tabSetTitle(r.info.id, name); }
    return `Tab "${r.title}" (id ${r.info.id}) is open in the background with ${r.info.members.map(fullName).join(", ")}: your ` +
      "message is the first in its chat - nothing to wait for. Its answers, if you asked for them, come here as messages headed with that id.";
  }

  /** send_to_tab: the target by its id or its name; it comes into that tab's chat. */
  private async sendTo(to: string, message: string, agent: string): Promise<string> {
    if (!message.trim()) return "send_to_tab needs a message.";
    const q = to.trim().toLowerCase(), others = [...pages.values()].filter((p) => p !== this.page);
    if (q === this.page.info.id.toLowerCase()) return "That is this tab itself.";
    let hit = others.filter((p) => p.info.id.toLowerCase() === q);
    if (!hit.length && q) hit = others.filter((p) => p.label.toLowerCase() === q || p.title.toLowerCase() === q);
    if (!hit.length && q) hit = others.filter((p) => p.label.toLowerCase().includes(q));
    if (hit.length !== 1) {
      const list = others.map((p) => `${p.info.id} - "${p.label}"${p.state() === "busy" ? " (working)" : ""}`).join("\n");
      return (hit.length ? `"${to}" fits several tabs.` : `No tab "${to}".`) +
        (list ? ` Give the id. Open tabs:\n${list}` : " No other tabs are open.");
    }
    const p = hit[0], r = await api.sendToTab(p.info.id, this.letter(message, agent));
    return r === "gone" ? `Tab "${p.label}" is closed.`
      : r === "sent" ? `Delivered to tab "${p.label}" (${p.info.id}).`
      : `Tab "${p.label}" (${p.info.id}) is starting: the message waits and goes in when it is up.`;
  }

  // ---------- problem reports ----------

  /** The Focus problem reports waiting in this tab for the person (a pill in the page, a badge on the tab). */
  private reports?: ReportNotice;

  /** report_focus_problem: cleaned by Focus and left in the tab as it will go; sent only on the person's click.
   *  The AI gets its answer at once and goes on: the report waits without popping up or taking the keyboard (one that
   *  did got closed by the next typed key). summary: its one sentence for the person in their language (shown,
   *  never sent). pasted: how many of the latest images the person sent in this tab go along. */
  private async report(text: string, summary: string, kind: string, images: string[], pasted: number): Promise<string> {
    const waits = kind === "user"
      ? "The report is ready but NOT sent yet. Tell the person so now, in one line: it goes when they click the bug badge " +
        "on this tab and press Send. Then go on, do not wait for it."
      : "The report waits in the Focus window until the person decides (a bug badge on this tab); nothing is " +
        "sent without their yes. Do not wait for it and do not offer it again.";
    const notice = this.reports ??= new ReportNotice(this.page.root, this.page.tabEl, this.page.stateEl,
      (token, a) => a === "no" ? (api.reportDrop(token), Promise.resolve("")) : api.reportSend(token, a === "yes"));
    if (!notice.reserve(text)) return waits; // the same report again: it already waits
    const extra = [...pages.values()].flatMap((p) => [p.title, p.topicEl.textContent ?? ""]).filter((w) => w && w !== t("main.newTab"));
    const shots = this.page.chat.sentImages(Math.max(0, Math.min(3, Math.floor(pasted) || 0)));
    const r = await api.reportPrepare(text, kind, [...shots, ...images], extra);
    if ("error" in r) { notice.release(text); return r.error; }
    notice.add({ kind, tab: this.page.label, summary, text: r.text, cut: r.cut, thumbs: r.thumbs, skipped: r.skipped }, r.token, text);
    return waits;
  }

  dispose() { this.reports?.dispose(); }
}
