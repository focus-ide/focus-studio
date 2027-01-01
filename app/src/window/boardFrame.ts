// The board frame: the whiteboard shared by the person and all the AIs of the tab. The board itself (Excalidraw) lives in
// static/board/board.html inside a frame; this side loads and saves its scene (.duo/board.excalidraw through main) and
// passes the AIs' board_* calls to it.
//
// The calls run one at a time, in order. Each comes with a key and a deadline from the server: a call seen twice runs
// once; a change still waiting or running a short while in is answered "queued" and done exactly once, its result
// going with the agent's next board call; a call whose caller has already been told "no answer" (the window could not
// even start it in time) is cancelled, never done late.
//
// The header's right end has an oval per AI: bright while that AI changes the board and for 5 s after, dimmed otherwise.
// A click follows that AI (a ring on its oval, the board outlined in its colour): the board's view goes to its last
// change and after its next ones, and only it may move the view (board_view). A second click, or the user moving the
// view by hand (the board tells), stops following; a click on another oval follows that one instead.
//
// References: the board's right-click menu starts with "Reference in message" (the board asks Excalidraw for it): the
// items clicked come here (onRef) and the chat puts a reference to them into its input; a reference clicked in the chat
// comes back (show) and brings them into view. The board tells which items it has (has()), for references to removed ones.
//
// A board takes a lot of memory (each picture seen is kept painted), so its page is there only while it is of use: from the
// first look or call (wake) until boardRest.ts lets it go (rest). The next look or call loads it again, at the same place.
import { explain, page } from "./explain/picture.js";
import { HELP } from "./explain/help.js";
import { t, lang } from "./i18n.js";
import type { BoardHanded, MemberInfo } from "../tabTypes.js";
import { familyClass, fullName } from "./members.js";
import { whoEl } from "./llmIcons.js";
import { h } from "./helpers.js";

export interface BoardApi {
  /** The scene (pictures named only) and the pictures' bytes from .duo/board/; error: there is a board, and it cannot be read now. */
  boardLoad(id: string): Promise<{ scene: string; files: BoardFile[]; error?: string }>;
  boardSave(id: string, json: string): void;
  /** A picture new to the board, written once beside the scene. */
  boardFile(id: string, fileId: string, mime: string, bytes: Uint8Array): void;
  /** A picture for the AIs in .duo/tmp; its path. kind: what it is of ("board" when omitted). */
  boardShot(id: string, png: Uint8Array, kind?: "canvas"): Promise<string>;
  boardImage(id: string, file: string): Promise<{ dataURL?: string; mimeType?: string; error?: string }>;
  /** The board as a PDF: the place is asked, the file is made; {} when cancelled. */
  boardPdf(id: string, svg: string, width: number, height: number): Promise<{ file?: string; error?: string }>;
  /** The user's edits on the board (for the AIs' next chat delivery). */
  boardEdited(id: string, changes: unknown[]): void;
  /** Focus asks what these items are, for those who do not see the board; the answer goes by the number of the question. */
  onBoardHand(cb: (no: number, id: string, ids: string[]) => void): void;
  boardHanded(no: number, x: BoardHanded): void;
}

/** An item the user referenced on the board: its id, kind (image, card, frame...), text (its label, a frame's title, a
 *  picture's file name) and the title of the frame it is in. */
export interface BoardRef { id: string; kind: string; text: string; frame: string }
/** done: the change was made (false: the answer says why not); width: what an explanation was drawn at. */
interface Reply { text?: string; png?: Uint8Array; done?: boolean; width?: number; hand?: BoardHanded }
/** What a board let go takes along to its next loading (board.js, rest). */
interface Kept { view: { x: number; y: number; z: number }; lastEdit: Record<string, unknown> }
/** The board for its PDF: an SVG and, by the pictures' ids, the texts Focus drew them from. */
interface BoardPaper { svg: string; width: number; height: number; pages: Record<string, { text: string; page: boolean; width: number }> }
export interface BoardFile { id: string; mimeType: string; bytes: Uint8Array }

