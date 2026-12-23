// The text of an explanation (board_explain): "form: the point in one sentence", then lines; what belongs to a line is
// indented under it. Here it becomes a tree of lines, with errors and warnings by line number.

export const FORMS = ["steps", "lanes", "stairs", "compare", "table", "time", "flow"] as const;
export type Form = (typeof FORMS)[number];

export interface Line { n: number; indent: number; t: string; kids: Line[] }
export interface Problem { line: number; text: string }
/** A place, a thing, a party: the lines call it by its id or its title. */
export interface Item { id: string; title: string; color: string }

export const COLORS: Record<string, string> = {
  blue: "#5b9dff", orange: "#ff9d4d", green: "#46c98b", red: "#ff6f6f", yellow: "#f0c04a", purple: "#a98bff",
  cyan: "#3fc4d8", pink: "#f083b6", grey: "#8d97ad", gray: "#8d97ad", white: "#c9d1e3",
};
const AUTO = ["blue", "orange", "green", "purple", "cyan", "pink", "yellow"];

/** What is read from the text, and what is wrong with it. */
export class Source {
  form: Form = "flow";
  point = "";
  body: Line[] = [];
  notes: string[] = [];
  file = "";
  /** The picture's own words are Russian when its text is, else English. */
  ru = false;
  readonly warnings: string[] = [];
  private readonly wrong: (Problem & { late: boolean })[] = [];

