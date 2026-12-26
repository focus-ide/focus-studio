// The small parts of the Workflow frame: a parcel's name in its colour, its files as pictures and tiles, what a given parcel holds.
import type { FlowFile, FlowGiven, FlowParcel, FlowScheme } from "../../flowTypes.js";
import { h } from "../helpers.js";
import { t } from "../i18n.js";
import { clock } from "../members.js";
import { fileUrl, viewPicture } from "../pictureView.js";

export interface FlowPartsApi {
  chatThumb(file: string): Promise<string>;
  /** A file of the tab shown in its folder. */
  flowReveal(id: string, file: string): void;
}

const ICONS = {
  text: '<path d="M4 6h16M4 12h16M4 18h9"/>',
  file: '<path d="M13.5 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8.5z"/><path d="M13.5 3v5.5H19"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="M4 17.5l4.5-4 3.5 3 3.5-3.5 4.5 4"/>',
  pick: '<path d="M4.5 12.5l5 5L19.5 7"/>',
  flag: '<path d="M5.5 21V4.5M5.5 4.5h12l-2.5 4 2.5 4h-12"/>',
};
export const sign = (k: keyof typeof ICONS) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
const signOf = ({ content: c }: FlowParcel): keyof typeof ICONS => (c.pick ? "pick" : c.files ? (c.kind === "image" ? "image" : "file") : c.text ? "text" : "flag");

/** The parcels' colours by what they hold: the input, files, words, a mere sign or a choice (styles/flow.css .pk-*). Several of one sort
 *  take the shades of it in turn. */
export function parcelColors(s: FlowScheme): Map<string, string> {
  const seen: Record<string, number> = {};
  return new Map(s.parcels.map((p) => {
    const c = p.content, sort = p.name === s.input ? "in" : c.pick || (!c.files && !c.text) ? "ok" : c.files ? "file" : "text", n = seen[sort] = (seen[sort] ?? 0) + 1;
    return [p.name, sort === "in" ? "pk-in" : `pk-${sort}${(n - 1) % 3}`];
  }));
}
/** A parcel's name; a click tells what is in it. */
export function parcelChip(p: FlowParcel, color: string, open: (at: HTMLElement) => void): HTMLButtonElement {
  const b = h("button", `flow-par ${color}`) as HTMLButtonElement;
  b.innerHTML = sign(signOf(p));
  b.append(h("span", "", p.name));
  b.addEventListener("click", (e) => { e.stopPropagation(); open(b); });
  return b;
}

/** A file: a picture as itself (a click: large), anything else by its name (a click: in its folder). mark: over its corner. */
export function fileTile(id: string, page: HTMLElement, api: FlowPartsApi, f: Pick<FlowFile, "name" | "path" | "kind">): HTMLElement {
  const el = h("div", `flow-file ${f.kind === "image" ? "pic" : ""}`.trim());
  el.title = f.name;
  if (f.kind === "image") {
    const img = document.createElement("img");
    img.alt = f.name;
    img.draggable = false;
    img.addEventListener("error", () => { if (!img.dataset.whole) { img.dataset.whole = "1"; img.src = fileUrl(f.path); } });
    void api.chatThumb(f.path).catch(() => f.path).then((p) => { img.src = fileUrl(p); });
    img.addEventListener("click", (e) => { e.stopPropagation(); viewPicture(page, f.path); });
    el.append(img);
  } else {
    const b = h("button", "flow-doc");
    b.innerHTML = sign("file");
    b.append(h("span", "", f.name));
    b.title = t("flow.reveal", { file: f.name });
    b.addEventListener("click", (e) => { e.stopPropagation(); api.flowReveal(id, f.path); });
    el.append(b);
  }
  return el;
}
/** Where the tiles go; a few pictures stand large. */
export const filesBox = (files: FlowFile[], cls = "") => h("div", `flow-files ${cls}${files.length < 4 && files.every((f) => f.kind === "image") ? " few" : ""}`);
export function fileTiles(id: string, page: HTMLElement, api: FlowPartsApi, files: FlowFile[]): HTMLElement {
  const box = filesBox(files);
  box.append(...files.map((f) => fileTile(id, page, api, f)));
  return box;
}

/** What a parcel is to hold, before anything is given. */
export function holdsLine(p: FlowParcel): string {
  const c = p.content, many = ([lo, hi]: [number, number]) => (lo === hi ? `${lo}` : lo === 0 ? t("flow.upTo", { no: hi }) : `${lo}–${hi}`);
  return [...(c.text ? [t("flow.holdsText")] : []), ...(c.files ? [t(c.kind === "image" ? "flow.holdsImages" : "flow.holdsFiles", { many: many(c.files) })] : []),
    ...(c.pick ? [t("flow.holdsPick", { many: many(c.pick), of: c.of ?? "" })] : [])].join(", ") || t("flow.holdsNothing");
}

/** Everything given under one name in this run: the last round first, the earlier ones under it. */
export function givensView(id: string, page: HTMLElement, api: FlowPartsApi, s: FlowScheme, p: FlowParcel, givens: FlowGiven[]): HTMLElement {
  const box = h("div", "flow-givens"), all = givens.filter((g) => g.parcel === p.name).reverse();
  if (!all.length) box.append(h("div", "flow-none", t("flow.noneYet", { what: holdsLine(p) })));
  for (const g of all) {
    const q = s.squares.find((x) => x.id === g.from), one = h("div", "flow-given");
    one.append(h("div", "flow-by", [...(all.length > 1 ? [t("flow.round", { no: g.round })] : []), ...(q ? [q.who || t("chat.you")] : []), clock(g.at)].join(" · ")));
    if (g.text) one.append(h("div", "flow-text", g.text));
    if (g.files.length) one.append(fileTiles(id, page, api, g.files));
    if (!g.text && !g.files.length) one.append(h("div", "flow-none", t("flow.sign")));
    box.append(one);
  }
  return box;
}