/** A change waiting or running longer than this is answered "queued" (the server waits 40 s and more). */
const ACK_MS = 12000;
/** Calls that change nothing on the board: one answered "busy" is not done later (a late move of the view is no use). */
const READS = new Set(["get", "shot", "view"]);
/** An AI's oval stays bright this long after its last change of the board. */
const LIT_MS = 5000;
/** A board that cannot be read is asked for again after this long; the person hears of it from the third time on. */
const UNREAD_MS = 1000, UNREAD_SAID = 3;

export class BoardFrame {
  readonly root = h("section", "board-pane");
  readonly head = h("div", "frame-head");
  private readonly body = h("div", "board-body");
  private readonly frame = document.createElement("iframe");
  /** The AIs' ovals at the header's right. */
  private readonly who = h("div", "board-who");
  private members: MemberInfo[] = [];
  private readonly icons = new Map<string, { el: HTMLButtonElement; timer: number }>();
  /** The AI the user follows (the board's view goes with its changes), or null. */
  private followed: string | null = null;
  private readonly calls = new Map<number, (r: Reply) => void>();
  private seq = 0;
  private ready = false;
  private waiters: (() => void)[] = [];
  /** Since when neither the person has the board before them nor an AI calls it; 0: it is before them now. */
  private left = Date.now();
  private kept?: Kept;
  private rested?: (kept: Kept) => void;
  /** How much its pictures cover, in board pixels: what it takes in memory goes by that. */
  weight = 0;
  private win: MessageEventSource | null = null; // the frame's window, still known after the frame is gone
  private chain: Promise<void> = Promise.resolve();
  private waiting = 0;
  /** Answers by call key: a call delivered twice gets the one answer. */
  private readonly byKey = new Map<string, Promise<string>>();
  /** What each AI hears with its next board call: changes done after a "queued" answer, notices of the board. */
  private readonly notes = new Map<string, string[]>();
  /** The items on the board (references to others say they are gone); null until the board tells. */
  private ids: Set<string> | null = null;
  /** The user picked "Reference in message" on the board: these items go into the chat's input. */
  onRef?: (items: BoardRef[]) => void;
  /** Board answers that came after their call had stopped waiting: whose they are. */
  private readonly lateOf = new Map<number, { agent: string; label: string }>();
  private readonly onMessage = (e: MessageEvent) => {
    if (!e.source || (e.source !== this.frame.contentWindow && e.source !== this.win) || !e.data || typeof e.data !== "object") return;
    this.win = e.source;
    const m = e.data as { type?: string; id?: number; json?: string; text?: string; png?: Uint8Array; done?: boolean; width?: number; hand?: BoardHanded; changes?: unknown[];
      items?: BoardRef[]; ids?: string[]; pictures?: number; kept?: Kept; paper?: BoardPaper; fileId?: string; mimeType?: string; bytes?: Uint8Array };
    if (m.type === "ready") {
      void this.read().then((has) => {
        if (!has) return;
        const { scene, files } = has;
        // the pictures' bytes move into the frame (not copied): it keeps them as blobs, not as base64 text
        const bufs = files.map((f) => f.bytes.buffer).filter((b, i, a) => b instanceof ArrayBuffer && a.indexOf(b) === i) as ArrayBuffer[];
        this.frame.contentWindow?.postMessage({ type: "init", scene, files, kept: this.kept, lang: lang(), labels: { ref: t("board.ref"), copy: t("board.copyWords"), pdf: t("board.pdf") } }, "*", bufs);
        this.tellMembers();
        this.setTheme();
        // an oval clicked before the board was up
        if (this.followed) this.frame.contentWindow?.postMessage({ type: "follow", agent: this.followed }, "*");
        this.ready = true;
        for (const w of this.waiters.splice(0)) w();
      });
    } else if (m.type === "save" && typeof m.json === "string") this.api.boardSave(this.id, m.json);
    else if (m.type === "file" && typeof m.fileId === "string" && m.bytes instanceof Uint8Array)
      this.api.boardFile(this.id, m.fileId, String(m.mimeType ?? ""), m.bytes);
    else if (m.type === "edited" && Array.isArray(m.changes)) this.api.boardEdited(this.id, m.changes);
    else if (m.type === "notice" && m.text) for (const a of this.members) this.note(a.id, m.text);
    else if (m.type === "unfollow") this.follow(null, false); // the user moved the view by hand
    else if (m.type === "ref" && Array.isArray(m.items) && m.items.length) this.onRef?.(m.items);
    else if (m.type === "pdf" && m.paper) void this.pdf(m.paper);
    else if (m.type === "ids" && Array.isArray(m.ids)) { this.ids = new Set(m.ids); this.weight = Number(m.pictures) || 0; }
    else if (m.type === "rested" && m.kept) this.rested?.(m.kept);
    else if (m.type === "reply" && typeof m.id === "number") {
      const done = this.calls.get(m.id);
      this.calls.delete(m.id);
      if (done) done({ text: m.text, png: m.png, done: m.done, width: m.width, hand: m.hand });
      else {
        const late = this.lateOf.get(m.id);
        this.lateOf.delete(m.id);
        if (late) this.note(late.agent, `${late.label} was done after all: ${m.text ?? ""}`);
      }
    }
  };

