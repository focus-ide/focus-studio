// Focus Duo: the Board panel - the shared whiteboard of the user and both agents. The board itself (Excalidraw) lives in
// static/board/board.html inside a frame; this side loads and saves its scene (.duo/board.excalidraw through main) and
// passes the agents' board_* calls to it.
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
}

interface Reply { text?: string; png?: Uint8Array }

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
  private readonly onMessage = (e: MessageEvent) => {
    if (!e.source || (e.source !== this.frame.contentWindow && e.source !== this.win) || !e.data || typeof e.data !== "object") return;
    this.win = e.source;
    const m = e.data as { type?: string; id?: number; json?: string; text?: string; png?: Uint8Array };
    if (m.type === "ready") {
      void this.api.duoBoardLoad(this.id).catch(() => "").then((scene) => {
        this.frame.contentWindow?.postMessage({ type: "init", scene, lang: lang() }, "*");
        this.ready = true;
        for (const w of this.waiters.splice(0)) w();
      });
    } else if (m.type === "save" && typeof m.json === "string") this.api.duoBoardSave(this.id, m.json);
    else if (m.type === "reply" && typeof m.id === "number") {
      const done = this.calls.get(m.id);
      this.calls.delete(m.id);
      done?.({ text: m.text, png: m.png });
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
  async tool(op: string, args: Record<string, unknown>): Promise<string> {
    if (!this.ready) {
      const ok = await new Promise<boolean>((res) => {
        const timer = setTimeout(() => res(false), 20000);
        this.waiters.push(() => { clearTimeout(timer); res(true); });
      });
      if (!ok) return "The board did not load in time; try again in a moment.";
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
      const timer = setTimeout(() => { this.calls.delete(n); res({ text: `board_${op}: no answer from the board.` }); }, 60000);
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
