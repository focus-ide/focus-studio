// The small parts of the Workflow frame: a parcel's name in its colour, its files as pictures and tiles, what a given parcel holds.
import type { FlowCall, FlowFile, FlowGiven, FlowParcel, FlowScheme } from "../../flowTypes.js";
import { h, named } from "../helpers.js";
import { refsRead } from "../boardRefs.js";
import { t } from "../i18n.js";
import { lookOver, type LookRound } from "../lookOver.js";
import { setSeen } from "../marking.js";
import { clock } from "../members.js";
import { modelShot, type Seen, seenOf, type ShotApi } from "../modelShots.js";
import { type PicPack, roundOf, viewPictures } from "../pictureDrum.js";
import { fileUrl } from "../pictureView.js";
import { extOf, sameThing, skinsIn, type Thing, thingsIn, turned } from "../things.js";
import { judgedAt } from "./flowOutcome.js";

export type { Seen } from "../modelShots.js";
export interface FlowPartsApi extends ShotApi {
  chatThumb(file: string): Promise<string>;
  /** The first lines of a text of the tab, none of anything else. */
  flowLines(id: string, file: string): Promise<string[]>;
  /** A file of the tab shown in its folder. */
  flowReveal(id: string, file: string): void;
  /** Files side by side in the Result frame: "" or why not. */
  resultWindows(id: string, list: Seen[]): Promise<string>;
}
/** What a tile belongs to: the pictures given with it, and the models of all the rounds. */
export interface FlowPack extends PicPack { looks?: LookRound[] }

const ICONS = {
  text: '<path d="M4 6h16M4 12h16M4 18h9"/>',
  file: '<path d="M13.5 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8.5z"/><path d="M13.5 3v5.5H19"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="M4 17.5l4.5-4 3.5 3 3.5-3.5 4.5 4"/>',
  model: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>',
  folder: '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  pick: '<path d="M4.5 12.5l5 5L19.5 7"/>',
  chat: '<path d="M4 4.5h11.500a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9.500L6 16.500v-3H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z"/><path d="M20 9.500a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2v2.500l-3-2.500h-5"/>',
  clip: '<path d="M20 11.3 12.2 19a5 5 0 0 1-7.1-7.1l8.4-8.3a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.3a1.7 1.7 0 0 1-2.4-2.4l7.6-7.5"/>',
  program: '<path d="M5 7l5 5-5 5M13 17h6"/>',
  join: '<path d="M6 4v4.500c0 2 1.500 3 3 3.500l3 1.500 3-1.500c1.500-.5 3-1.500 3-3.500V4M12 13.500V20"/>',
  each: '<path d="M12 3.500l8 4-8 4-8-4zM4 12l8 4 8-4M4 16.500l8 4 8-4"/>',
  fold: '<path d="M6 9.5l6 6 6-6"/>',
  up: '<path d="M12 19V5.500M6 11.200l6-6 6 6"/>',
  lock: '<rect x="5.500" y="10.500" width="13" height="9.500" rx="2"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>',
  case: '<path d="M4 7.500A1.500 1.500 0 0 1 5.500 6H9l2 2.500h7.500A1.500 1.500 0 0 1 20 10v8a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18z"/><path d="M8 12.500h8M8 15.700h5"/>',
  micro: '<path d="M12 6.500C10 5 7 4.500 3.500 5v13c3.500-.5 6.500 0 8.500 1.500 2-1.500 5-2 8.500-1.500V5c-3.500-.5-6.500 0-8.500 1.500zM12 6.500v13"/>',
  go: '<path d="M5 12h13M12.500 6.500L18 12l-5.500 5.500"/>',
  expert: '<path d="M9.500 18.500h5M10.500 21h3M12 3a6 6 0 0 0-3.600 10.800c.7.600 1.100 1.300 1.100 2.200h5c0-.900.400-1.600 1.100-2.200A6 6 0 0 0 12 3z"/>',
  hand: '<path d="M8 12.500V6a1.500 1.500 0 0 1 3 0v5M11 11V4.500a1.500 1.500 0 0 1 3 0V11M14 11V6a1.500 1.500 0 0 1 3 0v8c0 3.900-2.300 6.500-5.800 6.500-2.700 0-4-1.200-5.300-3.400L4 14.200c-.5-.9-.2-1.800.5-2.200.8-.4 1.600-.2 2.200.6L8 14.300"/>',
  flag: '<path d="M5.5 21V4.5M5.5 4.5h12l-2.5 4 2.5 4h-12"/>',
};
export const sign = (k: keyof typeof ICONS) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
/** Focus's own mark: it does the squares that need no AI. */
export function focusMark(): HTMLImageElement {
  const img = document.createElement("img");
  Object.assign(img, { className: "llm", src: "icon.png", alt: "Focus", title: "Focus", draggable: false, decoding: "sync" });
  return img;
}