  /** The board from the disk. While it cannot be read the page gets nothing: one that began empty would be saved over it. undefined: the page went. */
  private async read(): Promise<{ scene: string; files: BoardFile[] } | undefined> {
    const page = this.win;
    for (let n = 1; this.win === page && !this.over; n++) {
      const has = await this.api.boardLoad(this.id).catch((e) => ({ scene: "", files: [] as BoardFile[], error: String(e) }));
      if (!has.error) { this.unread.remove(); return this.win === page && !this.over ? has : undefined; }
      if (n >= UNREAD_SAID) { this.unread.textContent = t("board.unread", { why: has.error }); this.body.append(this.unread); }
      await new Promise((r) => setTimeout(r, UNREAD_MS * Math.min(n, 10)));
    }
    return undefined;
  }
  private readonly unread = h("div", "board-unread");
  private over = false;

  constructor(private readonly id: string, private readonly api: BoardApi) {
    this.head.append(h("span", "frame-title", t("board.title")), this.who);
    this.frame.className = "board-frame";
    this.body.append(this.frame);
    this.root.append(this.head, this.body);
    window.addEventListener("message", this.onMessage);
  }

  /** The person sees the board now, or no longer. */
  setShown(on: boolean) {
    if (on) { this.left = 0; this.wake(); } else this.left ||= Date.now();
  }

  /** For how long the loaded board has been of no use, ms; 0: it is in use or not loaded. */
  idle() { return this.ready && this.left && !this.waiting ? Date.now() - this.left : 0; }

  /** The board's page goes from memory. The changes are saved first; a look or a call meanwhile keeps the page. */
  async rest() {
    const left = this.left;
    const kept = await new Promise<Kept | undefined>((res) => {
      this.rested = res;
      this.frame.contentWindow?.postMessage({ type: "rest" }, "*");
      setTimeout(() => res(undefined), 10000);
    });
    this.rested = undefined;
    if (this.left !== left || this.waiting) return;
    if (!kept) { this.left = Date.now(); return; } // it did not answer: later, others first
    this.kept = kept;
    this.ready = false;
    this.win = null;
    this.frame.remove(); // out of the page an iframe drops what it had loaded
    this.frame.removeAttribute("src");
    this.body.append(this.frame);
  }

  /** The board itself loads when it is needed: the person sees its frame, or an AI calls for it. */
  private wake() { if (!this.frame.hasAttribute("src")) this.frame.src = new URL("board/board.html", location.href).href; }

