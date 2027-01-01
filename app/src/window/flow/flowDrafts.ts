// What the user has written at the steps of a workflow and not sent yet: words, files beside them, remarks put on pictures, what they chose. It is kept as the draft of the chat is, by the folder of the tab, until it is given; a tab closed
// and opened again, or Focus started anew, has it.
import type { AttachedFile } from "../attached.js";
import { cacheGet, cachePut } from "../cache.js";
import type { Remark } from "../remarks.js";

/** picked: the numbers chosen, by the parcel they are chosen from; added: files for a parcel that holds files; notes: what is written under a picture, by its name. */
export interface Draft { text?: string; notes?: Record<string, Pick<Draft, "text" | "files">>; files?: AttachedFile[]; remarks?: Remark[]; picked?: Record<string, number[]>; added?: AddedFile[] }
export interface AddedFile { path: string; name: string; image?: boolean }
/** Those of so many steps; the oldest goes first: by then its run is long over. */
const MOST = 400;

export class Drafts {
  private readonly key: string;
  private readonly all: Map<string, Draft>;
  constructor(home: string) {
    this.key = `flow.drafts.${home.toLowerCase()}`;
    this.all = new Map(Object.entries((cacheGet(this.key) as Record<string, Draft> | undefined) ?? {}));
  }
  get(step: string): Draft | undefined { return this.all.get(step); }
  has(step: string): boolean { return this.all.has(step); }
  /** One whose name begins so. */
  some(begins: string): boolean { return [...this.all.keys()].some((k) => k.startsWith(begins)); }
  /** An empty one goes. */
  set(step: string, d: Draft = {}) {
    const has = !!d.text?.trim() || Object.values(d.notes ?? {}).some((x) => !!x.text?.trim() || !!x.files?.length) || !!d.files?.length || !!d.added?.length || Object.values(d.picked ?? {}).some((l) => l.length);
    if (!has && !this.all.has(step)) return;
    this.all.delete(step);
    if (has) this.all.set(step, d);
    for (const k of [...this.all.keys()].slice(0, -MOST)) this.all.delete(k);
    cachePut(this.key, Object.fromEntries(this.all), 0);
  }
}
