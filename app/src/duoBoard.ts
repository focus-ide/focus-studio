// Focus Duo: the Board panel - the shared whiteboard of the user and both agents. The board itself (Excalidraw) lives in
// static/board/board.html inside a frame; this side loads and saves its scene (.duo/board.excalidraw through main) and
// passes the agents' board_* calls to it.
//
// The calls run one at a time, in order. Each comes with a key and a deadline from the server: a call seen twice runs
// once; a change still waiting or running a short while in is answered "queued" and done exactly once, its result
// going with the agent's next board call; a call whose caller has already been told "no answer" (the window could not
// even start it in time) is cancelled, never done late.
import { t, lang } from "./i18n.js";

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export interface BoardApi {
  duoBoardLoad(id: string): Promise<string>;
  duoBoardSave(id: string, json: string): void;
  duoBoardShot(id: string, png: Uint8Array): Promise<string>;
  duoBoardImage(id: string, file: string): Promise<{ dataURL?: string; mimeType?: string; error?: string }>;
  /** The user's edits on the board (for the agents' next chat delivery). */
  duoBoardEdited(id: string, changes: unknown[]): void;
}

type Agent = "claude" | "codex";
interface Reply { text?: string; png?: Uint8Array }

/** A change waiting or running longer than this is answered "queued" (the server waits 40 s and more). */
const ACK_MS = 12000;
const READS = new Set(["get", "shot"]);

export class DuoBoard {
  readonly root = h("section", "duo-board");
  readonly head = h("div", "duo-phead");
  private readonly body = h("div", "duo-bbody");
  private readonly frame = document.createElement("iframe");
  private readonly calls = new Map<number, (r: Reply) => void>();
  private seq = 0;
  private ready = false;
  private waiters: (() => void)[] = [];
  private win: MessageEventSource | null = null; // the frame's window, still known after the frame is gone
  private chain: Promise<void> = Promise.resolve();
  private waiting = 0;
  /** Answers by call key: a call delivered twice gets the one answer. */
  private readonly byKey = new Map<string, Promise<string>>();
  /** What each agent hears with its next board call: changes done after a "queued" answer, notices of the board. */
  private readonly notes: Record<Agent, string[]> = { claude: [], codex: [] };
  /** Board answers that came after their call had stopped waiting: whose they are. */
  private readonly lateOf = new Map<number, { agent: Agent; label: string }>();
  private readonly onMessage = (e: MessageEvent) => {
    if (!e.source || (e.source !== this.frame.contentWindow && e.source !== this.win) || !e.data || typeof e.data !== "object") return;
    this.win = e.source;
    const m = e.data as { type?: string; id?: number; json?: string; text?: string; png?: Uint8Array; changes?: unknown[] };
    if (m.type === "ready") {
      void this.api.duoBoardLoad(this.id).catch(() => "").then((scene) => {
        this.frame.contentWindow?.postMessage({ type: "init", scene, lang: lang() }, "*");
        this.ready = true;
        for (const w of this.waiters.splice(0)) w();
      });
    } else if (m.type === "save" && typeof m.json === "string") this.api.duoBoardSave(this.id, m.json);
    else if (m.type === "edited" && Array.isArray(m.changes)) this.api.duoBoardEdited(this.id, m.changes);
    else if (m.type === "notice" && m.text) for (const a of ["claude", "codex"] as Agent[]) this.notes[a].push(m.text);
    else if (m.type === "reply" && typeof m.id === "number") {
      const done = this.calls.get(m.id);
      this.calls.delete(m.id);
      if (done) done({ text: m.text, png: m.png });
      else {
        const late = this.lateOf.get(m.id);
        this.lateOf.delete(m.id);
        if (late) this.notes[late.agent].push(`${late.label} was done after all: ${m.text ?? ""}`);
      }
    }
  };

  constructor(private readonly id: string, private readonly api: BoardApi) {
    this.head.append(h("span", "duo-ptitle", t("duo.board")));
    this.frame.className = "duo-bframe";
    this.frame.src = new URL("board/board.html", location.href).href;
    this.body.append(this.frame);
    this.root.append(this.head, this.body);
    window.addEventListener("message", this.onMessage);
  }