  /** late: a consequence (a thing is not where the text says): told only when nothing else is wrong. */
  err(line: number, text: string, late = false): undefined { this.wrong.push({ line, text, late }); return undefined; }
  warn(text: string) { this.warnings.push(text); }
  get errors(): Problem[] {
    const first = this.wrong.filter((e) => !e.late);
    return (first.length ? first : this.wrong).map(({ line, text }) => ({ line, text }));
  }
  get failed() { return this.wrong.length > 0; }
  word(en: string, ru: string) { return this.ru ? ru : en; }
}

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** `code` is monospaced, *word* is bold. */
export const rich = (s: string) => esc(s)
  .replace(/`([^`]+)`/g, "<code>$1</code>")
  .replace(/(^|[\s(«"])\*([^*\s][^*]*)\*(?=$|[\s).,:;!?»"])/g, "$1<b>$2</b>");

function distance(a: string, b: string): number {
  const row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = row[j];
      row[j] = Math.min(up + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = up;
    }
  }
  return row[b.length];
}
/** The end of an "unknown name" error: the closest known one, or all of them. */
export function near(word: string, known: readonly string[]): string {
  const best = known.map((k) => ({ k, d: distance(word.toLowerCase(), k.toLowerCase()) })).sort((a, b) => a.d - b.d)[0];
  return best && best.d <= Math.max(1, word.length >> 1) ? `; did you mean "${best.k}"?` : `; known: ${known.join(", ")}`;
}

export function parse(text: string): Source {
  const src = new Source();
  const lines = text.replace(/\r/g, "").replace(/[\u0000-\u0008\u000b-\u001f\ufffe\uffff]/g, "").split("\n")
    .map((s, i) => ({ n: i + 1, s: s.replace(/\t/g, "  ") }))
    .filter((l) => l.s.trim() && !/^\s*\/\//.test(l.s));
  if (!lines.length) { src.err(1, "the text is empty"); return src; }
  const head = /^\s*([a-z]+)\s*(?::\s*(.*))?$/i.exec(lines[0].s);
  const form = FORMS.find((f) => f === head?.[1].toLowerCase());
  if (!form) {
    const word = head?.[1] ?? lines[0].s.trim().split(/\W/)[0];
    src.err(lines[0].n, `the first line is "form: the point in one sentence"${near(word, FORMS)}`);
    return src;
  }
  src.form = form;
  src.point = (head![2] ?? "").trim();
  if (!src.point) src.err(lines[0].n, "the point is missing: after the colon write the one sentence the person should keep");
  if (src.point.length > 120) src.warn(`the point is ${src.point.length} characters long: a short sentence is remembered, a paragraph is not`);
  src.ru = /[а-яё]/i.test(text); // i18n-ignore: the letters of a Russian text

  const root: Line = { n: 0, indent: -1, t: "", kids: [] }, open = [root];
  for (const l of lines.slice(1)) {
    const line: Line = { n: l.n, indent: l.s.search(/\S/), t: l.s.trim(), kids: [] };
    while (open.length > 1 && open.at(-1)!.indent >= line.indent) open.pop();
    open.at(-1)!.kids.push(line);
    open.push(line);
  }
  for (const l of root.kids) {
    const m = /^(note|source)(?::\s*|\s+)(.*)$/i.exec(l.t);
    if (!m) src.body.push(l);
    else if (m[1].toLowerCase() === "note") src.notes.push(m[2]);
    else src.file = m[2];
  }
  return src;
}

/** "key: value" of a line. */
export function keyValue(l: Line): [string, string] | undefined {
  const m = /^([a-z]+)\s*:\s*(.*)$/i.exec(l.t);
  return m ? [m[1].toLowerCase(), m[2]] : undefined;
}
/** A colour's name at the end of a text: [the text, the colour]. */
export function colorAtEnd(s: string): [string, string] {
  const m = /^(.*?)\s+([a-z]+)$/i.exec(s);
  return m && COLORS[m[2].toLowerCase()] ? [m[1].trim(), m[2].toLowerCase()] : [s.trim(), ""];
}
/** A list: `main "Main folder" blue | stash`. */
export function items(src: Source, l: Line, value: string): Item[] {
  const out: Item[] = [];
  for (const part of value.split("|").map((x) => x.trim()).filter(Boolean)) {
    const [name, color] = colorAtEnd(part), m = /^(.*?)\s*["“«](.+)["”»]$/.exec(name);
    const it = m ? { id: m[1].replace(/:$/, "").trim() || m[2], title: m[2], color } : { id: name, title: name, color };
    if (out.some((o) => o.id === it.id)) src.err(l.n, `"${it.id}" is named twice`);
    out.push(it);
  }
  return out;
}
/** Items without a colour of their own get one each. */
export function paint(list: Item[]) {
  list.forEach((it, i) => { it.color ||= AUTO[i % AUTO.length]; });
}
export const ids = (list: Item[]) => list.map((i) => i.id);
export const find = (list: Item[], name: string): Item | undefined => {
  const low = name.trim().toLowerCase();
  return list.find((i) => i.id === name.trim()) ?? list.find((i) => i.id.toLowerCase() === low || i.title.toLowerCase() === low);
};
/** The item whose name begins s (the longest one), and what follows it; `after`: what may stand after a name. */
export function take(list: Item[], s: string, after = /^($|[\s,>;=])/): [Item, string] | undefined {
  s = s.replace(/^[\s,]+/, "");
  let best: Item | undefined, length = 0;
  for (const exact of [true, false]) {
    if (best) break;
    for (const it of list) for (const name of [it.id, it.title]) {
      const begins = exact ? s.startsWith(name) : s.toLowerCase().startsWith(name.toLowerCase());
      if (name.length > length && begins && after.test(s.slice(name.length))) { best = it; length = name.length; }
    }
  }
  return best && [best, s.slice(length).trim()];
}

export function warnLong(src: Source, l: Line, s: string) {
  if (s.length > 150) src.warn(`line ${l.n}: ${s.length} characters in one box: a box is a few words, the rest is a note`);
}

// ---------- pieces of the picture that several forms have ----------

export const chip = (it: Item, cls = "") => `<span class="chip ${cls}" style="--c:${COLORS[it.color]}">${rich(it.title)}</span>`;
export const number = (n: number | undefined) => (n ? `<i class="num">${n}</i>` : "");
