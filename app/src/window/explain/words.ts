// The words of a page that becomes a picture: where each piece of a line is, so that on the board they can be selected and
// copied over the picture as on a page (static/board/words.js reads this).

/** A piece of a line in one font: x, y, width, height; the font's index; what stands before it in the text; the text. */
type Piece = [number, number, number, number, number, string, string];

/** Signs that are drawing, not text: a step's number, an icon, "+" between columns. */
const SIGNS = "i.num, i.ic, i.op, i.cm, style";
const r1 = (v: number) => Math.round(v * 10) / 10;

/** One string (kept with the picture as it is): {w, h, fonts, pieces}. */
export function words(root: HTMLElement): string {
  const at = root.getBoundingClientRect(), fonts: string[] = [], pieces: Piece[] = [];
  const looks = new Map<Element, { font: number; block: Element; pre: boolean; seen: boolean }>();
  const lookOf = (el: Element) => {
    let l = looks.get(el);
    if (l) return l;
    const cs = getComputedStyle(el), font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    let block = el;
    while (block !== root && block.tagName.toLowerCase() !== "text" && /^(inline|contents)$/.test(getComputedStyle(block).display)) block = block.parentElement!;
    if (!fonts.includes(font)) fonts.push(font);
    l = { font: fonts.indexOf(font), block, pre: cs.whiteSpace.startsWith("pre"), seen: cs.visibility === "visible" && !el.closest(SIGNS) };
    looks.set(el, l);
    return l;
  };
  const cell = (b: Element) => b.closest("td, th");
  let last: Element | undefined, gap = "";
  const put = (box: DOMRect, font: number, text: string, sep: string) => {
    const x = box.left - at.left, y = box.top - at.top, p = pieces.at(-1);
    if (p && p[4] === font && (sep === "" || sep === " ") && Math.abs(p[1] - y) < 2 && x >= p[0] + p[2] - 1) {
      p[2] = r1(x + box.width - p[0]);
      p[6] += sep + text;
    } else pieces.push([r1(x), r1(y), r1(box.width), r1(box.height), font, sep, text]);
  };
  const range = document.createRange(), walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!(n instanceof Text)) { if ((n as Element).tagName === "BR") gap = "\n"; continue; }
    if (!n.data.trim()) { if (n.data) gap ||= " "; continue; }
    const look = lookOf(n.parentElement!);
    if (!look.seen) continue;
    for (const m of n.data.matchAll(/\s+|\S+/g)) {
      if (!m[0].trim()) {
        const line = look.pre ? m[0].lastIndexOf("\n") : -1;
        gap = line >= 0 ? m[0].replace(/\r/g, "") : look.pre ? gap + m[0] : gap || " ";
        continue;
      }
      if (last && last !== look.block) {
        const a = cell(last), b = cell(look.block);
        gap = a && b && a !== b && a.parentElement === b.parentElement ? "\t" : "\n";
      } else if (!last) gap = "";
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      const boxes = range.getClientRects();
      if (!boxes.length) continue;
      last = look.block;
      if (boxes.length === 1) put(boxes[0], look.font, m[0], gap);
      else { // a long word broken between lines
        let i = m.index;
        for (const ch of m[0]) {
          range.setStart(n, i);
          range.setEnd(n, i += ch.length);
          put(range.getBoundingClientRect(), look.font, ch, gap);
          gap = "";
        }
      }
      gap = "";
    }
  }
  return JSON.stringify({ w: r1(at.width), h: r1(at.height), fonts, pieces });
}