  /** The skin's word on the board: how dense its background is (1 where there is no picture behind the frames), dark or light. */
  setTheme() {
    const glass = parseFloat(getComputedStyle(this.root).getPropertyValue("--glass-board"));
    this.frame.classList.toggle("glass", glass < 1);
    this.frame.contentWindow?.postMessage({ type: "glass", alpha: Number.isFinite(glass) ? glass : 1, light: this.light() }, "*");
  }
  private light() { return !!this.root.closest("[data-skin]")?.hasAttribute("data-light"); }

  /** "Export as PDF" in the board's menu. The pictures Focus drew from a text are laid out anew in their places, so that
   *  their text is text in the PDF; one that does not draw any more stays a picture. */
  private async pdf({ svg, width, height, pages }: BoardPaper) {
    const say = (text: string) => this.frame.contentWindow?.postMessage({ type: "toast", text }, "*");
    say(t("board.pdfMaking"));
    try {
      const drawn = new Map<string, { html: string; width: number; height: number }>();
      for (const [id, p] of Object.entries(pages)) {
        const d = await (p.page ? page : explain)(p.text, { width: p.width, light: this.light(), markup: true });
        if (!("errors" in d)) drawn.set(id, d);
      }
      const whole = svg.replace(/<!--page (\S+) (\S+) (\S+)-->[\s\S]*?<!--\/page-->/g, (picture: string, id: string, w: string, hh: string) => {
        const d = drawn.get(id);
        return d ? `<svg width="${w}" height="${hh}" viewBox="0 0 ${d.width} ${d.height}" preserveAspectRatio="xMinYMin meet">` +
          `<foreignObject width="${d.width}" height="${d.height}"><div><template shadowrootmode="open">${d.html}</template></div></foreignObject></svg>` : picture;
      });
      const r = await this.api.boardPdf(this.id, whole, width, height);
      if (r.file) say(t("board.pdfSaved", { file: r.file }));
      else say(r.error ? t("board.pdfFailed", { error: r.error }) : "");
    } catch (e) { say(t("board.pdfFailed", { error: String(e) })); }
  }

  /** The AIs of the tab: an oval for each, their names for the board's own words. */
  setMembers(list: MemberInfo[]) {
    this.members = list.filter((m) => !m.gone);
    for (const [id, i] of this.icons) if (!this.members.some((m) => m.id === id)) { clearTimeout(i.timer); i.el.remove(); this.icons.delete(id); }
    for (const m of this.members) {
      if (this.icons.has(m.id)) continue;
      const b = h("button", `board-who-btn ${familyClass(m)}`) as HTMLButtonElement;
      b.append(whoEl(m, "oval"));
      b.addEventListener("click", () => this.follow(this.followed === m.id ? null : m.id));
      this.icons.set(m.id, { el: b, timer: 0 });
      this.who.append(b);
    }
    if (this.followed && !this.icons.has(this.followed)) this.follow(null); else this.drawWho();
    if (this.ready) this.tellMembers();
  }
  private tellMembers() {
    this.frame.contentWindow?.postMessage({ type: "members", names: Object.fromEntries(this.members.map((m) => [m.id, fullName(m)])) }, "*");
  }
  private note(agent: string, text: string) { const l = this.notes.get(agent); if (l) l.push(text); else this.notes.set(agent, [text]); }

  /** An AI's board_<op> call; the answer text, or JSON {text, image} when it made a picture. */
  tool(op: string, args: Record<string, unknown>, agent: string): Promise<string> {
    const { key: k, deadline: d, ...rest } = args;
    const key = typeof k === "string" && k ? k : `w${++this.seq}`;
    const seen = this.byKey.get(key);
    if (seen) return seen;
    this.left &&= Date.now();
    this.wake();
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
        if (!read) this.note(agent, `${label} was cancelled (Focus did not answer in time): nothing was changed.`);
        return;
      }
      const was = state;
      if (state === "waiting") state = "running";
      const text = await this.exec(op, rest, agent, label);
      if (was === "queued" || state === "queued") { if (!read) this.note(agent, `${label}, queued earlier, is done: ${text}`); }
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

