// Focus Duo: the Board panel - the shared whiteboard of the user and both agents. The board itself (Excalidraw) lives in
// static/board/board.html inside a frame; this side loads and saves its scene (.duo/board.excalidraw through main) and
// passes the agents' board_* calls to it.
//
// The calls run one at a time, in order. Each comes with a key and a deadline from the server: a call seen twice runs
// once; a change still waiting or running a short while in is answered "queued" and done exactly once, its result
// going with the agent's next board call; a call whose caller has already been told "no answer" (the window could not
// even start it in time) is cancelled, never done late.
//
// The header's right end has an icon per agent (Miro-like): bright while that agent changes the board and for 5 s after,
// dimmed otherwise. A click follows that agent (a ring on its icon, the board outlined in its colour): the board's view
// goes to its last change and after its next ones, and only it may move the view (board_view). A second click, or the
// user moving the view by hand (the board tells), stops following; a click on the other icon follows that one instead.
//
// References: the board's right-click menu starts with "Reference in message" (the board asks Excalidraw for it): the
// items clicked come here (onRef) and the chat puts a reference to them into its input; a reference clicked in the chat
// comes back (show) and brings them into view. The board tells which items it has (has()), for references to removed ones.
import { t, lang } from "./i18n.js";

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export interface BoardApi {
  /** The scene (pictures named only) and the pictures' bytes from .duo/board/. */
  duoBoardLoad(id: string): Promise<{ scene: string; files: BoardFile[] }>;
  duoBoardSave(id: string, json: string): void;
  /** A picture new to the board, written once beside the scene. */
  duoBoardFile(id: string, fileId: string, mime: string, bytes: Uint8Array): void;
  duoBoardShot(id: string, png: Uint8Array): Promise<string>;
  duoBoardImage(id: string, file: string): Promise<{ dataURL?: string; mimeType?: string; error?: string }>;
  /** The user's edits on the board (for the agents' next chat delivery). */
  duoBoardEdited(id: string, changes: unknown[]): void;
}

type Agent = "claude" | "codex";
/** An item the user referenced on the board: its id, kind (image, card, frame...), text (its label, a frame's title, a
 *  picture's file name) and the title of the frame it is in. */
export interface BoardRef { id: string; kind: string; text: string; frame: string }
interface Reply { text?: string; png?: Uint8Array }
export interface BoardFile { id: string; mimeType: string; bytes: Uint8Array }

/** A change waiting or running longer than this is answered "queued" (the server waits 40 s and more). */
const ACK_MS = 12000;
/** Calls that change nothing on the board: one answered "busy" is not done later (a late move of the view is no use). */
const READS = new Set(["get", "shot", "view"]);
const AGENTS: Agent[] = ["claude", "codex"];
/** An agent's icon stays bright this long after its last change of the board. */
const LIT_MS = 5000;
/** The agents' marks on their icons: Claude's spark, ChatGPT's knot. */
const GLYPH: Record<Agent, string> = {
  claude: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">' +
    '<path d="M8 1.6v4M8 10.4v4M1.6 8h4M10.4 8h4M3.5 3.5l2.8 2.8M9.7 9.7l2.8 2.8M12.5 3.5 9.7 6.3M6.3 9.7l-2.8 2.8"/></svg>',
  codex: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">' +
    '<rect x="5.3" y="1.6" width="5.4" height="12.8" rx="2.7"/>' +
    '<rect x="5.3" y="1.6" width="5.4" height="12.8" rx="2.7" transform="rotate(60 8 8)"/>' +
    '<rect x="5.3" y="1.6" width="5.4" height="12.8" rx="2.7" transform="rotate(120 8 8)"/></svg>',
};

