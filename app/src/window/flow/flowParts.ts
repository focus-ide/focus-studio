// The small parts of the Workflow frame: a parcel's name in its colour, its files as pictures and tiles, what a given parcel holds.
import type { FlowFile, FlowGiven, FlowParcel, FlowScheme } from "../../flowTypes.js";
import { h, named } from "../helpers.js";
import { t } from "../i18n.js";
import { clock } from "../members.js";
import { type PicPack, roundOf, turns, viewPictures } from "../pictureDrum.js";
import { fileUrl } from "../pictureView.js";

export interface FlowPartsApi {
  chatThumb(file: string): Promise<string>;
  /** A file of the tab shown in its folder. */
  flowReveal(id: string, file: string): void;
  /** Files side by side in the Result frame: "" or why not. */
  resultWindows(id: string, list: Seen[]): Promise<string>;
  /** The address of a page that shows one file, a model, a clip, a sound, a text; "": it cannot be shown so. */
  resultLook(id: string, file: string): Promise<string>;
}
/** A file to be looked at and the words over its window. */
export interface Seen { path: string; label: string }

const ICONS = {
  text: '<path d="M4 6h16M4 12h16M4 18h9"/>',
  file: '<path d="M13.5 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8.5z"/><path d="M13.5 3v5.5H19"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="M4 17.5l4.5-4 3.5 3 3.5-3.5 4.5 4"/>',
  model: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>',
  folder: '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  pick: '<path d="M4.5 12.5l5 5L19.5 7"/>',
  chat: '<path d="M4 4.5h11.500a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9.500L6 16.500v-3H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z"/><path d="M20 9.500a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2v2.500l-3-2.500h-5"/>',
  clip: '<path d="M20 11.3 12.2 19a5 5 0 0 1-7.1-7.1l8.4-8.3a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.3a1.7 1.7 0 0 1-2.4-2.4l7.6-7.5"/>',
  fold: '<path d="M6 9.5l6 6 6-6"/>',
  up: '<path d="M12 19V5.500M6 11.200l6-6 6 6"/>',
  flag: '<path d="M5.5 21V4.5M5.5 4.5h12l-2.5 4 2.5 4h-12"/>',
};
export const sign = (k: keyof typeof ICONS) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
/** Focus's own mark: it does the squares that need no AI. */
export function focusMark(): HTMLImageElement {
  const img = document.createElement("img");
  Object.assign(img, { className: "llm", src: "icon.png", alt: "Focus", title: "Focus", draggable: false, decoding: "sync" });
  return img;
}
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

/** Files opened in the Result frame, one beside another; what cannot be shown there is shown in its folder. */
export function see(id: string, page: HTMLElement, api: FlowPartsApi, list: Seen[]) {
  void api.resultWindows(id, list).catch(() => "?").then((why) => { if (why) api.flowReveal(id, list[0].path); else page.dispatchEvent(new CustomEvent("show-result")); });
}
const MOST_SEEN = 9;
/** Buttons under what was given: all its files side by side; the same files by the rounds. */
export function seeRow(id: string, page: HTMLElement, api: FlowPartsApi, g: FlowGiven, givens: FlowGiven[]): HTMLElement | undefined {
  const row = h("div", "flow-see"), rounds = givens.filter((x) => x.parcel === g.parcel && x.from === g.from && x.no <= g.no && x.files.length);
  const add = (key: string, list: Seen[]) => {
    const b = h("button", "", t(`flow.${key}`));
    b.title = t(`flow.${key}Tip`);
    b.addEventListener("click", (e) => { e.stopPropagation(); see(id, page, api, list.slice(0, MOST_SEEN)); });
    row.append(b);
  };
  if (g.files.length > 1) add("side", g.files.map((f, i) => ({ path: f.path, label: f.kind === "image" ? `${g.parcel} ${i + 1}` : f.name })));
  const of = (x: FlowGiven, i: number): Seen[] => (x.files[i] ? [{ path: x.files[i].path, label: `${g.files.length > 1 ? `${g.parcel} ${i + 1}` : g.parcel}, ${t("flow.round", { no: x.round })}` }] : []);
  // one file: every round of it; several: each beside itself of the round before
  if (rounds.length > 1) add("byRounds", g.files.length === 1 ? rounds.slice(-MOST_SEEN).flatMap((x) => of(x, 0)) : g.files.flatMap((_f, i) => rounds.slice(-2).flatMap((x) => of(x, i))));
  return row.childElementCount ? row : undefined;
}

