// Completion in the chat's input: "@" offers the tab's AIs and the project's files, "/" the commands and skills of
// Claude Code (at the start of a line, or right after an AI's name).
import type { SlashItem } from "../bridge.js";

/** show: how the label looks, when not as its text. */
export interface Suggestion { label: string; detail: string; insert: string; show?: Node }
export interface SuggestSource {
  files(): Promise<string[]>;
  commands(): Promise<SlashItem[]>;
  /** The AIs in the tab now: the full name and how it looks. */
  names(): { name: string; show: Node }[];
}

const FILES_MS = 20_000; // the list of files is asked again after this
const MAX_ROWS = 12;

function fuzzy(query: string, text: string): number | null {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 0;
  const base = t.lastIndexOf("/") + 1;
  let qi = 0, score = 0, last = -2;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] !== q[qi]) continue;
    score += (last === i - 1 ? 5 : 1) + (i >= base ? 2 : 0) + (i === 0 || "/._- :".includes(t[i - 1]) ? 3 : 0);
    last = i;
    qi++;
  }
  if (qi < q.length) return null;
  if (t.slice(base).startsWith(q)) score += 20;
  return score - t.length * 0.01;
}

/** The words of a line after an AI's name put first ("John, /compact" -> "/compact"), and whom it names. */
export function afterName(line: string, names: string[]): { name?: string; rest: string; at: number } {
  const s = line.trimStart(), low = s.toLowerCase();
  const name = names.filter((n) => low.startsWith(n.toLowerCase()) && /^[,:\s]/.test(s.slice(n.length) || " ")).sort((a, b) => b.length - a.length)[0];
  if (!name) return { rest: line, at: 0 };
  const rest = s.slice(name.length).replace(/^[,:\s]+/, "");
  return { name, rest, at: line.length - rest.length };
}

export class Suggest {
  readonly popup = document.createElement("ul");
  private items: Suggestion[] = [];
  private sel = 0;
  private range?: { start: number; end: number };
  private fileList?: { at: number; list: string[] };
  private slash?: SlashItem[];

  constructor(private readonly ta: HTMLTextAreaElement, private readonly src: SuggestSource, private readonly onChange: () => void) {
    this.popup.className = "suggest";
    this.popup.hidden = true;
    ta.addEventListener("input", () => void this.look());
    ta.addEventListener("click", () => void this.look());
    ta.addEventListener("blur", () => setTimeout(() => this.close(), 150));
  }

  /** The tab looks at another folder: its files and commands are asked again. */
  forget() { this.fileList = undefined; this.slash = undefined; }

  /** The commands known by now (a line starting with one of them goes to Claude's console, not to the chat). */
  async commands(): Promise<SlashItem[]> { return (this.slash ??= await this.src.commands().catch(() => [])); }

  /** A key while the list is open: taken here (true) or not. */
  key(e: KeyboardEvent): boolean {
    if (this.popup.hidden || !this.items.length) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      this.sel = (this.sel + (e.key === "ArrowDown" ? 1 : -1) + this.items.length) % this.items.length;
      this.draw();
    } else if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) this.accept(this.items[this.sel]);
    else if (e.key === "Escape") this.close();
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  close() {
    this.popup.hidden = true;
    this.items = [];
    this.range = undefined;
  }

  private async look() {
    const { value, selectionStart: pos, selectionEnd } = this.ta;
    if (pos !== selectionEnd) return this.close();
    const before = value.slice(0, pos);
    const lineStart = before.lastIndexOf("\n") + 1;
    const line = before.slice(lineStart), named = afterName(line, this.src.names().map((n) => n.name));
    const slash = /^\/([^\s]*)$/.exec(named.rest);
    const at = /(^|\s)@([^\s@]*)$/.exec(before);
    let items: Suggestion[] = [];
    if (slash) {
      this.range = { start: lineStart + named.at, end: pos };
      const list = (await this.commands()).map((c) => ({ label: "/" + c.name,
        detail: `${c.description ?? ""}${!c.source || c.source === "claude" ? "" : ` · ${c.source}`}`, insert: `/${c.name} ` }));
      items = rank(slash[1], list);
    } else if (at) {
      this.range = { start: pos - at[2].length - 1, end: pos };
      const people = this.src.names().map((n) => ({ label: n.name, detail: "", insert: `${n.name}, `, show: n.show }));
      if (!this.fileList || Date.now() - this.fileList.at > FILES_MS)
        this.fileList = { at: Date.now(), list: await this.src.files().catch(() => []) };
      items = [...rank(at[2], people), ...rank(at[2], this.fileList.list.map((f) => ({ label: f, detail: "", insert: `@${f} ` })))].slice(0, MAX_ROWS);
    } else return this.close();
    if (this.ta.value !== value || this.ta.selectionStart !== pos) return; // the text changed while the lists were loading
    this.items = items;
    this.sel = 0;
    if (!items.length) return this.close();
    this.popup.hidden = false;
    this.draw();
  }

  private draw() {
    this.popup.replaceChildren(...this.items.map((s, i) => {
      const li = document.createElement("li");
      if (i === this.sel) li.className = "on";
      for (const [cls, text] of [["label", s.label], ["detail", s.detail]]) {
        const e = document.createElement("span");
        e.className = cls;
        if (cls === "label" && s.show) e.append(s.show); else e.textContent = text;
        li.append(e);
      }
      li.addEventListener("mousedown", (e) => { e.preventDefault(); this.accept(s); });
      return li;
    }));
    (this.popup.children[this.sel] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  }

  private accept(s: Suggestion) {
    if (!this.range) return;
    this.ta.setRangeText(s.insert, this.range.start, this.range.end, "end");
    this.close();
    this.ta.focus();
    this.onChange();
  }
}

/** The suggestions that fit what is typed, the best first. */
function rank(q: string, all: Suggestion[]): Suggestion[] {
  const scored: [number, Suggestion][] = [];
  for (const s of all) {
    const sc = fuzzy(q, s.label);
    if (sc !== null) scored.push([sc, s]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, MAX_ROWS).map((x) => x[1]);
}
