// An explanation as a picture for the board: the text is read (text.ts), its form lays it out as a page of its own styles,
// off the screen, and that page becomes a PNG.
import { parse, rich, type Form, type Problem, type Source } from "./text.js";
import { CSS } from "./style.js";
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
  point: string; width: number; height: number; warnings: string[];
  /** For the board, twice the size; for the AI that drew it, as it is. */
  png: Blob; small: Blob;
}

const WIDTH = 1100, NARROW = 640, MAX_HEIGHT = 5000;

export async function explain(text: string, o: { width?: number; light?: boolean }): Promise<Picture | { errors: Problem[] }> {
  const src = parse(text), draw = src.failed ? undefined : READ[src.form](src);
  if (!draw || src.failed) return { errors: src.errors };
  const width = Math.round(Math.min(1600, Math.max(360, o.width || WIDTH))), narrow = width < NARROW, pad = narrow ? 16 : 30;

  const host = document.createElement("div");
  host.style.cssText = `all: initial; position: fixed; left: -20000px; top: 0; width: ${width}px; pointer-events: none`;
  const page = document.createElement("div"), style = document.createElement("style"), root = document.createElement("div");
  style.textContent = CSS;
  root.className = ["root", src.form, narrow ? "narrow" : "", o.light ? "light" : ""].filter(Boolean).join(" ");
  root.style.cssText = `width: ${width}px; padding: ${narrow ? 18 : 26}px ${pad}px ${narrow ? 18 : 24}px`;
  const foot = src.notes.map((n) => `<p>${rich(n)}</p>`).join("") + (src.file ? `<p class="src">${rich(src.file)}</p>` : "");
  root.innerHTML = `<h1>${rich(src.point)}</h1><div class="pic"></div>${foot ? `<div class="ft">${foot}</div>` : ""}`;
  page.append(style, root);
  host.attachShadow({ mode: "open" }).append(page); // the window's styles stay out: the picture has only its own
  document.body.append(host);
  try {
    draw(root.querySelector<HTMLElement>(".pic")!, narrow, width - pad * 2);
    for (const t of cut(root)) src.warn(`the text does not fit: "${t}"`);
    const height = Math.ceil(root.getBoundingClientRect().height);
    if (height > MAX_HEIGHT) return { errors: [{ line: 1, text: `the picture is ${height} px high: draw several` }] };
    if (height > (narrow ? 2600 : 1500)) src.warn(`the picture is ${height} px high: it will not be seen at once. ` +
      "Join questions, move the last step into done, cut a side story, or draw two pictures");
    const [png, small] = await paint(page, width, height);
    return { point: src.point, width, height, warnings: src.warnings, png, small };
  } finally { host.remove(); }
}

/** Texts that stick out of their boxes. */
function cut(root: HTMLElement): Set<string> {
  const out = new Set<string>();
  root.querySelectorAll(".bx, .chip, .cell, .mono, .bk, .pt, td, th, .lane, .ab, .cr, .ph").forEach((e) => {
    if (e.clientWidth && e.scrollWidth > e.clientWidth + 2) out.add((e.textContent ?? "").trim().slice(0, 40));
  });
  return out;
}

/** The page as PNGs of two sizes, through an SVG image that holds it (a data: URL keeps the canvas readable). */
async function paint(page: HTMLElement, width: number, height: number): Promise<Blob[]> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">` +
    `${new XMLSerializer().serializeToString(page)}</foreignObject></svg>`;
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