/** The pictures of a parcel to be looked at one after another, through all the rounds it was given in. */
export function packOf(s: FlowScheme, g: FlowGiven, givens: FlowGiven[]): PicPack {
  const same = givens.filter((x) => x.parcel === g.parcel && x.from === g.from), rounds = same.includes(g) ? same : [g];
  return { title: g.parcel, round: g.round, rounds: rounds.map((x) => roundOf(x.files, x.round, x.text, x.fresh)), ...(s.parcels.find((p) => p.name === g.parcel)?.content.series ? { series: true } : {}) };
}
/** A file: a picture as itself (a click: large, with those of its pack at its sides), a video by its first frame, anything else by its name (a click: in the Result frame). */
export function fileTile(id: string, page: HTMLElement, api: FlowPartsApi, f: Pick<FlowFile, "name" | "path" | "kind">, pack: PicPack = { rounds: [roundOf([f])] }): HTMLElement {
  const look = () => viewPictures(page, pack, f.path, (p) => api.chatThumb(p));
  const el = h("div", `flow-file ${f.kind === "image" ? "pic" : ""}`.trim());
  el.title = f.name;
  if (f.kind === "image") {
    const img = document.createElement("img");
    img.alt = f.name;
    img.draggable = false;
    img.addEventListener("error", () => { if (!img.dataset.whole) { img.dataset.whole = "1"; img.src = fileUrl(f.path); } });
    void api.chatThumb(f.path).catch(() => f.path).then((p) => { img.src = fileUrl(p); });
    img.addEventListener("click", (e) => { e.stopPropagation(); look(); });
    el.append(img);
  } else {
    const b = h("button", "flow-doc"), dir = named(h("button", "flow-dir"), t("flow.reveal", { file: f.name }));
    if (f.kind === "video") {
      const v = document.createElement("video");
      Object.assign(v, { src: fileUrl(f.path), preload: "metadata", muted: true });
      el.classList.add("pic");
      b.append(v);
    } else b.innerHTML = sign("file");
    b.append(h("span", "", f.name));
    b.title = t("flow.see", { file: f.name });
    b.addEventListener("click", (e) => { e.stopPropagation(); if (f.kind === "video" && turns(pack)) look(); else see(id, page, api, [{ path: f.path, label: f.name }]); });
    dir.innerHTML = sign("folder");
    dir.addEventListener("click", (e) => { e.stopPropagation(); api.flowReveal(id, f.path); });
    el.append(b, dir);
  }
  return el;
}
/** Where the tiles go; a few pictures stand large. */
export const filesBox = (files: FlowFile[], cls = "") => h("div", `flow-files ${cls}${files.length < 4 && files.every((f) => f.kind === "image") ? " few" : ""}`);
export function fileTiles(id: string, page: HTMLElement, api: FlowPartsApi, files: FlowFile[], fresh?: number[], pack: PicPack = { rounds: [roundOf(files)] }): HTMLElement {
  const box = filesBox(files);
  box.append(...files.map((f, i) => { const el = fileTile(id, page, api, f, pack); if (fresh?.includes(i + 1)) el.append(h("i", "flow-new", t("flow.new"))); return el; }));
  return box;
}

/** What a parcel is to hold, before anything is given. */
export function holdsLine(p: FlowParcel): string {
  const c = p.content, many = ([lo, hi]: [number, number]) => (lo === hi ? `${lo}` : lo === 0 ? t("flow.upTo", { no: hi }) : `${lo}–${hi}`);
  return [...(c.text ? [t("flow.holdsText")] : []), ...(c.files ? [t(c.kind === "image" ? "flow.holdsImages" : "flow.holdsFiles", { many: many(c.files) })] : []),
    ...(c.pick ? [t("flow.holdsPick", { many: many(c.pick), of: c.of ?? "" })] : [])].join(", ") || t("flow.holdsNothing");
}

/** Everything given under one name in this run: the last round first, the earlier ones under it. */
export function givensView(id: string, page: HTMLElement, api: FlowPartsApi, s: FlowScheme, p: FlowParcel, givens: FlowGiven[], over = true): HTMLElement {
  const box = h("div", "flow-givens"), all = givens.filter((g) => g.parcel === p.name).reverse();
  if (!all.length) box.append(h("div", "flow-none", t("flow.noneYet", { what: holdsLine(p) })));
  for (const g of all) {
    const q = s.squares.find((x) => x.id === g.from), one = h("div", "flow-given");
    one.append(h("div", "flow-by", [...(all.length > 1 ? [t("flow.round", { no: g.round })] : []), ...(q ? [q.team?.join(" + ") || (q.code ? "Focus" : q.each ? q.what : q.who) || t("chat.you")] : []), clock(g.at)].join(" · ")));
    if (p.content.hidden && !over) { one.append(h("div", "flow-none", t("flow.hidden"))); box.append(one); continue; }
    if (g.text) one.append(h("div", "flow-text", g.text));
    if (g.along?.length) one.append(fileTiles(id, page, api, g.along));
    if (g.files.length) one.append(fileTiles(id, page, api, g.files, g.fresh, packOf(s, g, givens)), ...[seeRow(id, page, api, g, givens)].filter((x) => !!x));
    if (!g.text && !g.files.length && !g.along?.length) one.append(h("div", "flow-none", t("flow.sign")));
    box.append(one);
  }
  return box;
}