/** The parcels' colours by what they hold: the input, files, words, a mere sign or a choice (styles/flow.css .pk-*). Several of one sort
 *  take the shades of it in turn. */
export function parcelColors(s: FlowScheme): Map<string, string> {
  const seen: Record<string, number> = {};
  return new Map(s.parcels.map((p) => {
    const c = p.content, sort = p.name === s.input ? "in" : c.pick || (!c.files && !c.text) ? "ok" : c.files ? "file" : "text", n = seen[sort] = (seen[sort] ?? 0) + 1;
    return [p.name, sort === "in" ? "pk-in" : `pk-${sort}${(n - 1) % 3}`];
  }));
}
/** More rounds than that are told by a number. */
const DOTS = 6;
/** A parcel's name with the colour of the one who gives it; a click tells what is in it. rounds: so many of how many have gone. */
export function parcelChip(p: FlowParcel, open: (at: HTMLElement) => void, rounds?: { gone: number; of: number }): HTMLButtonElement {
  const b = h("button", "flow-par") as HTMLButtonElement;
  b.append(h("i", ""), h("span", "", p.name));
  if (rounds) { const d = h("span", "flow-dots"); d.append(...(rounds.of > DOTS ? [`${rounds.gone}/${rounds.of}`] : Array.from({ length: rounds.of }, (_, i) => h("i", i < rounds.gone ? "gone" : "")))); b.append(d); }
  b.addEventListener("click", (e) => { e.stopPropagation(); open(b); });
  return b;
}

/** Files opened in the Result frame, one beside another; what cannot be shown there is shown in its folder. */
export function see(id: string, page: HTMLElement, api: FlowPartsApi, list: Seen[]) {
  setSeen(page, list);
  void api.resultWindows(id, list).catch(() => "?").then((why) => { if (why) api.flowReveal(id, list[0].path); else page.dispatchEvent(new CustomEvent("show-result")); });
}
const MOST_SEEN = 9;
/** Buttons under what was given: all its things side by side; the same ones by the rounds. */
export function seeRow(id: string, page: HTMLElement, api: FlowPartsApi, g: FlowGiven, givens: FlowGiven[]): HTMLElement | undefined {
  const things = new Map<FlowGiven, Thing<FlowFile>[]>(), all = (x: FlowGiven) => { let l = things.get(x); if (!l) things.set(x, l = thingsIn(x.files)); return l; }, mine = all(g);
  const row = h("div", "flow-see"), rounds = givens.filter((x) => x.parcel === g.parcel && x.from === g.from && x.no <= g.no && x.files.length);
  const add = (key: string, list: Seen[]) => {
    const b = h("button", "", t(`flow.${key}`));
    b.title = t(`flow.${key}Tip`);
    b.addEventListener("click", (e) => { e.stopPropagation(); see(id, page, api, list.slice(0, MOST_SEEN)); });
    row.append(b);
  };
  if (mine.length > 1) add("side", mine.map((x, i) => seenOf(x, x.main.kind === "image" ? `${g.parcel} ${i + 1}` : x.main.name)));
  const of = (x: FlowGiven, i: number): Seen[] => {
    const y = mine[i].model ? sameThing(mine[i], mine, all(x)) : all(x)[i];
    return y ? [seenOf(y, `${mine.length > 1 ? `${g.parcel} ${i + 1}` : g.parcel}, ${t("flow.round", { no: x.round })}`)] : [];
  };
  // one thing: every round of it; several: each beside itself of the round before
  if (rounds.length > 1) add("byRounds", mine.length === 1 ? rounds.slice(-MOST_SEEN).flatMap((x) => of(x, 0)) : mine.flatMap((_x, i) => rounds.slice(-2).flatMap((x) => of(x, i))));
  return row.childElementCount ? row : undefined;
}

