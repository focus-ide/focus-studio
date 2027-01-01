// The picture of a 3D model for its tile: taken once, by a page that is not seen (views/compare/models.js, "shot"), or by the live one on the way;
// Focus keeps it (main/result/modelThumbs.ts). One at a time: each page holds the graphics card while it is there.
import { cacheGet } from "./cache.js";
import { fileUrl } from "./pictureView.js";
import { h } from "./helpers.js";
import type { Thing } from "./things.js";

/** A file to be looked at and the words over its window; skins: the pictures of a model's surface that lie beside it. */
export interface Seen { path: string; label: string; skins?: string[] }
export interface ShotApi {
  /** The address of a page that shows one of these files at a time, models, a clip, a sound, a text; "": they cannot be shown so. */
  resultLook(id: string, list: Seen[]): Promise<string>;
  modelThumb(file: string, skins: string[], cut?: boolean): Promise<{ path: string; facts: { tris: number } } | undefined>;
  /** The picture's place, "": it was not kept. */
  modelThumbKeep(file: string, skins: string[], bytes: Uint8Array, facts: { tris: number }, cut?: boolean): Promise<string>;
}
export interface Shot { src: string; tris: number }
/** What the page that shows a file says (views/compare/view.js): it is seen; a click asks for it large; the settings are others; a key for the window around
 *  it; which one of its files stands there now; why one does not; the picture; pan: the hand that holds the middle button, where on the screen it is. */
export interface Told { ready?: true; tris?: number; open?: true; set?: Look; key?: string; stands?: number; failed?: string; at?: number; shot?: ArrayBuffer; pan?: { x: number; y: number } | null }

/** How a model is lit and what it stands before: the same in every place, as the user left it. look: how it is drawn, wire: its mesh over that, folded: what it is
 *  made of is folded; only of the large one. */
export interface Look { look?: string; wire?: boolean; folded?: boolean; bright?: number; tint?: number; ground?: number }
export const LOOK_KEY = "model.look";
export function lookNow(page: Element, large = false): Look {
  const kept = (cacheGet(LOOK_KEY) ?? {}) as Look, { look, wire, folded, ...light } = { ground: page.closest("[data-skin]")?.hasAttribute("data-light") ? 3 : 1, ...kept };
  return large ? { ...light, folded, ...(look ? { look, wire } : {}) } : light;
}

export const seenOf = (x: Pick<Thing, "main" | "skins">, label = x.main.name): Seen => ({ path: x.main.path, label, ...(x.skins.length ? { skins: x.skins.map((f) => f.path) } : {}) });
/** A page with files in it, told how it is to show them. */
export function lookPage(url: string, how: Record<string, unknown>, hear: (x: Told) => void): { el: HTMLIFrameElement; say(x: unknown): void; close(): void } {
  const el = document.createElement("iframe"), on = (e: MessageEvent) => { if (e.source === el.contentWindow && e.data?.focusLook) hear(e.data.focusLook as Told); };
  el.setAttribute("sandbox", "allow-scripts allow-same-origin");
  el.src = `${url}#${encodeURIComponent(JSON.stringify(how))}`;
  addEventListener("message", on);
  return { el, say: (x) => el.contentWindow?.postMessage({ focusLook: x }, "*"), close: () => { removeEventListener("message", on); el.remove(); } };
}

const keyOf = (m: Seen) => [m.path, ...(m.skins ?? [])].join("|");
interface Job { id: string; api: ShotApi; m: Seen; cut: boolean; done(x: Shot | undefined): void }
/** Only what goes on now: a model is asked for anew each time, the file under its name may be another one. */
const going = new Map<string, Promise<Shot | undefined>>(), jobs = new Map<string, Job>();
/** Those that had their picture, and when a page last could not show one: it is not tried again at once. */
const had = new Set<string>(), failed = new Map<string, number>();
let at = 0, busy = false;
/** A live page of the same model may give it first; a page that says nothing for so long is let go. */
const FIRST_MS = 900, MOST_MS = 60_000, AGAIN_MS = 20_000;

/** undefined: there is none, the file cannot be shown. cut: the model alone, turned so that it is seen best, cut out along its edge. */
export function modelShot(id: string, api: ShotApi, m: Seen, cut = false): Promise<Shot | undefined> {
  const key = (cut ? "cut|" : "") + keyOf(m);
  let x = going.get(key);
  if (!x) {
    x = api.modelThumb(m.path, m.skins ?? [], cut).catch(() => undefined).then((has) => (has ? { src: fileUrl(has.path), tris: has.facts.tris } : Date.now() - (failed.get(key) ?? 0) < AGAIN_MS ? undefined : new Promise<Shot | undefined>((done) => {
      jobs.set(key, { id, api, m, cut, done });
      if (!busy) { clearTimeout(at); at = window.setTimeout(() => void next(), FIRST_MS); }
    })));
    going.set(key, x);
    void x.then((s) => { going.delete(key); if (s) had.add(key); });
  }
  return x;
}
/** A page that is about to show it is asked for its picture too. */
export const shotWanted = (m: Seen) => jobs.has(keyOf(m)) || !(had.has(keyOf(m)) || going.has(keyOf(m)));
/** The picture came from a page; without one there is none. */
export async function gaveShot(api: ShotApi, m: Seen, { shot, tris = 0 }: Told, cut = false) {
  const key = (cut ? "cut|" : "") + keyOf(m), job = jobs.get(key), kept = shot && await api.modelThumbKeep(m.path, m.skins ?? [], new Uint8Array(shot), { tris }, cut).catch(() => "");
  const x = shot && { src: kept ? fileUrl(kept) : URL.createObjectURL(new Blob([shot], { type: "image/webp" })), tris };
  jobs.delete(key);
  if (x) { had.add(key); failed.delete(key); } else failed.set(key, Date.now());
  job?.done(x || undefined);
}
async function next() {
  const [key, job] = jobs.entries().next().value ?? [];
  if (!key || !job) return;
  busy = true;
  const url = await job.api.resultLook(job.id, [job.m]).catch(() => "");
  if (jobs.has(key)) {
    const told = !url ? {} : await new Promise<Told>((ok) => {
      const hidden = h("div", "model-unseen"), p = lookPage(url, { as: job.cut ? "cut" : "shot" }, (x) => { if (x.shot || x.failed) end(x); }), late = window.setTimeout(() => end({}), MOST_MS);
      const end = (x: Told) => { clearTimeout(late); p.close(); hidden.remove(); ok(x); };
      hidden.append(p.el);
      document.body.append(hidden);
    });
    if (jobs.has(key)) await gaveShot(job.api, job.m, told, job.cut);
  }
  busy = false;
  void next();
}