  /** What these items are, for those who do not see the board: it takes its turn among the AIs' calls. */
  hand(ids: string[]): Promise<BoardHanded> {
    this.left &&= Date.now();
    this.wake();
    this.waiting++;
    const out = this.chain.then(async (): Promise<BoardHanded> => {
      if (!await this.up()) return { error: "" };
      const r = await this.ask("hand", { ids }, "", "a reference to the board");
      return r.hand ? { ...r.hand, ...(r.png ? { png: r.png } : {}) } : { error: r.text ?? "" };
    });
    this.chain = out.then(() => undefined, () => undefined).finally(() => { this.waiting--; });
    return out;
  }

  /** Which of these items are on the board: all of them while the board has not told yet. */
  has(ids: string[]): string[] { return this.ids ? ids.filter((x) => this.ids!.has(x)) : ids; }

  /** A reference clicked in the chat: the board's view goes to its items (the user's own move: following ends). */
  show(ids: string[]) {
    if (!this.ready) { this.wake(); this.waiters.push(() => this.show(ids)); return; }
    this.frame.contentWindow?.postMessage({ type: "show", ids }, "*");
  }

  /** The user follows this AI's changes (null: nobody); `tell`: the board is told (not when it told us). */
  private follow(a: string | null, tell = true) {
    this.followed = a;
    if (tell) this.frame.contentWindow?.postMessage({ type: "follow", agent: a }, "*");
    this.drawWho();
  }

  private drawWho() {
    for (const m of this.members) {
      const b = this.icons.get(m.id)?.el, on = this.followed === m.id, name = fullName(m);
      if (!b) continue;
      b.classList.toggle("followed", on);
      b.setAttribute("aria-pressed", String(on));
      b.setAttribute("aria-label", name);
      b.title = t(on ? "board.following" : "board.follow", { name });
    }
    const m = this.members.find((x) => x.id === this.followed);
    this.body.className = "board-body" + (m ? ` follow ${familyClass(m)}` : "");
  }

  /** The AI is changing the board: its oval is bright until LIT_MS after the last change. */
  private lit(a: string) {
    const i = this.icons.get(a);
    if (!i) return;
    i.el.classList.add("on");
    clearTimeout(i.timer);
    i.timer = window.setTimeout(() => i.el.classList.remove("on"), LIT_MS);
  }

  /** The AI's notes waiting for it (late results, notices of the board) go before the answer. */
  private withNotes(agent: string, s: string): string {
    const notes = this.notes.get(agent)?.splice(0) ?? [];
    if (!notes.length) return s;
    const head = notes.join("\n");
    try { // a picture's answer is JSON {text, image}
      const o = JSON.parse(s) as { text?: string; image?: string };
      if (o && typeof o === "object" && o.image) return JSON.stringify({ ...o, text: `${head}\n\n${o.text ?? ""}` });
    } catch { /* a plain answer */ }
    return `${head}\n\n${s}`;
  }

  /** The board is loaded, or does not come. */
  private up(): Promise<boolean> {
    return this.ready ? Promise.resolve(true) : new Promise((res) => {
      const timer = setTimeout(() => res(false), 60000);
      this.waiters.push(() => { clearTimeout(timer); res(true); });
    });
  }
  /** One call on the board itself: it waits for the board to load, reads image files, and asks the frame. */
  private async exec(op: string, args: Record<string, unknown>, agent: string, label: string): Promise<string> {
    if (!await this.up()) return "The board did not load: nothing was changed. Try again in a moment.";
    let small: Blob | undefined, warnings = "";
    if (op === "explain" || op === "page") {
      const drawn = await this.drawn(op, args, (a) => this.ask("explain", a, agent, label));
      if (typeof drawn === "string") return drawn;
      ({ args, small, warnings } = drawn);
      op = "explain"; // the board puts both on in one way
    }
    args = await this.pictures(op, args);
    const change = !READS.has(op);
    if (change) this.lit(agent);
    const reply = await this.ask(op, args, agent, label);
    if (change) this.lit(agent);
    const text = (reply.text ?? "") + warnings;
    const png = reply.png ?? (small && reply.done ? new Uint8Array(await small.arrayBuffer()) : undefined);
    if (png) {
      const image = await this.api.boardShot(this.id, png).catch(() => "");
      return image ? JSON.stringify({ text, image }) : `${text} (could not save the picture)`;
    }
    return text;
  }