/** The pictures of a parcel to be looked at one after another, through all the rounds it was given in, and its models; the pictures of a model's surface are the model's. */
export function packOf(s: FlowScheme, g: FlowGiven, givens: FlowGiven[]): FlowPack {
  const same = givens.filter((x) => x.parcel === g.parcel && x.from === g.from), rounds = same.includes(g) ? same : [g];
  return { title: g.parcel, given: true, round: g.round, rounds: rounds.map((x) => picturesOf(x.files, x.round, x.text, x.fresh)), looks: rounds.map((x) => ({ no: x.round, things: thingsIn(x.files) })), ...(s.parcels.find((p) => p.name === g.parcel)?.content.series ? { series: true } : {}) };
}
function picturesOf(files: FlowFile[], no = 1, text?: string, fresh?: number[]) {
  const r = roundOf(files, no, text, fresh), skins = skinsIn(files);
  return skins.size ? { ...r, pics: r.pics.filter((p) => !skins.has(p.path)) } : r;
}
/** A thing large over the page: a picture or a clip among those of its pack, a model with its rounds, a sound, a text; what cannot be shown so is shown in its folder, a web page opens in the Result frame. */
export function openThing(id: string, page: HTMLElement, api: FlowPartsApi, x: Thing, pack?: FlowPack) {
  const f = x.main;
  if (f.kind === "image" || f.kind === "video") { viewPictures(page, pack?.rounds.some((r) => r.pics.some((p) => p.path === f.path)) ? pack : { rounds: [roundOf([f])] }, f.path, (p) => api.chatThumb(p)); return; }
  if (/^html?$/.test(extOf(f.name))) { see(id, page, api, [seenOf(x)]); return; }
  void lookOver(page, id, api, { title: pack?.title ?? x.name, rounds: pack?.looks ?? [], round: pack?.round, ...(pack?.given ? { given: true } : {}) }, x, () => api.flowReveal(id, f.path));
}
/** The pictures of a model's surface, one after another. */
export const openSkins = (page: HTMLElement, api: FlowPartsApi, x: Thing, at = 0) => viewPictures(page, { title: t("flow.skins"), series: true, rounds: [roundOf(x.skins)] }, x.skins[at].path, (p) => api.chatThumb(p));
/** A picture that shows a thing: a small copy of it, of a model as it looks; undefined: it has none. */
export function thingPicture(id: string, api: FlowPartsApi, x: Thing): HTMLImageElement | undefined {
  if (x.main.kind !== "image" && !x.model) return undefined;
  const img = document.createElement("img");
  Object.assign(img, { alt: x.main.name, draggable: false });
  if (x.model) void modelShot(id, api, seenOf(x)).then((p) => { if (p) img.src = p.src; else img.replaceWith(Object.assign(h("i", "flow-nopic"), { innerHTML: sign("model") })); });
  else void api.chatThumb(x.main.path).catch(() => x.main.path).then((p) => { img.src = fileUrl(p); });
  return img;
}
const iconButton = (cls: string, icon: keyof typeof ICONS, tip: string, go: () => void) => { const b = named(h("button", cls), tip); b.innerHTML = sign(icon); b.addEventListener("click", (e) => { e.stopPropagation(); go(); }); return b; };
/** A model with all that belongs to it: as it looks, its name and its formats under it. A click: large, to be turned. */
function modelTile(id: string, page: HTMLElement, api: FlowPartsApi, x: Thing, pack?: FlowPack): HTMLElement {
  const el = h("div", `flow-file ${x.model ? "pic model" : ""}`.trim()), b = h("button", "flow-doc"), pic = thingPicture(id, api, x);
  el.title = x.files.map((f) => f.name).join("\n");
  if (pic) b.append(pic); else b.innerHTML = sign("model");
  b.append(h("span", "", `${x.name} · ${x.formats.map((f) => extOf(f.name).toUpperCase()).join(" ")}`));
  b.title = t("flow.see", { file: x.name });
  b.addEventListener("click", (e) => { e.stopPropagation(); openThing(id, page, api, x, pack); });
  el.append(b, iconButton("flow-dir", "folder", t("flow.reveal", { file: x.main.name }), () => api.flowReveal(id, x.main.path)), ...(x.skins.length ? [iconButton("flow-dir second", "image", t("flow.skins"), () => openSkins(page, api, x))] : []));
  return el;
}
/** A file: a picture as itself (a click: large, with those of its pack at its sides), a video by its first frame, a model as it looks, anything else by its name. */
export function fileTile(id: string, page: HTMLElement, api: FlowPartsApi, f: Pick<FlowFile, "name" | "path" | "kind">, pack: FlowPack = { rounds: [roundOf([f])] }, whole = false): HTMLElement {
  if (f.kind === "model") return modelTile(id, page, api, thingsIn([f])[0], pack);
  const look = () => openThing(id, page, api, thingsIn([f])[0], pack);
  const el = h("div", `flow-file ${f.kind === "image" ? "pic" : ""}`.trim());
  el.title = f.name;
  if (f.kind === "image") {
    const img = document.createElement("img");
    img.alt = f.name;
    img.draggable = false;
    img.addEventListener("error", () => { if (!img.dataset.whole) { img.dataset.whole = "1"; img.src = fileUrl(f.path); } });
    if (whole) img.src = fileUrl(f.path); else void api.chatThumb(f.path).catch(() => f.path).then((p) => { img.src = fileUrl(p); });
    img.addEventListener("click", (e) => { e.stopPropagation(); look(); });
    el.append(img);
  } else {
    const b = h("button", "flow-doc");
    if (f.kind === "video") {
      const v = document.createElement("video");
      Object.assign(v, { src: fileUrl(f.path), preload: "metadata", muted: true });
      el.classList.add("pic");
      b.append(v);
    } else b.innerHTML = sign("file");
    b.append(h("span", "", f.name));
    b.title = t("flow.see", { file: f.name });
    b.addEventListener("click", (e) => { e.stopPropagation(); look(); });
    el.append(b, iconButton("flow-dir", "folder", t("flow.reveal", { file: f.name }), () => api.flowReveal(id, f.path)));
  }
  return el;
}
/** Where the tiles go; a few pictures stand large. */
export const filesBox = (files: Pick<FlowFile, "kind" | "name">[], cls = "") => h("div", `flow-files ${cls}${files.length < 4 && files.every((f) => f.kind === "image" || turned(f)) ? " few" : ""}`);
/** The things among files, a tile each. */
export function fileTiles(id: string, page: HTMLElement, api: FlowPartsApi, files: FlowFile[], fresh?: number[], pack: FlowPack = { rounds: [picturesOf(files)] }): HTMLElement {
  const all = thingsIn(files), box = filesBox(all.map((x) => x.main));
  box.append(...all.map((x) => { const el = x.main.kind === "model" ? modelTile(id, page, api, x, pack) : fileTile(id, page, api, x.main, pack); if (x.nos.some((n) => fresh?.includes(n))) el.append(h("i", "flow-new", t("flow.new"))); return el; }));
  return box;
}

