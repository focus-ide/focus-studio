// A text as a picture for the board: an explanation (its text is read by text.ts, its form lays it out) or a page of
// formatted text (page.ts) is laid out with its own styles, off the screen, and becomes a PNG; where its words are goes
// with it (words.ts).
import { parse, rich, type Form, type Problem, type Source } from "./text.js";
import { BASE, FORMS_CSS } from "./style.js";
import { PAGE_CSS, fillPage } from "./page.js";
import { words } from "./words.js";
import { drawSteps, readSteps } from "./steps.js";
import { drawLanes, readLanes } from "./lanes.js";
import { drawStairs, readStairs } from "./stairs.js";
import { drawCompare, readCompare } from "./compare.js";
import { drawTable, readTable } from "./table.js";
import { drawTime, readTime } from "./time.js";

type Draw = (el: HTMLElement, narrow: boolean, width: number) => void;
/** Reads the lines of a form (problems go to src) and says how to draw them. */
const READ: Record<Form, (src: Source) => Draw> = {
  steps: (src) => { const m = readSteps(src); return (el, narrow) => drawSteps(src, m, el, narrow); },
  flow: (src) => { const m = readSteps(src); return (el, narrow) => drawSteps(src, m, el, narrow); },
  lanes: (src) => { const m = readLanes(src); return (el, narrow, width) => drawLanes(src, m, el, narrow, width); },
  stairs: (src) => { const m = readStairs(src); return (el, narrow) => drawStairs(src, m, el, narrow); },
  compare: (src) => { const m = readCompare(src); return (el, narrow) => drawCompare(src, m, el, narrow); },
  table: (src) => { const m = readTable(src); return (el, narrow) => drawTable(src, m, el, narrow); },
  time: (src) => { const m = readTime(src); return (el, narrow, width) => drawTime(src, m, el, narrow, width); },
};

export interface Picture {
  name: string; width: number; height: number; warnings: string[];
  /** Where its words are, for selecting them on the board (words.ts). */
  words: string;
  /** The page itself with its styles: in the board's PDF its text stays text. */
  html: string;
  /** For the board, twice the size; for the AI that drew it, as it is. */
  png: Blob; small: Blob;
}

const WIDTH = 1100, NARROW = 640, MAX_HEIGHT = 5000;
/** markup: only the page itself is wanted, no PNGs are painted. */
interface Look { width?: number; light?: boolean; markup?: boolean }
type Answer = Picture | { errors: Problem[] };

export async function explain(text: string, o: Look): Promise<Answer> {
  const src = parse(text), draw = src.failed ? undefined : READ[src.form](src);
  if (!draw || src.failed) return { errors: src.errors };
  return picture(o, src.form, FORMS_CSS, src.warnings, (root, narrow, width) => {
    const foot = src.notes.map((n) => `<p>${rich(n)}</p>`).join("") + (src.file ? `<p class="src">${rich(src.file)}</p>` : "");
    root.innerHTML = `<h1>${rich(src.point)}</h1><div class="pic"></div>${foot ? `<div class="ft">${foot}</div>` : ""}`;
    draw(root.querySelector<HTMLElement>(".pic")!, narrow, width);
    return src.point;
  }, (height, narrow) => height > (narrow ? 2600 : 1500) ? "Join questions, move the last step into done, cut a side story, or draw two pictures" : "");
}

/** Formatted text: Markdown with HTML tags in it. */
export async function page(text: string, o: Look): Promise<Answer> {
  return picture(o, "page", PAGE_CSS, [], (root) => fillPage(text, root), (height) => height > 3000 ? "Put it as several pages" : "");
}

/** fill: puts the content into the page (width: inside its margins) and gives the picture's name; high: the advice for a
 *  picture of this height, "" when it is fine. */
async function picture(o: Look, kind: string, css: string, warnings: string[], fill: (root: HTMLElement, narrow: boolean, width: number) => string,
  high: (height: number, narrow: boolean) => string): Promise<Answer> {
  const width = Math.round(Math.min(1600, Math.max(360, o.width || WIDTH))), narrow = width < NARROW, pad = narrow ? 16 : 30;
  const host = document.createElement("div");
  host.style.cssText = `all: initial; position: fixed; left: -20000px; top: 0; width: ${width}px; pointer-events: none; contain: layout paint`;
  const sheet = document.createElement("div"), style = document.createElement("style"), root = document.createElement("div");
  style.textContent = BASE + css;
  root.className = ["root", kind, narrow ? "narrow" : "", o.light ? "light" : ""].filter(Boolean).join(" ");
  root.style.cssText = `width: ${width}px; padding: ${narrow ? 18 : 26}px ${pad}px ${narrow ? 18 : 24}px`;
  sheet.append(style, root);
  host.attachShadow({ mode: "open" }).append(sheet); // the window's styles stay out: the picture has only its own
  document.body.append(host);
  try {
    const name = fill(root, narrow, width - pad * 2);
    if (!root.textContent!.trim()) return { errors: [{ line: 1, text: "there is no text" }] };
    for (const t of cut(root)) warnings.push(`the text does not fit: "${t}"`);
    if (root.scrollWidth > width + 2) warnings.push(`it is ${root.scrollWidth} px wide and the picture ${width}: cut at the right. Give a bigger width (up to 1600) or fewer columns`);
    const height = Math.ceil(root.getBoundingClientRect().height);
    if (height > MAX_HEIGHT) return { errors: [{ line: 1, text: `the picture is ${height} px high (at most ${MAX_HEIGHT}): draw several` }] };
    const advice = high(height, narrow);
    if (advice) warnings.push(`the picture is ${height} px high: it will not be seen at once. ${advice}`);
    const at = words(root), html = sheet.outerHTML, [png, small] = o.markup ? [new Blob(), new Blob()] : await paint(sheet, width, height);
    return { name, width, height, warnings, words: at, html, png, small };
  } finally { host.remove(); }
}

/** Texts that stick out of their boxes. */
function cut(root: HTMLElement): Set<string> {
  const out = new Set<string>();
  root.querySelectorAll(".bx, .chip, .cell, .mono, .bk, .pt, td, th, pre, .lane, .ab, .cr, .ph").forEach((e) => {
    if (e.clientWidth && e.scrollWidth > e.clientWidth + 2) out.add((e.textContent ?? "").trim().slice(0, 40));
  });
  return out;
}

/** The page as PNGs of two sizes, through an SVG image that holds it (a data: URL keeps the canvas readable). */
async function paint(sheet: HTMLElement, width: number, height: number): Promise<Blob[]> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">` +
    `${new XMLSerializer().serializeToString(sheet)}</foreignObject></svg>`;
  const img = new Image();
  await new Promise<void>((ok, bad) => {
    img.onload = () => ok();
    img.onerror = () => bad(new Error("the picture could not be made"));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  return Promise.all([2, 1].map((scale) => new Promise<Blob>((ok, bad) => {
    const c = document.createElement("canvas");
    c.width = width * scale;
    c.height = height * scale;
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    c.toBlob((b) => (b ? ok(b) : bad(new Error("the picture could not be made"))), "image/png");
  })));
}
