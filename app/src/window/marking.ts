// "Frame to chat" wherever something is looked at: the result, a model, pictures, a clip, a text. The key held (Settings -> Shortcuts) lays a cover over it, a
// click there or a rectangle is the first mark; the camera button does without. Where the remark goes: remarks.ts. What lies over the page is marked alone.
import { FrameToChat, type MarkApi } from "./frameToChat.js";
import { GrabCover, type Mark } from "./grabCover.js";
import { h, named } from "./helpers.js";
import { t } from "./i18n.js";
import type { Seen } from "./modelShots.js";
import { type About, type Desk, deskOf } from "./remarks.js";
import type { GrabKey } from "../tabTypes.js";

/** Of a tab: its chat, its squares that wait. */
export interface MarkHost { id: string; api: MarkApi & { grabKeyGet(): Promise<GrabKey>; resultGrab(rect: { x: number; y: number; width: number; height: number }): Promise<{ width: number; height: number; bgra: Uint8Array } | undefined> }; desks(): Desk[] }
/** box: what the cover lies over; rect: what of it goes when nothing else is chosen; over: it lies over the page; can: there is something to be seen now;
 *  still: it is about to be taken; only: what "this alone" is called. */
export interface MarkPlace { box: HTMLElement; about(): About; rect?(): DOMRect; over?: true; can?(): boolean; still?(): void; only?: string }

const hosts = new WeakMap<HTMLElement, MarkHost>(), places = new WeakMap<HTMLElement, MarkPlace[]>(), seen = new WeakMap<HTMLElement, Seen[]>();
let covers: GrabCover[] = [];
export const setMarkHost = (page: HTMLElement, host: MarkHost) => { hosts.set(page, host); };
/** What the Workflow frame opened in the Result frame, by the words over the windows. */
export const setSeen = (page: HTMLElement, list: Seen[]) => { seen.set(page, list); };
export function seenAs(page: HTMLElement, labels: string[] | undefined): About | undefined {
  const l = seen.get(page);
  return l && labels && l.map((x) => x.label).join("\n") === labels.join("\n") ? { what: l.map((x) => x.label).join(" · "), paths: l.map((x) => x.path) } : undefined;
}

/** Something that can be marked is there; answers with what takes it away. */
export function markPlace(page: HTMLElement, x: MarkPlace): () => void {
  places.set(page, [...(places.get(page) ?? []), x]);
  return () => { places.set(page, (places.get(page) ?? []).filter((y) => y !== x)); };
}
/** The key goes down over the tab in front, or is let go (none). */
export function holdMarks(page?: HTMLElement) {
  for (const c of covers) c.release();
  covers = [];
  const host = page && hosts.get(page);
  if (!host || page.querySelector(".mark-window") || document.querySelector(".dlg-back")) return;
  const all = (places.get(page) ?? []).filter((x) => x.box.isConnected && (x.can?.() ?? true)), top = all.filter((x) => x.over).at(-1);
  // (one that nobody sees gets no cover: it would have no size)
  for (const x of top ? [top] : all) if (x.box.offsetWidth) covers.push(new GrabCover(x.box, () => { x.still?.(); return grabWindow(host.api); }, (full, first) => open(page, host, x, full, first)));
}
/** By the button: no mark yet. */
export async function markNow(page: HTMLElement, x: MarkPlace) {
  const host = hosts.get(page);
  if (!host || !(x.can?.() ?? true)) return;
  x.still?.();
  const full = await grabWindow(host.api);
  if (full && x.box.isConnected) open(page, host, x, full);
}
function open(page: HTMLElement, host: MarkHost, x: MarkPlace, full: HTMLCanvasElement, first?: Mark) {
  const all = x.box.getBoundingClientRect(), part = x.rect?.() ?? all, out = first && (first.x < part.left || first.y < part.top || first.x + first.w > part.right || first.y + first.h > part.bottom);
  new FrameToChat(full, out ? all : part, page, host, x.about(), x.only ?? t("mark.grabThis"), first).open();
}

/** For the head of what lies over the page: the camera, and how many remarks lie in the square already. now: they are counted anew. */
export function markTools(page: HTMLElement, x: MarkPlace): { els: HTMLElement[]; now(): void; off(): void } {
  const b = named(h("button", "pics-mark"), t("mark.tip")), n = h("span", "pics-remarks"), off = markPlace(page, x);
  b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.500 7.500h3l1.700-2.500h5.600l1.700 2.500h3A1.500 1.500 0 0 1 21 9v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18V9a1.500 1.500 0 0 1 1.500-1.500z"/><circle cx="12" cy="13" r="3.600"/></svg>';
  b.addEventListener("click", (e) => { e.stopPropagation(); void markNow(page, x); });
  b.addEventListener("pointerenter", () => void hosts.get(page)?.api.grabKeyGet().then((k) => { b.title = t("mark.tip") + (k === "off" ? "" : `\n${t("mark.key", { key: k === "ctrl" ? "Ctrl" : "Alt" })}`); }));
  const now = () => { const d = deskOf(hosts.get(page)?.desks() ?? [], x.about().paths); n.textContent = d?.count ? t("mark.count", { n: d.count }) : ""; n.title = d?.count ? t("mark.countTip", { name: d.name }) : ""; };
  page.addEventListener("remark", now);
  b.hidden = !hosts.has(page);
  now();
  return { els: [n, b], now, off: () => { off(); page.removeEventListener("remark", now); } };
}

/** The whole window as a picture. */
export async function grabWindow(api: MarkHost["api"]): Promise<HTMLCanvasElement | undefined> {
  const got = await api.resultGrab({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }).catch(() => undefined);
  if (!got) return undefined;
  const full = document.createElement("canvas"), px = new Uint32Array(got.bgra.slice().buffer);
  full.width = got.width;
  full.height = got.height;
  for (let i = 0; i < px.length; i++) { const v = px[i]; px[i] = 0xff000000 | (v & 0xff00) | ((v >>> 16) & 0xff) | ((v & 0xff) << 16); } // to RGBA, opaque
  full.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), got.width, got.height), 0, 0);
  return full;
}