/** A stretch of time in words. */
export const took = (ms: number) => { const m = Math.round(ms / 60_000); return m < 1 ? t("flow.lessMinute") : m < 60 ? t("time.min", { n: m }) : t("flow.hours", { h: Math.floor(m / 60), m: m % 60 }); };
/** What a parcel is to hold, before anything is given. */
export function holdsLine(p: FlowParcel): string {
  const c = p.content, many = ([lo, hi]: [number, number]) => (lo === hi ? `${lo}` : lo === 0 ? t("flow.upTo", { no: hi }) : `${lo}–${hi}`);
  return [...(c.text ? [t("flow.holdsText")] : []), ...(c.files ? [t(c.kind === "image" ? "flow.holdsImages" : "flow.holdsFiles", { many: many(c.files) })] : []),
    ...(c.pick ? [t("flow.holdsPick", { many: many(c.pick), of: c.of ?? "" })] : [])].join(", ") || t("flow.holdsNothing");
}

/** What a parcel without content of its own was decided on ("accepted", "it may go on"): the work that stood first in the step of whoever gave it, be it files or words; the user's words beside it change nothing. */
export function decidedOn(s: FlowScheme, p: FlowParcel, g: FlowGiven, givens: FlowGiven[], calls: FlowCall[]): FlowGiven | undefined {
  const q = s.squares.find((x) => x.id === g.from), c = calls.find((x) => x.id === g.call), user = !!q && !q.who && !q.team;
  if (!q || !c || g.files.length || (g.along?.length && !user) || (g.text && (!user || s.arrows.some((x) => x.from === g.from && x.parcel === p.name && x.back)))) return undefined;
  const judged = user ? undefined : judgedAt(s, { givens, calls }, c); // (the user's square shows the work itself, what comes to it may be the word of one who checked)
  if (judged) return judged;
  const had = [...c.shows, ...c.came.map((x) => x.given)].map((no) => givens.find((x) => x.no === no)).filter((x) => !!x && x !== g && !!(x.files.length || x.text));
  return had.find((x) => x!.from !== "start") ?? had[0];
}
/** Everything given under one name in this run: the last round first, the earlier ones under it. calls: the run's, over: it is. */
export function givensView(id: string, page: HTMLElement, api: FlowPartsApi, s: FlowScheme, p: FlowParcel, givens: FlowGiven[], calls: FlowCall[] = [], over = true): HTMLElement {
  const box = h("div", "flow-givens"), all = givens.filter((g) => g.parcel === p.name).reverse();
  if (!all.length) box.append(h("div", "flow-none", t("flow.noneYet", { what: holdsLine(p) })));
  for (const g of all) {
    const q = s.squares.find((x) => x.id === g.from), one = h("div", "flow-given");
    one.append(h("div", "flow-by", [...(all.length > 1 ? [t("flow.round", { no: g.round })] : []), ...(q ? [q.team?.join(" + ") || (q.code ? "Focus" : q.each ? q.what : q.expert ? t("flow.expert") : q.who) || t(g.term ? "flow.byTerm" : "chat.you")] : []), clock(g.at)].join(" · ")));
    if (p.content.hidden && !over) { one.append(h("div", "flow-none", t("flow.hidden"))); box.append(one); continue; }
    for (const x of g.unadvised ?? []) one.append(h("div", "flow-by flow-xnone", `${t("flow.xNoAdvice")}: ${x.why}`));
    if (g.absent) one.append(h("div", "flow-by flow-xnone", t("flow.absent", { who: g.absent.join(", ") })));
    if (g.text) one.append(h("div", "flow-text", refsRead(g.text)));
    if (g.along?.length) one.append(fileTiles(id, page, api, g.along));
    if (g.files.length) one.append(fileTiles(id, page, api, g.files, g.fresh, packOf(s, g, givens)), ...[seeRow(id, page, api, g, givens)].filter((x) => !!x));
    const on = decidedOn(s, p, g, givens, calls);
    if (on) {
      one.append(h("div", "flow-by", t("flow.decidedOn", { what: [on.parcel, ...(on.round > 1 ? [t("flow.round", { no: on.round })] : [])].join(" · ") })));
      if (s.parcels.find((x) => x.name === on.parcel)?.content.hidden && !over) one.append(h("div", "flow-none", t("flow.hidden")));
      else if (on.files.length) one.append(fileTiles(id, page, api, on.files, undefined, packOf(s, on, givens)), ...[seeRow(id, page, api, on, givens)].filter((x) => !!x));
      else one.append(h("div", "flow-text", on.text));
    }
    else if (!g.text && !g.files.length && !g.along?.length) one.append(h("div", "flow-none", t("flow.sign")));
    box.append(one);
  }
  return box;
}