export class DuoBoard {
  readonly root = h("section", "duo-board");
  readonly head = h("div", "duo-phead");
  private readonly body = h("div", "duo-bbody");
  private readonly frame = document.createElement("iframe");
  /** The agents' icons at the header's right. */
  private readonly who = h("div", "duo-who");
  private readonly icons = {} as Record<Agent, HTMLButtonElement>;
  private readonly litTimer: Record<Agent, number> = { claude: 0, codex: 0 };
  /** The agent the user follows (the board's view goes with its changes), or null. */
  private followed: Agent | null = null;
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
  /** The items on the board (references to others say they are gone); null until the board tells. */
  private ids: Set<string> | null = null;
  /** The user picked "Reference in message" on the board: these items go into the chat's input. */
  onRef?: (items: BoardRef[]) => void;
  /** Board answers that came after their call had stopped waiting: whose they are. */
  private readonly lateOf = new Map<number, { agent: Agent; label: string }>();
  private readonly onMessage = (e: MessageEvent) => {
    if (!e.source || (e.source !== this.frame.contentWindow && e.source !== this.win) || !e.data || typeof e.data !== "object") return;
    this.win = e.source;
    const m = e.data as { type?: string; id?: number; json?: string; text?: string; png?: Uint8Array; changes?: unknown[];
      items?: BoardRef[]; ids?: string[]; fileId?: string; mimeType?: string; bytes?: Uint8Array };
    if (m.type === "ready") {
      void this.api.duoBoardLoad(this.id).catch(() => ({ scene: "", files: [] as BoardFile[] })).then(({ scene, files }) => {
        // the pictures' bytes move into the frame (not copied): it keeps them as blobs, not as base64 text
        const bufs = files.map((f) => f.bytes.buffer).filter((b, i, a) => b instanceof ArrayBuffer && a.indexOf(b) === i) as ArrayBuffer[];
        this.frame.contentWindow?.postMessage({ type: "init", scene, files, lang: lang(), labels: { ref: t("duo.boardRef") } }, "*", bufs);
        // an icon clicked before the board was up
        if (this.followed) this.frame.contentWindow?.postMessage({ type: "follow", agent: this.followed }, "*");
        this.ready = true;
        for (const w of this.waiters.splice(0)) w();
      });
    } else if (m.type === "save" && typeof m.json === "string") this.api.duoBoardSave(this.id, m.json);
    else if (m.type === "file" && typeof m.fileId === "string" && m.bytes instanceof Uint8Array)
      this.api.duoBoardFile(this.id, m.fileId, String(m.mimeType ?? ""), m.bytes);
    else if (m.type === "edited" && Array.isArray(m.changes)) this.api.duoBoardEdited(this.id, m.changes);
    else if (m.type === "notice" && m.text) for (const a of AGENTS) this.notes[a].push(m.text);
    else if (m.type === "unfollow") this.follow(null, false); // the user moved the view by hand
    else if (m.type === "ref" && Array.isArray(m.items) && m.items.length) this.onRef?.(m.items);
    else if (m.type === "ids" && Array.isArray(m.ids)) this.ids = new Set(m.ids);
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
    for (const a of AGENTS) {
      const b = h("button", `duo-whob from-${a}`) as HTMLButtonElement;
      const disc = h("span", "duo-whoi");
      disc.innerHTML = GLYPH[a];
      b.append(disc);
      b.addEventListener("mousedown", (e) => e.stopPropagation()); // the header drags the panel; the icons do not
      b.addEventListener("click", (e) => { e.stopPropagation(); this.follow(this.followed === a ? null : a); });
      this.icons[a] = b;
      this.who.append(b);
    }
    this.drawWho();
    this.head.append(h("span", "duo-ptitle", t("duo.board")), this.who);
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

  /** Which of these items are on the board: all of them while the board has not told yet. */
  has(ids: string[]): string[] { return this.ids ? ids.filter((x) => this.ids!.has(x)) : ids; }

  /** A reference clicked in the chat: the board's view goes to its items (the user's own move: following ends). */
  show(ids: string[]) { this.frame.contentWindow?.postMessage({ type: "show", ids }, "*"); }

  /** The user follows this agent's changes (null: nobody); `tell`: the board is told (not when it told us). */
  private follow(a: Agent | null, tell = true) {
    this.followed = a;
    if (tell) this.frame.contentWindow?.postMessage({ type: "follow", agent: a }, "*");
    this.drawWho();
  }

  private drawWho() {
    for (const a of AGENTS) {
      const b = this.icons[a], on = this.followed === a, name = t(`duo.${a}`);
      b.classList.toggle("followed", on);
      b.setAttribute("aria-pressed", String(on));
      b.setAttribute("aria-label", name);
      b.title = t(on ? "duo.boardFollowing" : "duo.boardFollow", { name });
    }
    for (const a of AGENTS) this.body.classList.toggle(`follow-${a}`, this.followed === a);
  }

  /** The agent is changing the board: its icon is bright until LIT_MS after the last change. */
  private lit(a: Agent) {
    this.icons[a].classList.add("on");
    clearTimeout(this.litTimer[a]);
    this.litTimer[a] = window.setTimeout(() => this.icons[a].classList.remove("on"), LIT_MS);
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
    args = await this.pictures(op, args);
    const n = ++this.seq, change = !READS.has(op);
    if (change) this.lit(agent);
    const reply = await new Promise<Reply>((res) => {
      const timer = setTimeout(() => { // the board itself is stuck: its answer, if it ever comes, is told later
        this.calls.delete(n);
        this.lateOf.set(n, { agent, label });
        res({ text: `${label}: the board did not answer in 90 s; if it still does the change, your next board call says so.` });
      }, 90000);
      this.calls.set(n, (r) => { clearTimeout(timer); res(r); });
      this.frame.contentWindow?.postMessage({ type: "tool", id: n, op, args, agent }, "*");
    });
    if (change) this.lit(agent);
    const text = reply.text ?? "";
    if (op === "shot" && reply.png) {
      const image = await this.api.duoBoardShot(this.id, reply.png).catch(() => "");
      return image ? JSON.stringify({ text, image }) : `${text} (could not save the picture)`;
    }
    return text;
  }

  /** Images are read from disk on this side (the board's page cannot read files): an add's image items, an update's new
   *  picture (file), and those of a batch's steps. Each gets dataURL and mimeType, or error. */
  private async pictures(op: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const read = async (file: unknown) =>
      await this.api.duoBoardImage(this.id, String(file)).catch((e) => ({ error: String(e) }));
    if (op === "add" && Array.isArray(args.items)) {
      return { ...args, items: await Promise.all((args.items as Record<string, unknown>[]).map(async (it) => {
        if (String(it?.type ?? "").toLowerCase() !== "image") return it;
        if (!it.file) return { ...it, error: "an image item needs a file" };
        return { ...it, ...(await read(it.file)) };
      })) };
    }
    if (op === "update" && args.file) return { ...args, ...(await read(args.file)) };
    if (op === "batch" && Array.isArray(args.steps)) {
      return { ...args, steps: await Promise.all((args.steps as Record<string, unknown>[]).map(async (s) =>
        s && typeof s === "object" ? await this.pictures(String(s.do ?? ""), s) : s)) };
    }
    return args;
  }

  dispose() {
    for (const a of AGENTS) clearTimeout(this.litTimer[a]);
    for (const done of this.calls.values()) done({ text: "The Duo tab was closed." });
    this.calls.clear();
    // the last changes are saved first: the frame answers the flush with a save
    try { this.frame.contentWindow?.postMessage({ type: "flush" }, "*"); } catch { /* gone */ }
    setTimeout(() => { window.removeEventListener("message", this.onMessage); this.frame.remove(); }, 1500);
  }
}
