// A tab's connection to the server of the folder it looks at: the map's data and the folder's state come by it, and the
// AIs' requests (tabRequests.ts), each answered by the connection it came by.
import { t } from "./i18n.js";
import { words } from "./helpers.js";
import type { AnyGraph } from "./mapFrame.js";
import type { TabPage } from "./tabPage.js";
import { current } from "./tabs.js";
import { saveSoon } from "./windowState.js";

/** A connection to the tab's server. A tab that moves to another folder opens a new one; the old one lives until every
 *  request that came by it is answered. */
export interface Socket { ws: WebSocket; url: string; port: number; open: number; retired?: boolean }

/** The cards of a change map, to tell whether something in them is new. */
const cardsOf = (g: AnyGraph) => JSON.stringify((g.nodes ?? []).filter((x) => x.kind === "change").map((x) => [x.id, x.hunks, x.snippet, x.why]));

export class TabServer {
  private sock?: Socket;
  /** Requests taken and their answers, by the server's port and their id. One may come twice: by both of two connections to
   *  a server, or again by a new connection while it waits. It is done once. */
  private readonly taken = new Map<string, Promise<string>>();

  constructor(private readonly page: TabPage) {}

  send(msg: object) {
    const ws = this.sock?.ws;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }

  /** Connects to the server of the folder the tab looks at (nothing to do when it is connected so already). */
  connect() {
    const i = this.page.info;
    if (!i.port || this.page.closed) return;
    // the map of a review follows the reviewed branch (its ref and base); a tab without a branch of its own has no work of
    // its own to show (main=1)
    const q = `tab=${encodeURIComponent(i.id)}&parent=${encodeURIComponent((i.review ? i.reviewBase : i.parent) ?? "")}` +
      `&branch=${encodeURIComponent((i.review ? i.reviewRef : i.branch) ?? "")}` + (i.review ? "&review=1" : i.branch ? "" : "&main=1") +
      `&doubt=${encodeURIComponent(t("review.markDoubt"))}&issue=${encodeURIComponent(t("review.markIssue"))}`;
    const url = `ws://127.0.0.1:${i.port}/ws?${q}`, old = this.sock;
    if (old && old.url === url && old.ws.readyState <= WebSocket.OPEN) return;
    const s: Socket = { ws: new WebSocket(url), url, port: i.port, open: 0 };
    this.sock = s;
    const retire = () => { if (old && !old.retired) { old.retired = true; if (!old.open) old.ws.close(); } };
    s.ws.onopen = () => {
      this.page.map.status("");
      this.page.mark("ws");
      retire();
    };
    s.ws.onclose = () => {
      retire(); // the new place's server did not answer: the old connection is of no use either
      if (this.page.closed || this.sock !== s) return;
      this.page.map.status(t("tab.disconnected"));
      setTimeout(() => { if (this.sock === s) this.connect(); }, 1000);
    };
    s.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "request") { this.request(s, msg); return; }
      if (this.sock === s) this.event(msg);
    };
  }

  /** Something the server tells by itself. */
  private event(msg: any) {
    if (msg.type === "graph" || msg.type === "changes") {
      this.by = String(msg.agent ?? "") || this.by;
      const was = this.page.map.data.changes;
      this.page.map.onData(msg.type, msg.graph, !!msg.replay);
      // news is a card that came or changed; the sheet as it was, sent at the start, is not
      if (msg.type === "changes" && was && current !== this.page && cardsOf(was) !== cardsOf(msg.graph)) this.page.tabEl.classList.add("fresh");
      if (msg.type === "changes") void this.page.files.refresh(); // edits arrive by hooks: the file list follows
    }
    // the server's git tick: is the folder still on this tab's branch? (a message for the branch it had before a move is old)
    if (msg.type === "folder" && msg.own === (this.page.info.branch ?? null) && !this.page.info.review)
      this.page.setElsewhere(typeof msg.branch === "string" ? msg.branch : undefined);
    if (msg.type === "commit-message") {
      this.page.files.offer(String(msg.text ?? ""));
      this.page.frames.open("git", String(msg.agent ?? "focus"));
      this.page.files.activate("staged", false);
      saveSoon();
    }
  }
  /** Whose diagram or map comes (the server may not say it). */
  by = "focus";

  /** A request of the server: answered by each connection it came by, which stays open for that. */
  private request(s: Socket, msg: any) {
    const key = `${s.port}:${msg.id}`;
    let answer = this.taken.get(key);
    if (!answer) {
      answer = Promise.resolve().then(() => this.page.requests.act(msg, s)).catch((e) => `Focus failed: ${words(e)}`);
      this.taken.set(key, answer);
      if (this.taken.size > 100) this.taken.delete(this.taken.keys().next().value!);
    }
    s.open++;
    void answer.then((text) => {
      if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify({ type: "response", id: msg.id, text }));
      if (!--s.open && s.retired) s.ws.close();
    });
  }

  close() { this.sock?.ws.close(); }
}
