// What only the screen of Grok's program tells, read off it: the model it runs, how full its context is, whether a question of its stands there.
// Pure text in, a description out.
import type { CliPrompt } from "./window/cliPrompt.js";

export interface GrokScreen {
  /** How full its context is, percent. */
  ctx?: number;
  model?: string;
  effort?: string;
  /** A question for the person is on the screen. */
  asks: boolean;
}

/** One answer of its question box: a number key picks it at once. "(•)" stands at the one Enter takes. */
export const GROK_ROW = /^\s*[│┃|]?\s*(?:(\d)\s+)?\(([○•●◦])\)\s+(\S.*?)\s*[│┃|]?\s*$/;
const size = (s: string) => parseFloat(s) * (/m$/i.test(s) ? 1000 : /k$/i.test(s) ? 1 : 0.001);

/** Its screen: the header says "22k / 256k", the lower edge of its input "Grok 4.7 (high) · auto-review". */
export function grokScreen(lines: string[]): GrokScreen {
  const out: GrokScreen = { asks: lines.filter((l) => GROK_ROW.test(l)).length > 1 };
  for (const l of lines.slice(0, 6)) {
    const m = /(?:^|\s)(\d+(?:\.\d+)?[km]?)\s*\/\s*(\d+(?:\.\d+)?[km])(?=\s|$)/i.exec(l);
    if (m && size(m[2]) > 0) { out.ctx = Math.min(100, Math.round((size(m[1]) / size(m[2])) * 1000) / 10); break; }
  }
  for (const l of [...lines].reverse()) {
    const m = /^\s*[└╰][─━\s]*([A-Z][\w.-]*(?: [\w.-]+)*)(?: \((low|medium|high|xhigh|max|minimal|none)\))?(?: [·•] [^─┘╯]*)?\s*[─━\s]*[┘╯]\s*$/.exec(l);
    if (m) { out.model = m[1]; if (m[2]) out.effort = m[2]; break; }
  }
  return out;
}

/** The question of Grok's program: a box behind a bar at the bottom of the screen with what it is about, its answers by number, and how to pick one under it. An answer
 *  without a number is left out: it is picked by the keys of the console alone, and it lets everything go without a question from then on. */
export function parseGrokAsk(screen: string[]): CliPrompt | null {
  let last = screen.length - 1;
  while (last >= 0 && !GROK_ROW.test(screen[last])) last--;
  if (last < 1 || !screen.slice(last + 1).some((l) => /:\s*select\b/i.test(l))) return null;
  let first = last;
  while (first > 0 && /^\s*[│┃]/.test(screen[first - 1])) first--;
  const box = screen.slice(first, last + 1), at = box.findIndex((l) => GROK_ROW.test(l));
  const rows = box.slice(at).flatMap((l) => { const m = GROK_ROW.exec(l); return m?.[1] ? [{ num: Number(m[1]), on: /[•●]/.test(m[2]), text: m[3] }] : []; });
  if (rows.length < 2) return null;
  const head = box.slice(0, at).map((l) => l.replace(/^\s*[│┃]\s?/, "").replace(/^\s*[│┃]\s?/, "").trimEnd()).filter((l) => l.trim());
  const qi = Math.max(0, head.findIndex((l) => /^\s*>\s/.test(l))), title = (head[qi] ?? "").replace(/^\s*>\s+/, "").trim(), about = head.filter((_l, i) => i !== qi).map((l) => l.trim()).join("\n");
  const options = rows.map((r, index) => {
    const label = r.text.replace(/\s*\(type to add feedback\)\s*$/i, ""), no = /^(no|never|reject|deny)\b/i.test(label);
    return { index, num: r.num, label, ...(no ? { no: true } : {}) };
  });
  return { title, about, options, cursor: Math.max(0, rows.findIndex((r) => r.on)), multi: false, numbered: true, footer: "", sig: [title, about.replace(/\s+/g, ""), ...options.map((o) => o.label)].join("\n") };
}