  /** The frame is asked, and its answer awaited. */
  private ask(op: string, args: Record<string, unknown>, agent: string, label: string): Promise<Reply> {
    const n = ++this.seq;
    return new Promise<Reply>((res) => {
      const timer = setTimeout(() => { // the board itself is stuck: its answer, if it ever comes, is told later
        this.calls.delete(n);
        this.lateOf.set(n, { agent, label });
        res({ text: `${label}: the board did not answer in 90 s; if it still does the change, your next board call says so.` });
      }, 90000);
      this.calls.set(n, (r) => { clearTimeout(timer); res(r); });
      this.frame.contentWindow?.postMessage({ type: "tool", id: n, op, args, agent }, "*");
    });
  }

  /** board_explain, board_page: the text drawn as a picture for the board, or the answer when there is nothing to draw (no
   *  text: the format; an id alone goes on to the board, which knows the picture's text). One drawn anew keeps its width. */
  private async drawn(op: "explain" | "page", args: Record<string, unknown>, ask: (args: Record<string, unknown>) => Promise<Reply>):
    Promise<string | { args: Record<string, unknown>; small?: Blob; warnings: string }> {
    const text = typeof args.text === "string" ? args.text : "";
    if (!text.trim()) return args.item ? { args, warnings: "" } : op === "page" ? "Give the text, or the id of a page to get its text." : HELP;
    let width = Number(args.width) || undefined;
    if (args.item) {
      const was = await ask({ item: args.item });
      if (!was.width) return was.text ?? "";
      width ??= was.width;
    }
    // as wide as the board is on the screen, so that it is read without zooming out; an unseen board has no width
    if (!width && this.frame.clientWidth) width = Math.min(1100, Math.max(760, this.frame.clientWidth - 40));
    const drawn = await (op === "page" ? page : explain)(text, { width, light: this.light() });
    if ("errors" in drawn) return `Not drawn, the board is as it was. Fix and call again${op === "page" ? "" : " (board_explain without arguments gives the format)"}:\n` +
      drawn.errors.map((e) => `  line ${e.line}: ${e.text}`).join("\n");
    const { png, small, warnings, name, words } = drawn;
    return { small, args: { ...args, png: new Uint8Array(await png.arrayBuffer()), name, width: drawn.width, page: op === "page", words },
      warnings: warnings.length ? `\nLook at:\n${warnings.map((w) => `  - ${w}`).join("\n")}` : "" };
  }

  /** Images are read from disk on this side (the board's page cannot read files): an add's image items, an update's new
   *  picture (file), and those of a batch's steps. Each gets dataURL and mimeType, or error. */
  private async pictures(op: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const read = async (file: unknown) =>
      await this.api.boardImage(this.id, String(file)).catch((e) => ({ error: String(e) }));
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
    this.over = true;
    for (const i of this.icons.values()) clearTimeout(i.timer);
    for (const done of this.calls.values()) done({ text: "The tab was closed." });
    this.calls.clear();
    // the last changes are saved first: the frame answers the flush with a save
    try { this.frame.contentWindow?.postMessage({ type: "flush" }, "*"); } catch { /* gone */ }
    setTimeout(() => { window.removeEventListener("message", this.onMessage); this.frame.remove(); }, 1500);
  }
}
