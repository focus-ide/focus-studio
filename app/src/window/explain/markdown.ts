// Markdown with HTML tags in it, as the AIs write it, into HTML for a page (page.ts). Only the tags and attributes below
// get through; any other "<" is text, so nothing in it runs or loads.
import { esc } from "./text.js";

const INLINE = "a|abbr|b|br|code|del|em|i|ins|kbd|mark|s|small|span|strong|sub|sup|u";
const BLOCK = "blockquote|caption|col|colgroup|dd|div|dl|dt|h[1-4]|hr|li|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul";
const TAG = new RegExp(`</?(?:${INLINE}|${BLOCK})(?=[\\s/>])(?:"[^"]*"|'[^']*'|[^"'>])*>`, "gi");
const BLOCK_LINE = new RegExp(`^\\s*</?(?:${BLOCK})(?=[\\s/>]|$)`, "i");
const ATTRIBUTES = new Set(["class", "style", "colspan", "rowspan", "align", "valign", "width", "start"]);

const FENCE = /^\s*(```+|~~~+)/, HEADING = /^ {0,3}(#{1,4})\s+(.*?)\s*#*\s*$/, RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?/, ITEM = /^(\s*)([-*+•–]|\d{1,3}[.)])\s+(.*)$/, BULLET = /^\s*[-*•–]\s+/;
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Text in a line: `code`, **bold**, *italic*, ~~struck~~, [a link](its address), HTML tags. */
function inline(s: string): string {
  const kept: string[] = [], keep = (html: string) => `\u0001${kept.push(html) - 1}\u0002`;
  s = s.replace(/(`+)(.+?)\1(?!`)/g, (_, _q, code: string) => keep(`<code>${esc(code.trim())}</code>`))
    .replace(/\\([\\`*_{}[\]()#+.!|<>~-])/g, (_, ch: string) => keep(esc(ch)))
    .replace(TAG, (tag) => keep(tag));
  s = s.replace(/&(?!#?\w+;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/!?\[([^\]]*)\]\(([^)\s]*)[^)]*\)/g, (_, text: string, to: string) => `<a>${text || to}</a>`)
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "<b>$2</b>")
    .replace(/(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])/g, "<em>$1</em>")
    .replace(/(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu, "<em>$1</em>")
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "<s>$1</s>");
  while (/\u0001\d+\u0002/.test(s)) s = s.replace(/\u0001(\d+)\u0002/g, (_, i: string) => kept[Number(i)]);
  return s;
}

/** A row's cells: "|" splits, but not in `code` or as "\|". */
function cells(row: string): string[] {
  const out = [""];
  let code = false;
  row = row.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && row[i + 1] === "|") { out[out.length - 1] += "|"; i++; continue; }
    if (row[i] === "`") code = !code;
    if (row[i] === "|" && !code) out.push(""); else out[out.length - 1] += row[i];
  }
  return out.map((c) => c.trim());
}
/** A cell; "- one<br>- two" in it is a list. */
function cell(text: string): string {
  const lines = text.split(/<br\s*\/?>/i);
  return lines.some((l) => BULLET.test(l)) ? blocks(lines) : inline(text);
}
function table(head: string[], align: string[], rows: string[][]): string {
  const row = (tag: string, list: string[]) => `<tr>${head.map((_, i) => `<${tag}${align[i] ? ` style="text-align:${align[i]}"` : ""}>${cell(list[i] ?? "")}</${tag}>`).join("")}</tr>`;
  return `<table>${head.some(Boolean) ? row("th", head) : ""}${rows.map((r) => row("td", r)).join("")}</table>`;
}

const starts = (l: string, next = "") => FENCE.test(l) || HEADING.test(l) || RULE.test(l) || QUOTE.test(l) || ITEM.test(l) || BLOCK_LINE.test(l) ||
  (l.includes("|") && next.includes("-") && next.includes("|") && DELIMITER.test(next));

