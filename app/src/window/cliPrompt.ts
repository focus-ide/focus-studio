// A choice an agent's CLI waits for, read off its terminal screen: Claude Code's and Codex's menus (permission and
// approval prompts, questions with options, checkboxes, a folder-trust question). Pure text in, a description out: the
// chat draws it as a card and answers it with the keys the CLI itself shows.

/** One option of a menu as the screen shows it. */
export interface PromptOption {
  /** Its place in the menu (0-based). */
  index: number;
  /** Its number on the screen ("1." -> 1); none in an unnumbered menu. */
  num?: number;
  label: string;
  /** Its own key shown in brackets at its end: "y", "p", "esc", "shift+tab". */
  key?: string;
  /** A checkbox: ticked or not; undefined for a plain option. */
  checked?: boolean;
  /** Lines under it (a description). */
  hint?: string;
  /** Picking it lets the person say something in words ("Type something", "No, and tell Codex what to do differently"). */
  free?: boolean;
  /** A no ("No", "Deny", "Cancel"): its words go in after it, as a new message. */
  no?: boolean;
  /** "Submit" / "Done" of a checkbox menu. */
  submit?: boolean;
}

export interface CliPrompt {
  /** The question ("Do you want to proceed?"); the first line of the prompt when none ends with "?". */
  title: string;
  /** What it is about: the command, the file, the reason (plain lines, indentation kept). */
  about: string;
  options: PromptOption[];
  /** The option under the CLI's cursor. */
  cursor: number;
  /** Checkboxes: several may be ticked, then confirmed. */
  multi: boolean;
  numbered: boolean;
  /** The line(s) under the options ("Press enter to confirm or esc to cancel"). */
  footer: string;
  /** Same prompt on the screen: same question, what it is about and options (ticks, the cursor and line breaks aside). */
  sig: string;
  /** Gemini: the helper that asks. Its box has no menu: Ctrl+K says yes, a no is given in the helper's own view. */
  helper?: string;
}