  /** An agent's board_<op> call; the answer text, or JSON {text, image} when it made a picture. */
  tool(op: string, args: Record<string, unknown>, agent: Agent = "claude"): Promise<string> {
    const { key: k, deadline: d, ...rest } = args;
    const key = typeof k === "string" && k ? k : `w${++this.seq}`;
    const seen = this.byKey.get(key);
    if (seen) return seen;
    const deadline = Number(d) > 0 ? Number(d) : Date.now() + 40000;
    const read = READS.has(op), label = `board_${op} (op ${key})`, ahead = this.waiting;
    let state: "waiting" | "running" | "queued" | "done" = "waiting";
    let answer!: (s: string, nobody?: boolean) => void; // nobody: its caller stopped waiting (its notes stay for the next)
    const out = new Promise<[string, boolean]>((res) => { answer = (s, nobody = false) => res([s, nobody]); })
      .then(([s, nobody]) => (nobody ? s : this.withNotes(agent, s)));
    this.waiting++;
    const job = async () => {
      if (state === "queued" && read) return; // a look answered "busy" is not taken later
      if (state === "waiting" && Date.now() > deadline - 1000) { // its caller has been told the window did not answer
        state = "done";
        answer(`${label} came too late and was cancelled: nothing was changed.`, true);
        if (!read) this.notes[agent].push(`${label} was cancelled (Focus did not answer in time): nothing was changed.`);
        return;
      }
      const was = state;
      if (state === "waiting") state = "running";
      const text = await this.exec(op, rest, agent, label);
      if (was === "queued" || state === "queued") { if (!read) this.notes[agent].push(`${label}, queued earlier, is done: ${text}`); }
      else answer(text);
      state = "done";
    };
    this.chain = this.chain.then(job).catch(() => undefined).finally(() => { this.waiting--; });
    const timer = setTimeout(() => {
      if (state === "done") return;
      state = "queued";
      answer(read
        ? `The board is busy (${ahead ? `${ahead} earlier call(s)` : "still loading or working"}); board_${op} was not ` +
          "run - ask again in a moment."
        : `The board is busy (${ahead ? `${ahead} earlier call(s)` : "still loading or working"}): ${label} is queued and ` +
          "will be done exactly once - do NOT repeat it. Its result (the new ids) comes with the answer of your next " +
          "board call.");
    }, Math.max(1000, Math.min(ACK_MS, deadline - Date.now() - 8000)));
    void out.then(() => clearTimeout(timer));
    this.byKey.set(key, out);
    if (this.byKey.size > 100) this.byKey.delete(this.byKey.keys().next().value as string);
    return out;
  }

  /** The agent's notes waiting for it (late results, notices of the board) go before the answer. */
  private withNotes(agent: Agent, s: string): string {
    const notes = this.notes[agent].splice(0);
    if (!notes.length) return s;
    const head = notes.join("\n");
    try { // a picture's answer is JSON {text, image}
      const o = JSON.parse(s) as { text?: string; image?: string };
      if (o && typeof o === "object" && o.image) return JSON.stringify({ ...o, text: `${head}\n\n${o.text ?? ""}` });
    } catch { /* a plain answer */ }
    return `${head}\n\n${s}`;
  }

  /** One call on the board itself: it waits for the board to load, reads image files, and asks the frame. */
  private async exec(op: string, args: Record<string, unknown>, agent: Agent, label: string): Promise<string> {
    if (!this.ready) {
      const ok = await new Promise<boolean>((res) => {
        const timer = setTimeout(() => res(false), 60000);
        this.waiters.push(() => { clearTimeout(timer); res(true); });
      });
      if (!ok) return "The board did not load: nothing was changed. Try again in a moment.";
    }
    if (op === "add" && Array.isArray(args.items)) { // images are read from disk on this side
      args = { ...args, items: await Promise.all((args.items as Record<string, unknown>[]).map(async (it) => {
        if (String(it?.type ?? "").toLowerCase() !== "image") return it;
        if (!it.file) return { ...it, error: "an image item needs a file" };
        const r = await this.api.duoBoardImage(this.id, String(it.file)).catch((e) => ({ error: String(e) }));
        return { ...it, ...r };
      })) };
    }
    const n = ++this.seq;
    const reply = await new Promise<Reply>((res) => {
      const timer = setTimeout(() => { // the board itself is stuck: its answer, if it ever comes, is told later
        this.calls.delete(n);
        this.lateOf.set(n, { agent, label });
        res({ text: `${label}: the board did not answer in 90 s; if it still does the change, your next board call says so.` });
      }, 90000);
      this.calls.set(n, (r) => { clearTimeout(timer); res(r); });
      this.frame.contentWindow?.postMessage({ type: "tool", id: n, op, args }, "*");
    });
    const text = reply.text ?? "";
    if (op === "shot" && reply.png) {
      const image = await this.api.duoBoardShot(this.id, reply.png).catch(() => "");
      return image ? JSON.stringify({ text, image }) : `${text} (could not save the picture)`;
    }
    return text;
  }

  dispose() {
    for (const done of this.calls.values()) done({ text: "The Duo tab was closed." });
    this.calls.clear();
    // the last changes are saved first: the frame answers the flush with a save
    try { this.frame.contentWindow?.postMessage({ type: "flush" }, "*"); } catch { /* gone */ }
    setTimeout(() => { window.removeEventListener("message", this.onMessage); this.frame.remove(); }, 1500);
  }
}