function blocks(src: string[]): string {
  let out = "", i = 0;
  while (i < src.length) {
    const l = src[i];
    if (!l.trim()) { i++; continue; }
    const fence = FENCE.exec(l);
    if (fence) {
      const code: string[] = [];
      for (i++; i < src.length && !src[i].trim().startsWith(fence[1]); i++) code.push(src[i]);
      i++;
      out += `<pre>${esc(code.join("\n"))}</pre>`;
      continue;
    }
    const heading = HEADING.exec(l);
    if (heading) { out += `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`; i++; continue; }
    if (RULE.test(l)) { out += "<hr>"; i++; continue; }
    if (QUOTE.test(l)) {
      const quote: string[] = [];
      for (; i < src.length && QUOTE.test(src[i]); i++) quote.push(src[i].replace(QUOTE, ""));
      out += `<blockquote>${blocks(quote)}</blockquote>`;
      continue;
    }
    if (/^\s*<pre[\s>]/i.test(l)) { // as it stands, to its end
      let raw = l;
      while (!/<\/pre>/i.test(raw) && ++i < src.length) raw += `\n${src[i]}`;
      i++;
      const parts = raw.split(TAG), tags = raw.match(TAG) ?? [];
      out += parts.map((p, k) => p.replace(/</g, "&lt;") + (tags[k] ?? "")).join("");
      continue;
    }
    if (BLOCK_LINE.test(l)) { // a line of HTML; what is between its tags is text like any other
      let line = l;
      while (line.lastIndexOf("<") > line.lastIndexOf(">") && ++i < src.length) line += ` ${src[i].trim()}`;
      i++;
      out += `${inline(line)}\n`;
      continue;
    }
    if (starts(l, src[i + 1]) && !ITEM.test(l)) {
      const align = cells(src[i + 1]).map((c) => (/^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "right" : "")), rows: string[][] = [];
      for (i += 2; i < src.length && src[i].trim() && src[i].includes("|"); i++) rows.push(cells(src[i]));
      out += table(cells(l), align, rows);
      continue;
    }
    const item = ITEM.exec(l);
    if (item) {
      const base = item[1].length, ordered = /\d/.test(item[2]), list: string[][] = [];
      for (; i < src.length; i++) {
        const s = src[i], indent = s.search(/\S/), m = ITEM.exec(s);
        if (indent < 0) { // an empty line: the list goes on if what follows belongs to it
          const next = src.slice(i).find((x) => x.trim());
          const mine = next !== undefined && (next.search(/\S/) > base || (ITEM.test(next) && /\d/.test(ITEM.exec(next)![2]) === ordered && next.search(/\S/) === base));
          if (!mine) break;
          list.at(-1)!.push("");
        } else if (m && indent <= base) {
          if (indent < base || /\d/.test(m[2]) !== ordered) break;
          list.push([m[3]]);
        } else if (indent > base) list.at(-1)!.push(s.slice(Math.min(indent, base + item[2].length + 1)));
        else if (starts(s, src[i + 1])) break;
        else list.at(-1)!.push(s.trim());
      }
      const first = ordered && parseInt(item[2], 10) !== 1 ? ` start="${parseInt(item[2], 10)}"` : "";
      const body = (lines: string[]) => blocks(lines).replace(/^<p>((?:(?!<\/?p>)[^])*)<\/p>/, "$1"); // the item's own words stand without a paragraph
      out += `<${ordered ? "ol" : "ul"}${first}>${list.map((x) => `<li>${body(x)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`;
      continue;
    }
    let text = l.trim();
    for (i++; i < src.length && src[i].trim() && !starts(src[i], src[i + 1]); i++)
      text += (/( {2}|\\)$/.test(src[i - 1]) ? "<br>" : " ") + src[i].trim();
    out += `<p>${inline(text.replace(/\\<br>/g, "<br>"))}</p>`;
  }
  return out;
}

/** A style as the browser reads it (escapes and comments undone), without what would load a file. */
function plainStyle(el: HTMLElement) {
  for (const p of Array.from(el.style ?? []))
    if (p.startsWith("--") || /(url|image|image-set|src|element|expression)\s*\(|\\/i.test(el.style.getPropertyValue(p))) el.style.removeProperty(p);
  const css = el.style?.cssText;
  if (css) el.setAttribute("style", css); else el.removeAttribute("style");
}

/** The page's elements. */
export function markdown(text: string): Node[] {
  const clean = text.replace(/\r/g, "").replace(/[\u0000-\u0008\u000b-\u001f\ufffe\uffff]/g, "").replace(/\t/g, "    ");
  const { body } = new DOMParser().parseFromString(`<!doctype html><body>${blocks(clean.split("\n"))}`, "text/html");
  for (const el of Array.from(body.querySelectorAll<HTMLElement>("*"))) {
    for (const a of Array.from(el.attributes)) if (!ATTRIBUTES.has(a.name)) el.removeAttribute(a.name);
    if (el.hasAttribute("style")) plainStyle(el);
  }
  return Array.from(body.childNodes);
}