const MARK = "[›❯>▸▶➤→]";
const BOX = /^[\s─━═╌┄┈┉╍┅\-_▔▁]+$/;
const SOLID = /[─━═]{6,}/;
const BULLET = /^\s*[•●⏺⎿✻✶✳✢·]\s/;
const CHECK = /^(\[([ xX✓✔✗*])\]|[☐☑☒◯◉○●◻◼■□✓✔])\s*/;
const KEY = /\s*\(((?:esc|enter|tab|shift\+tab|ctrl\+\w|[a-z0-9]))\)\s*$/i;
const FREE = /(type something|something else|^other\b|tell (?:\w+ )+what to do|write (?:your|an?) (?:own )?answer|^custom\b|enter (?:your|a) )/i;
const NO = /^(no\b|deny|reject|decline|cancel|don'?t\b)/i;
const SUBMIT = /^(submit|done|confirm|continue|next)\b/i;
const FOOT = /(enter|esc|↑|↓|tab to|to navigate|to select|to confirm|to cancel)/i;

const BAR = /^\s*┃ ?/;
const solid = (s: string) => s.replace(/\s+/g, "");

/** A helper of Gemini asks for a permission: a box behind a bar on the main screen - who needs approval for what, a
 *  rule, the command, "ctrl+k approve · alt+j manage". Only when all of it shows: its yes covers every line of it. */
export function parseHelperAsk(screen: string[]): CliPrompt | null {
  let last = screen.length - 1;
  while (last >= 0 && !BAR.test(screen[last])) last--;
  let first = last;
  while (first > 0 && BAR.test(screen[first - 1])) first--;
  if (first < 1) return null; // none, or its top is above the screen
  const box = screen.slice(first, last + 1).map((l) => l.replace(BAR, "").trimEnd());
  const rule = box.findIndex((l) => SOLID.test(l) && BOX.test(l));
  const title = box.slice(0, Math.max(0, rule)).map((l) => l.trim()).join(" ");
  const helper = /^(.+?) needs approval for \S/.exec(title)?.[1], footer = box[box.length - 1].trim();
  if (!helper || !/\bctrl\+k approve\b/i.test(footer)) return null;
  const about = box.slice(rule + 1, -1).join("\n").replace(/^\s*\n|\s+$/g, "");
  const options: PromptOption[] = [{ index: 0, label: "Yes, approve" }, { index: 1, label: "No, deny", no: true }];
  return { title, about, options, cursor: 0, multi: false, numbered: false, footer, sig: `${solid(title)}\n${solid(about)}`, helper };
}

/** The view of one helper of Gemini ("main › self: Release helper"), or null when another screen shows; asks: the
 *  command it wants a permission for (its beginning, no spaces), when its yes and no show there. */
export function helperView(screen: string[]): { who: string; asks?: string } | null {
  const who = screen.map((l) => /^\s*main › (\S.*)$/.exec(l)?.[1].trim()).find((x) => x);
  if (!who) return null;
  const at = screen.findIndex((l) => /^\s*⚠ Approval Required\s*$/.test(l));
  const yes = screen.findIndex((l, y) => y > at && /^\s*>?\s*1\. Yes\b/.test(l));
  if (at < 0 || yes < 0 || !/^\s*>?\s*2\. No\b/.test(screen[yes + 1] ?? "")) return { who };
  return { who, asks: solid(screen.slice(at + 2, yes).join("")).replace(/(?:…|\.{3})$/, "") }; // under "> Bash"
}

/** The helper's view asks the same as its box on the main screen. */
export function sameAsk(v: { who: string; asks?: string } | null, p: CliPrompt): boolean {
  const who = v?.who.replace(/\s*(?:…|\.{3})$/, "");
  return !!who && !!v?.asks && !!p.helper?.startsWith(who) && solid(p.about).startsWith(v.asks);
}

interface Row { y: number; mark: boolean; num?: number; text: string; indent: number }

/** An option line: an optional cursor mark, an optional number, the text. */
function optionRow(line: string, y: number): Row | null {
  const m = new RegExp(`^(\\s*)(${MARK})?(\\s*)(?:(\\d{1,2})[.)]\\s+)?(\\S.*)$`).exec(line);
  if (!m) return null;
  return { y, mark: !!m[2], num: m[4] ? Number(m[4]) : undefined, text: m[5].trimEnd(), indent: m[1].length + (m[2] ? m[2].length : 0) + m[3].length };
}

/** The choice menu at the bottom of a screen (its lines top to bottom), or null when none shows. */
export function parsePrompt(screen: string[]): CliPrompt | null {
  const lines = screen.map((l) => l.replace(/\s+$/, ""));
  let end = lines.length;
  while (end > 0 && !lines[end - 1].trim()) end--;
  if (!end) return null;
  return numbered(lines, end) ?? unnumbered(lines, end);
}

/** A run "1." "2." … with the cursor on one of them, near the bottom (a numbered list in an answer has no cursor). */
function numbered(lines: string[], end: number): CliPrompt | null {
  // from the bottom up: the last line numbered 2 or more, then back to its "1."
  for (let y = end - 1; y >= Math.max(0, end - 40); y--) {
    const r = optionRow(lines[y], y);
    if (!r || r.num === undefined || r.num < 2) continue;
    const rows: Row[] = [r];
    let want = r.num - 1;
    for (let k = y - 1; k >= 0 && want >= 1 && y - k < 60; k--) {
      const q = optionRow(lines[k], k);
      if (!q || q.num === undefined) continue; // a blank line or a description between options
      if (q.num !== want) break; // another list
      rows.unshift(q);
      want--;
    }
    if (want !== 0) continue;
    // more options under it (the run goes on past this line: r was not its last)
    let last = r;
    for (let k = y + 1; k < end; k++) {
      const q = optionRow(lines[k], k);
      if (!q) continue;
      if (q.num === last.num! + 1) { rows.push(q); last = q; }
      else if (q.num !== undefined) break;
    }
    if (!rows.some((x) => x.mark)) continue;
    // nothing but its descriptions and a short footer under the last option
    const tail = lines.slice(last.y + 1, end).filter((l) => l.trim());
    if (tail.filter((l) => !/^\s{4,}/.test(l)).length > 6) continue;
    return build(lines, rows, end, true);
  }
  return null;
}

/** An unnumbered menu (Claude's folder-trust question): one marked line among lines of the same indent, a footer
 *  that says how to pick ("enter to confirm"). */
function unnumbered(lines: string[], end: number): CliPrompt | null {
  let foot = -1;
  for (let y = end - 1; y >= Math.max(0, end - 4); y--) if (FOOT.test(lines[y]) && /enter/i.test(lines[y])) { foot = y; break; }
  if (foot < 0) return null;
  let at = -1;
  for (let y = foot - 1; y >= Math.max(0, foot - 20); y--) {
    const r = optionRow(lines[y], y);
    if (r?.mark && r.num === undefined) { at = y; break; }
  }
  if (at < 0) return null;
  const me = optionRow(lines[at], at)!;
  const rows: Row[] = [me];
  const same = (k: number) => { const q = optionRow(lines[k], k); return q && !q.mark && q.indent === me.indent && !FOOT.test(lines[k]) ? q : null; };
  for (let k = at - 1; k >= 0; k--) { const q = same(k); if (!q) break; rows.unshift(q); }
  for (let k = at + 1; k < foot; k++) { const q = same(k); if (!q) break; rows.push(q); }
  if (rows.length < 2) return null;
  return build(lines, rows, end, false);
}

function build(lines: string[], rows: Row[], end: number, isNumbered: boolean): CliPrompt {
  const options: PromptOption[] = rows.map((r, i) => {
    let text = r.text, checked: boolean | undefined;
    const c = CHECK.exec(text);
    if (c) {
      checked = c[2] !== undefined ? c[2] !== " " : /[☑☒◉●◼■✓✔]/.test(c[1]);
      text = text.slice(c[0].length);
    }
    const k = KEY.exec(text);
    if (k) text = text.slice(0, k.index);
    // its description: the lines between it and the next option, indented under it
    const next = rows[i + 1]?.y ?? Math.min(end, r.y + 4);
    const hint = lines.slice(r.y + 1, next).map((l) => l.trim()).filter((l) => l && !BOX.test(l) && !FOOT.test(l)).join(" ");
    const label = text.trim();
    return {
      index: i, num: r.num, label, ...(k ? { key: k[1].toLowerCase() } : {}), ...(checked !== undefined ? { checked } : {}),
      ...(hint && rows[i + 1] ? { hint } : {}), ...(FREE.test(label) ? { free: true } : {}), ...(NO.test(label) ? { no: true } : {}),
      ...(SUBMIT.test(label) && checked === undefined ? { submit: true } : {}),
    };
  });
  // the footer: the lines under the last option that say how to answer
  const lastY = rows[rows.length - 1].y;
  const footer = lines.slice(lastY + 1, end).map((l) => l.trim()).filter((l) => l && FOOT.test(l)).join(" · ");
  // the prompt above the options: up to a solid rule, a transcript bullet or a box, at most 40 lines
  const top = rows[0].y;
  let from = top;
  for (let y = top - 1; y >= Math.max(0, top - 40); y--) {
    const l = lines[y];
    if (SOLID.test(l) && BOX.test(l)) break;
    if (BULLET.test(l) || /^\s*[╭╰]/.test(l)) break;
    if (new RegExp(`^\\s*${MARK}\\s`).test(l) && !l.trim().endsWith("?")) break; // the person's own message above
    from = y;
  }
  const block = lines.slice(from, top).filter((l) => l.trim() && !BOX.test(l));
  const strip = Math.min(...block.map((l) => /^\s*/.exec(l)![0].length), 99);
  const plain = block.map((l) => l.slice(strip === 99 ? 0 : strip));
  let qi = plain.findIndex((l) => l.trim().endsWith("?"));
  if (qi < 0) qi = 0;
  const title = (plain[qi] ?? "").trim();
  const about = plain.filter((_l, i) => i !== qi).join("\n");
  const cursor = Math.max(0, rows.findIndex((r) => r.mark));
  const multi = options.some((o) => o.checked !== undefined);
  const sig = [title, about.replace(/[\s☐☑☒✓✔◯◉○●◻◼■□]+/g, ""), ...options.map((o) => o.label)].join("\n");
  return { title, about, options, cursor, multi, numbered: isNumbered, footer, sig };
}
