// The user's square of a scheme while it waits for them: first and large what they decide upon (flowOutcome.ts, mainAt), a model turned right here, or
// pictures with a line for a remark under each; what is done with one of them has its button under that very one, so no mark has to say what is meant. Right
// after it what they answer with: a field for words, files to add, one button per parcel it gives. All that was said and given besides stands below, folded. It is put together from the parcels alone, no scheme draws it.
import type { FlowCall, FlowCasePoint, FlowFile, FlowGiven, FlowPassed, FlowPut, FlowRun, FlowScheme, FlowSquare } from "../../flowTypes.js";
import { cacheGet, cachePut } from "../cache.js";
import { h, named, words } from "../helpers.js";
import { lang, t } from "../i18n.js";
import { ModelBox } from "../modelBox.js";
import { seenOf } from "../modelShots.js";
import type { PicPack } from "../pictureDrum.js";
import { type Remark, withLine } from "../remarks.js";
import { aiMark } from "../subs.js";
import { expertMark } from "./flowDiscs.js";
import { extOf, type Thing, thingsIn } from "../things.js";
import type { FlowApi } from "./flowApi.js";
import type { AddedFile, Draft } from "./flowDrafts.js";
import { FlowField } from "./flowField.js";
import { handAt } from "./flowHomes.js";
import { lastWords, mainAt, sameAgain, wordsOf } from "./flowOutcome.js";
import { RemarkList, type RemarkDeeds } from "./flowRemarks.js";
import { type BackDeeds, BackList } from "./flowWatch.js";
import { filesBox, fileTile, fileTiles, openSkins, openThing, packOf, seeRow, sign, thingPicture, took } from "./flowParts.js";

/** The rows the user has opened, by the square and the parcel: they are open the next time too. */
const ROWS = "flow.rows", MOST_ROWS = 200;
/** So long the buttons of a step that has just come into view take no click: it may be the second one of a hand that answered another. */
const CALM_MS = 700;
/** Small pictures in a folded row; the letters of a checker's word that are seen. */
const MINI = 4, WORD = 56;
/** Pictures side by side, by the width they have together: from so many points on so many. More open remarks than these are folded. */
const COLS = [[840, 3], [520, 2], [0, 1]], REMARKS = 3;

/** What the user may give here: the parcel, the words on its button; back: it returns the work. */
interface Out { name: string; content: FlowScheme["parcels"][number]["content"]; button?: string; back: boolean }

export class PersonSquare {
  readonly root = h("div", "flow-you");
  /** The numbers that are chosen, by the parcel they are chosen from: two buttons may choose from different ones. */
  private readonly picks = new Map<string, Set<number>>();
  private readonly added: AddedFile[] = [];
  private readonly tiles = new Map<AddedFile, HTMLElement>();
  /** Chooses these numbers instead of what was chosen, by the parcel they are of. */
  private readonly choose = new Map<string, (nos: number[]) => void>();
  private readonly field?: FlowField;
  private readonly note = h("div", "flow-why");
  private busy = false;
  private calm = 0;
  /** Of these parcels the only file is chosen by itself: that is no answer yet. */
  private readonly only = new Set<string>();
  /** It was given: nothing of it is kept as a draft any more. */
  private gone = false;
  private clock = 0;
  /** The remarks on the work that are open, right under it. */
  private open?: RemarkList;
  private readonly openAt = h("div", "flow-openat");
  /** The model that is turned here. */
  private box?: ModelBox;
  /** The pictures before the user, and what they answer with, in the room the last row of them leaves. */
  private sheet?: { el: HTMLElement; n: number; of: string };
  /** Pictures are marked: several are chosen together, or what is to be made again can be said in no words. */
  private ticks = false;
  /** Which are to be made again, in words, over the button that says so. */
  private goes?: HTMLElement;
  /** This one is taken though something is written here: asked once. */
  private sure = 0;
  private readonly ask = h("div", "flow-ask");
  private readonly seenWide = new ResizeObserver(() => { if (this.lie(this.sheet!.el.clientWidth)) this.onSize?.(); });
  /** What is written under a picture: its number, how it is called in what is sent, the line. */
  private readonly notes = new Map<string, { no: number; name: string; path: string; field: FlowField }>();
  /** Its height changed: the scheme is laid out anew. */
  onSize?: () => void;
  /** Something is being said here, or lies in the field of the way back, or not any more: neither is a part of the draft. */
  onBegun?: () => void;
  get begun(): boolean { return !!this.fieldOfBack?.written || [this.field, this.fieldOfBack, ...[...this.notes.values()].map((n) => n.field)].some((f) => f?.speaks); }

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: FlowApi,
    private readonly s: FlowScheme, private readonly r: FlowRun, private readonly q: FlowSquare, private call: FlowCall, was: Draft = {}, private readonly keep: (d?: Draft) => void = () => undefined) {
    this.rest();
    const ways = new Map<string, { button?: string; back: boolean }>();
    for (const a of s.arrows) if (a.from === q.id) {
      const has = ways.get(a.parcel);
      if (!has) ways.set(a.parcel, { button: a.button, back: !!a.back }); else { has.button ??= a.button; has.back &&= !!a.back || !!a.context; }
    }
    const outs: Out[] = [...ways].map(([name, w]) => ({ name, content: s.parcels.find((p) => p.name === name)!.content, ...w }));
    const given = (no: number) => r.givens.find((g) => g.no === no) ?? r.above?.find((g) => g.no === no);
    const seen = [...new Set([...call.shows, ...call.came.map((c) => c.given)])].map(given).filter((g): g is FlowGiven => !!g && (!!g.text || !!g.files.length || !!g.along?.length));
    // of what one gave again and again the last stands here, unless the scheme asks for all of it; the others are in the case
    const newest = seen.filter((g) => q.showsAll?.includes(g.parcel) || !seen.some((x) => x.no > g.no && x.from === g.from && x.parcel === g.parcel));

    const over = call.came.find((c) => c.over);
    if (over) this.root.append(h("div", "flow-over", t("flow.overYou", { no: over.over! })));
    const picks = outs.filter((o) => o.content.pick), froms = new Map<FlowGiven, number>(); // (what is chosen from, and so many at most)
    for (const { content: { of, pick } } of picks) {
      const from = seen.filter((g) => g.parcel === of).reduce<FlowGiven | undefined>((a, b) => (!a || b.no > a.no ? b : a), undefined) ?? r.givens.filter((g) => g.parcel === of).at(-1);
      if (from) froms.set(from, Math.max(pick![1], froms.get(from) ?? 0));
    }
    for (const [of, l] of Object.entries(was.picked ?? {})) this.picks.set(of, new Set(l));
    const outText = outs.some((o) => o.content.text), below: HTMLElement[] = [];
    const main = picks.length ? undefined : mainAt(s, r, q, call), last = main ? this.lastWords(main, seen) : undefined;
    const from = [...froms.keys()].find((g) => pictures(g)) ?? (main && pictures(main) ? main : undefined);
    const ones = from && froms.has(from) ? outs.filter(({ content: c }) => c.of === from.parcel && c.pick?.[1] === 1 && !c.revise) : [];
    this.ticks = !!from && picks.some((o) => o.content.of === from.parcel && !ones.includes(o) && (!o.content.revise || !outText));
    if (from) {
      this.root.append(...(from === main ? this.stale(main) : []), this.pictures(from, froms.get(from), ones, outText ? was.notes ?? {} : undefined), ...(last ? [last.el] : []));
      const others = [...froms.keys()].filter((g) => g !== from);
      for (const g of others) this.root.append(this.choice(g, froms.get(g)!, packOf(s, g, r.givens)));
      if (from.text || from.along?.length) below.push(this.row(`${from.parcel} text`, t("flow.wordsOn", { parcel: from.parcel }), firstLine(from.text), [], () => [...(from.text ? [h("div", "flow-text", from.text)] : []), ...(from.along?.length ? [fileTiles(id, page, api, from.along)] : [])]));
      below.push(...this.rows(newest.filter((g) => g !== from && !others.includes(g) && !last?.said.includes(g)), from), this.openAt);
    } else if (main) {
      this.root.append(...this.first(main), ...(last ? [last.el] : []), this.openAt);
      below.push(...this.rows(newest.filter((g) => g !== main && !last?.said.includes(g)), main));
    } else for (const g of [...[...froms.keys()].filter((x) => !newest.includes(x)), ...newest]) {
      const box = h("div", "flow-came");
      if (seen.length > 1 || froms.size > 1 || g.text) box.append(h("div", "flow-by", [g.parcel, ...(g.round > 1 ? [t("flow.round", { no: g.round })] : []), ...(call.old?.includes(g.no) ? [t("flow.earlier")] : [])].join(" · ")));
      if (g.text) box.append(h("div", "flow-text", g.text));
      if (g.along?.length) box.append(fileTiles(id, page, api, g.along));
      if (g.files.length) box.append(froms.has(g) ? this.choice(g, froms.get(g)!, packOf(s, g, r.givens)) : fileTiles(id, page, api, g.files, g.fresh, packOf(s, g, r.givens)), ...[seeRow(id, page, api, g, r.givens)].filter((x) => !!x));
      this.root.append(box);
    }

    if (!main && !from) this.root.append(this.openAt);
    const ask = this.ask;
    if (!from) this.root.append(ask);
    const text = outs.filter((o) => o.content.text), files = outs.filter((o) => o.content.files);
    if (text.length) {
      const one = text[0], f = this.field = new FlowField(api, page, 2, 220, (x) => this.say(x));
      f.restore(was);
      if (was.text) requestAnimationFrame(() => f.fit());
      this.remarks.push(...was.remarks ?? []);
      f.onSize = () => this.onSize?.();
      f.onChange = () => this.store();
      f.onSpeak = () => this.onBegun?.();
      f.input.placeholder = this.notes.size > 1 ? t("flow.textAll") : text.length === 1 && outs.length > 1 && one.button ? t("flow.textAny", { parcel: one.name }) : one.name;
      ask.append(...f.parts);
      // files dropped on the square go beside the words, unless one of its parcels holds files
      if (!files.length) {
        this.root.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
        this.root.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); void f.attached.add(Array.from(e.dataTransfer?.files ?? [])); });
      }
    }
    if (files.length) ask.append(this.attach(files[0].name, was.added));
    const row = h("div", "flow-gives");
    for (const o of outs) if (!ones.includes(o)) {
      const b = h("button", `flow-give ${o.back ? "back" : ""}`.trim(), o.button ?? o.name) as HTMLButtonElement;
      b.addEventListener("click", () => void this.give(o.name, o.content));
      // what takes files of the user's own comes once there are some; where nothing else can be given it stands there all the time
      if (o.content.files?.[0] && !o.content.text && outs.some((x) => !x.content.files)) this.withFiles.push(b);
      row.append(b);
    }
    this.adds();
    this.note.hidden = true;
    if (q.wait) ask.append(this.waits(q.wait, ways.get(q.wait.then)?.button ?? q.wait.then));
    if (q.lead) ask.append(this.leads(q.lead.ms, (parcel) => ways.get(parcel)?.button ?? parcel));
    if (!this.ticks && from && outs.some((o) => o.content.revise && o.content.of === from.parcel)) { ask.append(this.goes = h("div", "flow-goes")); this.tellGoes(); }
    ask.append(this.note, this.gives = row);
    this.root.append(...below);
  }
  private readonly gives: HTMLElement;
  /** The way back to an earlier part of the work: its button beside the others, the list under them. */
  private list?: BackList;
  back(passed: FlowPassed[], deeds: Omit<BackDeeds, "onSize">) {
    if (!this.list) {
      const own = this.field ? undefined : this.fieldOfBack = new FlowField(this.api, this.page, 2, 160, (x) => this.say(x)), b = h("button", "flow-give calm", t("flow.back")), box = h("div", "flow-backbox");
      if (own) { own.input.placeholder = t("flow.backText"); own.onSize = () => this.onSize?.(); own.onChange = own.onSpeak = () => this.onBegun?.(); box.append(...own.parts); }
      // all that lies at the square goes with it, as it does by any other button
      const f = this.field ?? own!, all = { input: f.input, take: async () => { const has = await this.taken(f); return has && { ...has, files: this.withAdded(has.files) }; }, clear: (sent: string[] = []) => this.sweep(f, sent) };
      const list = this.list = new BackList(all, { ...deeds, send: async (a) => { const why = await deeds.send(a); if (!why && !a.seek) { this.sweep(f, a.files.map((x) => x.path)); this.keep(); } return why; }, onSize: () => this.onSize?.() });
      box.append(list.root);
      box.hidden = true;
      b.setAttribute("aria-expanded", "false");
      b.addEventListener("click", () => { box.hidden = !box.hidden; b.classList.toggle("on", !box.hidden); b.setAttribute("aria-expanded", String(!box.hidden)); this.onSize?.(); if (!box.hidden) requestAnimationFrame(() => { own?.fit(); box.scrollIntoView({ block: "nearest", behavior: "smooth" }); }); });
      this.gives.append(b);
      this.ask.append(box);
    }
    this.list.set(passed);
  }
  private fieldOfBack?: FlowField;
  /** All that is written here, once what is being said is written down and the clips are ready: what stands under the pictures, each with its number, then what stands in the field. None: nothing came of what was said. */
  private async taken(f: FlowField): Promise<{ text: string; files: FlowPut[] } | undefined> {
    const has = await f.take(), under: string[] = [];
    if (!has) return undefined;
    for (const n of this.notes.values()) {
      const x = await n.field.take();
      if (!x) return undefined;
      if (x.text || x.files.length) under.push(`${n.name}: ${x.text || x.files.map((y) => y.path.split(/[\\/]/).at(-1)).join(", ")}`);
      has.files.push(...x.files);
    }
    return { text: [under.join("\n"), has.text].filter(Boolean).join("\n\n"), files: has.files };
  }
  private withAdded(files: FlowPut[]): FlowPut[] { return [...files, ...this.added.filter((x) => !files.some((f) => f.path === x.path)).map(({ path }) => ({ path }))]; }
  /** What was sent is taken away here; files that were put here since stay. */
  private sweep(f: FlowField, sent: string[]) {
    for (const x of [f, ...[...this.notes.values()].map((n) => n.field)]) x.clear(sent);
    for (const x of this.added.filter((y) => sent.includes(y.path))) this.drop(x);
    this.store();
  }

  /** The opinion of the one who leads: a line beside the field, to read under the mouse, a click takes it over. While nobody has touched the square it counts down to the moment it goes in their place. */
  private leads(ms: number, button: (parcel: string) => string): HTMLElement {
    const el = h("div", "flow-opinion"), face = h("span", "flow-oface"), b = h("button", "", "") as HTMLButtonElement, left = h("span", "flow-soon"), box = h("div", "flow-osays"), picked = () => this.call.opinion?.picked ?? [], what = () => { const o = this.call.opinion!; return [[button(o.parcel), ...(picked().length ? [picked().map((n) => `№${n}`).join(", ")] : [])].join(": "), o.text].filter(Boolean).join("\n"); };
    const show = (on: boolean) => { if (box.hidden === !on || !this.call.opinion) return; box.hidden = !on; this.onSize?.(); };
    const tell = () => {
      const o = this.call.opinion, rest = o ? Math.max(0, Math.ceil((o.at + ms - Date.now()) / 1000)) : 0;
      b.textContent = t(o ? "flow.opinion" : "flow.opinionSoon");
      b.disabled = !o;
      if (o && !face.childElementCount) face.append(aiMark({ kind: o.kind }));
      if (o) box.textContent = what();
      left.textContent = !o || this.call.term?.held || this.here ? "" : this.call.term?.no !== undefined ? t("flow.waitNot", { parcel: button(o.parcel), why: this.call.term.no }) : t("flow.opinionGoes", { time: `${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, "0")}` });
    };
    box.hidden = true;
    b.addEventListener("pointerenter", () => show(true));
    b.addEventListener("focus", () => show(true));
    for (const e of ["pointerleave", "blur"]) b.addEventListener(e, () => show(false));
    b.addEventListener("click", () => {
      const o = this.call.opinion;
      if (!o) return;
      if (o.text && this.field && !this.field.input.value.includes(o.text)) { this.field.input.value = [this.field.input.value.trim(), o.text].filter(Boolean).join("\n"); this.field.fit(); }
      const of = this.s.parcels.find((p) => p.name === o.parcel)?.content.of;
      if (of && picked().length) this.choose.get(of)?.(picked());
      this.store();
    });
    // they are here: from the first movement on it waits for them alone (a hand that is not there moves nothing: a card that slides under a resting mouse is no movement)
    const came = (e: Event) => { if (this.here || (e instanceof PointerEvent && e.type === "pointermove" && !e.movementX && !e.movementY)) return; this.here = true; this.api.flowBegun(this.id, this.call.id, true); tell(); };
    for (const e of ["pointermove", "pointerdown", "keydown", "input", "wheel", "dragover"]) this.root.addEventListener(e, came, { capture: true, passive: true });
    tell();
    this.tick = tell;
    this.clock = window.setInterval(tell, 1000);
    el.append(face, b, left, box);
    return el;
  }
  private here = false;
  /** Those to be made again: the marked ones and those something is written under; all of them when something is said to all. */
  private again(): number[] {
    const noted = [...this.notes.values()].filter((n) => n.field.written).map((n) => n.no);
    if (this.ticks) return [...new Set([...this.picks.get(this.sheet!.of) ?? [], ...noted])];
    return this.field?.written ? Array.from({ length: this.sheet!.n }, (_x, i) => i + 1) : noted;
  }
  private tellGoes() {
    if (!this.goes) return;
    const l = this.again(), text = !l.length ? t("flow.goesNone") : l.length === this.sheet!.n && l.length > 1 ? t("flow.goesAll") : t("flow.goes", { names: l.map((n) => `№${n}`).join(", ") });
    if (this.goes.textContent !== text) { this.goes.textContent = text; this.goes.classList.toggle("some", !!l.length); }
  }
  private readonly withFiles: HTMLButtonElement[] = [];
  private adds() { for (const b of this.withFiles) b.hidden = !this.added.length; }

  /** So wide it is best, in a frame of this width where a card before the user is so wide otherwise. */
  room(view: number, big: number): number {
    if (!this.sheet || this.sheet.n < 2) return big;
    const w = Math.max(big, Math.min(1240, Math.round(big * 1.76), view - 200));
    this.lie(w - 60);
    return w;
  }
  /** The pictures in as many columns as this width has room for: whether that is another way than before. */
  private lie(width: number): boolean {
    const { el, n } = this.sheet!;
    if (!width) return false;
    const cols = Math.min(n, COLS.find(([from]) => width >= from)![1]), left = n % cols, was = el.style.getPropertyValue("--cols");
    el.style.setProperty("--cols", String(cols));
    this.ask.style.gridColumn = `${left && n > cols ? left + 1 : 1} / -1`;
    this.ask.classList.toggle("beside", !!left && n > cols);
    return was !== String(cols);
  }
  /** Pictures large, each with a line for a remark; most: so many of them are chosen, undefined: none is; ones: what is given of one of them. notes: what was written there; undefined: nothing can be said here. */
  private pictures(g: FlowGiven, most: number | undefined, ones: Out[], notes: Draft["notes"]): HTMLElement {
    const { id, page, api, s, r } = this, pack = packOf(s, g, r.givens), el = h("div", "flow-wall"), head = h("div", "flow-wallhead"), see = seeRow(id, page, api, g, r.givens);
    head.append(h("div", "flow-by", [g.parcel, ...(g.round > 1 ? [t("flow.round", { no: g.round })] : []), ...(this.call.old?.includes(g.no) ? [t("flow.earlier")] : [])].join(" · ")), ...(see ? [see] : []));
    const cells = most && this.ticks ? this.picksOf(g, most, pack, true) : g.files.map((f, i) => {
      const cell = h("div", "flow-pick"), now = g.fresh?.includes(i + 1);
      cell.append(fileTile(id, page, api, f, pack, true), h("i", "", most && !pack.series ? String(i + 1) : bare(f.name)), ...(now && g.round > 1 ? [h("small", "", t("flow.redrawn"))] : []));
      return cell;
    });
    for (const [i, f] of g.files.entries()) {
      const cell = h("div", "flow-cell"), name = most ? `№${i + 1}` : bare(f.name);
      cell.append(cells[i]);
      if (notes && g.files.length > 1) { // (of a single one the field below speaks)
        const n = new FlowField(api, page, 1, 150, (x) => this.say(x));
        n.input.placeholder = t("flow.noteOn", { name });
        n.restore(notes[f.name] ?? {});
        if (n.input.value) requestAnimationFrame(() => n.fit());
        n.onSize = () => this.onSize?.();
        n.onChange = () => { cell.classList.toggle("noted", n.written); this.store(); };
        n.onSpeak = () => this.onBegun?.();
        cell.classList.toggle("noted", n.written);
        this.notes.set(f.name, { no: i + 1, name, path: f.path, field: n });
        cell.append(...n.parts);
      }
      const row = h("div", "flow-ones");
      for (const o of ones) {
        const b = h("button", `flow-give ${o.back ? "back" : ""}`.trim(), o.button ?? o.name);
        b.setAttribute("aria-label", `№${i + 1}: ${o.button ?? o.name}`);
        b.addEventListener("click", () => void this.give(o.name, o.content, { no: i + 1, cell, back: o.back }));
        row.append(b);
      }
      if (ones.length) cell.append(row);
      el.append(cell);
    }
    // all are of the shape of the first one: it is known once that one is there
    const one = el.querySelector("img");
    one?.addEventListener("load", () => { const x = one.naturalWidth / Math.max(1, one.naturalHeight), shape = Math.min(2.4, Math.max(0.6, x)).toFixed(3); if (el.style.getPropertyValue("--shape") !== shape) { el.style.setProperty("--shape", shape); this.onSize?.(); } });
    el.append(this.ask);
    this.sheet = { el, n: g.files.length, of: g.parcel };
    this.lie(1000);
    this.seenWide.observe(el);
    const all = h("div", "flow-walls");
    all.append(head, el);
    return all;
  }

  /** How long it still waits for the user, and what goes on by itself then. */
  private waits({ ms }: NonNullable<FlowSquare["wait"]>, then: string): HTMLElement {
    const el = h("div", "flow-soon"), tell = () => { const { askedAt = Date.now(), term } = this.call, left = (term?.from ?? askedAt) + ms - Date.now(); el.textContent = term?.no !== undefined ? t("flow.waitNot", { parcel: then, why: term.no }) : term?.held ? t("flow.waitHeld") : t(left >= 60_000 ? "flow.waitLeft" : left > 0 ? "flow.waitSoon" : "flow.waitOver", { time: took(left), parcel: then }); };
    tell();
    this.tick = tell;
    this.clock = window.setInterval(tell, 20_000);
    return el;
  }
  private tick?: () => void;
  /** The same call as it is now: its time may have begun anew, or is over. */
  renew(call: FlowCall) { this.call = call; this.tick?.(); }
  /** It has come into view this moment. */
  rest() { this.calm = Date.now() + CALM_MS; }
  /** What is here and not given yet, for another time. */
  private store() {
    this.sure = 0;
    this.tellGoes();
    if (this.gone) return;
    const has = this.beside(), notes = Object.fromEntries([...this.notes].filter(([, n]) => n.field.written).map(([file, n]) => [file, n.field.draft]));
    this.keep({ ...this.field?.draft, ...(Object.keys(notes).length ? { notes } : {}), remarks: this.remarks.filter((r) => has.has(r.path)), picked: Object.fromEntries([...this.picks].filter(([of, l]) => !(this.only.has(of) && l.size)).map(([of, l]) => [of, [...l]])), added: this.added });
  }

  /** The remarks as they are now; run: the number of the whole run. */
  points(run: number, all: FlowCasePoint[], deeds: Omit<RemarkDeeds, "onSize">) {
    if (!this.open) { if (!all.length) return; this.openAt.append((this.open = new RemarkList(run, { ...deeds, onSize: () => this.onSize?.() }, !!this.sheet || all.filter((p) => p.state !== "allowed").length > REMARKS)).root); }
    this.open.set(all, false);
  }
  /** What is decided upon: a model with what belongs to it, pictures, any other files, or the words themselves. */
  private first(g: FlowGiven): HTMLElement[] { return [...this.stale(g), ...this.work(g)]; }
  /** It is of an earlier state of things, or the same files once more. */
  private stale(g: FlowGiven): HTMLElement[] { return this.call.stale?.includes(g.no) ? [h("div", "flow-over", t("flow.stale", { parcel: g.parcel }))] : sameAgain(this.r, g) ? [h("div", "flow-over", t(g.files.length > 1 ? "flow.sameFiles" : "flow.sameFile"))] : []; }
  private work(g: FlowGiven): HTMLElement[] {
    const { id, page, api, s, r } = this, things = thingsIn(g.files), models = things.filter((x) => x.model), rest = things.filter((x) => !x.model), pack = packOf(s, g, r.givens);
    const by = [g.parcel, ...(g.round > 1 ? [t("flow.round", { no: g.round })] : []), ...(this.call.old?.includes(g.no) ? [t("flow.earlier")] : [])].join(" · "), see = seeRow(id, page, api, g, r.givens);
    const out: HTMLElement[] = models.length ? [this.model(g, models, pack)] : g.files.length || !g.text ? [h("div", "flow-by", by)] : [];
    if (rest.length) out.push(models.length ? fileTiles(id, page, api, rest.flatMap((x) => x.files)) : fileTiles(id, page, api, g.files, g.fresh, pack));
    if (see) out.push(see);
    if (g.text) out.push(g.files.length ? this.short(g.text) : this.whole(by, g.text));
    if (g.along?.length) out.push(fileTiles(id, page, api, g.along));
    return out;
  }
  private whole(by: string, text: string) { const el = h("div", "flow-came"); el.append(h("div", "flow-by", by), h("div", "flow-text", text)); return el; }
  /** A few lines of the words, all of them when asked. */
  private short(text: string): HTMLElement {
    const el = h("div", "flow-short"), words_ = h("div", "flow-text", text.trim()), b = h("button", "flow-all-of", t("flow.whole"));
    b.addEventListener("click", () => { el.classList.add("open"); b.remove(); this.onSize?.(); });
    el.append(words_, b);
    requestAnimationFrame(() => { if (words_.offsetParent && words_.scrollHeight <= words_.clientHeight + 2) { b.remove(); this.onSize?.(); } });
    return el;
  }
  /** The model, turned right here; under it what it is made of. Of several one, the others by their small pictures. */
  private model(g: FlowGiven, models: Thing<FlowFile>[], pack: ReturnType<typeof packOf>): HTMLElement {
    const el = h("div", "flow-model"), place = h("div", ""), meta = h("div", "flow-meta"), many = models.length > 1 ? h("div", "flow-strip") : undefined;
    const show = (x: Thing<FlowFile>) => {
      const tris = h("span", "");
      this.box?.dispose();
      const box = this.box = new ModelBox(this.id, this.page, this.api, seenOf(x), models.length > 1 || x.name.toLowerCase() !== g.parcel.toLowerCase() ? `${g.parcel} · ${x.name}` : g.parcel,
        `${g.parcel}${models.length > 1 ? ` ${x.name}` : ""}, ${t("flow.round", { no: g.round })}`, () => openThing(this.id, this.page, this.api, x, pack));
      box.onFacts = (n) => { tris.textContent = t("flow.tris", { n, all: n.toLocaleString(lang()) }); };
      place.replaceChildren(box.el);
      const formats = h("span", "flow-formats");
      formats.append(...x.formats.map((f) => { const b = named(h("button", "", extOf(f.name).toUpperCase()), t("flow.reveal", { file: f.name })); b.addEventListener("click", () => this.api.flowReveal(this.id, f.path)); return b; }));
      meta.replaceChildren(tris, ...(x.skins.length ? [h("span", "", t("flow.skinsN", { n: x.skins.length }))] : []), formats);
      Array.from(many?.children ?? []).forEach((b, i) => b.classList.toggle("on", models[i] === x));
    };
    many?.append(...models.map((x) => { const b = h("button", "flow-small"), pic = h("span", "flow-spic model"), img = thingPicture(this.id, this.api, x); if (img) pic.append(img); b.append(pic, h("small", "", x.name)); b.addEventListener("click", () => show(x)); return b; }));
    show(models[0]);
    el.append(place, ...(many ? [many] : []), meta);
    return el;
  }

  /** What those who checked it said last, in a line: a click opens the words of one. said: the parcels told so. */
  private lastWords(main: FlowGiven, seen: FlowGiven[]): { el: HTMLElement; said: FlowGiven[] } | undefined {
    const all = lastWords(this.s, this.r, main).filter(({ given }) => given.no > main.no && (seen.includes(given) || !this.s.parcels.find((p) => p.name === given.parcel)?.content.hidden)).reverse();
    if (!all.length) return undefined;
    const el = h("div", "flow-said"), line = h("div", "flow-saidline"), body = h("div", "flow-text");
    body.hidden = true;
    line.append(...all.map(({ q, given }) => {
      const b = h("button", ""), plain = wordsOf(given), first = plain.split(/\r?\n/)[0], short = first.length > WORD ? `${first.slice(0, WORD).trimEnd()}…` : first;
      b.append(q.expert ? expertMark() : aiMark({ kind: handAt(this.s, q, q.who)?.ai.kind ?? "claude" }), h("span", "", short));
      b.title = `${q.expert ? t("flow.expert") : q.who}: ${given.parcel}`;
      if (plain === short) b.classList.add("all"); else b.addEventListener("click", () => {
        const on = !b.classList.contains("on");
        for (const x of Array.from(line.children)) x.classList.toggle("on", x === b && on);
        body.hidden = !on;
        body.textContent = plain;
        this.onSize?.();
      });
      return b;
    }));
    el.append(line, body);
    return { el, said: all.map((x) => x.given).filter((g) => !g.files.length && !g.along?.length) }; // (their files have a row)
  }

  /** Everything else, a row each: its name, its small pictures; a click opens it. */
  private rows(all: FlowGiven[], main: FlowGiven): HTMLElement[] {
    const { id, page, api, s, r } = this, skins = thingsIn(main.files).filter((x) => x.model && x.skins.length);
    return [...skins.map((x) => this.row(t("flow.skins"), t("flow.skins"), "", [...x.skins].map((f) => ({ main: f, name: f.name, files: [f], formats: [], skins: [], nos: [] })), () => {
      const box = filesBox(x.skins);
      box.append(...x.skins.map((f, i) => { const el = fileTile(id, page, api, f); el.addEventListener("click", (e) => { e.stopPropagation(); openSkins(page, api, x, i); }, true); return el; }));
      return [box];
    })), ...all.map((g) => {
      const head = [g.parcel, ...(g.round > 1 ? [t("flow.round", { no: g.round })] : []), ...(this.call.old?.includes(g.no) ? [t("flow.earlier")] : [])].join(" · ");
      return this.row(g.parcel, head, firstLine(g.text), thingsIn(g.files), () => [
        ...(g.text ? [h("div", "flow-text", g.text)] : []), ...(g.along?.length ? [fileTiles(id, page, api, g.along)] : []),
        ...(g.files.length ? [fileTiles(id, page, api, g.files, g.fresh, packOf(s, g, r.givens)), ...[seeRow(id, page, api, g, r.givens)].filter((x) => !!x)] : []),
      ]);
    })];
  }
  private row(name: string, head: string, line: string, things: Thing[], inside: () => HTMLElement[]): HTMLElement {
    const el = h("div", "flow-fold"), b = h("button", "flow-foldhead"), mini = h("span", "flow-mini"), key = [this.s.block, this.q.id, name].join("|"), body = h("div", "flow-foldbody");
    const pics = things.flatMap((x) => thingPicture(this.id, this.api, x) ?? []), kept = () => (cacheGet(ROWS) as string[] | undefined) ?? [];
    let open = kept().includes(key);
    mini.append(...pics.slice(0, MINI), ...(pics.length > MINI ? [h("i", "", `+${pics.length - MINI}`)] : []));
    b.innerHTML = sign("fold");
    b.append(h("b", "", head), h("span", "flow-foldline", pics.length ? "" : line), mini);
    const show = () => { el.classList.toggle("open", open); b.setAttribute("aria-expanded", String(open)); if (open && !body.childElementCount) body.append(...inside()); body.hidden = !open; };
    b.addEventListener("click", () => { open = !open; cachePut(ROWS, [...kept().filter((x) => x !== key), ...(open ? [key] : [])].slice(-MOST_ROWS), 0); show(); this.onSize?.(); });
    show();
    el.append(b, body);
    return el;
  }

  /** The files one or several of which are chosen: a click on a picture's mark takes it (with one to choose, instead of the other), and so does the
   *  button beside it when it is looked at large. */
  private choice(g: FlowGiven, most: number, pack: PicPack): HTMLElement {
    const box = filesBox(g.files, "choice");
    box.append(...this.picksOf(g, most, pack));
    return box;
  }
  /** A tile for each of them; whole: the pictures stand large. */
  private picksOf({ parcel, files, fresh, round }: FlowGiven, most: number, pack: PicPack, whole = false): HTMLElement[] {
    const picked = new Set([...this.picks.get(parcel) ?? []].filter((n) => n <= files.length));
    this.picks.set(parcel, picked);
    const toggle = (no: number): string => {
      this.say("");
      const on = picked.has(no);
      if (!on && picked.size >= most) { if (most > 1) { const why = t("flow.pickMost", { no: most }); this.say(why); return why; } picked.clear(); }
      if (on) picked.delete(no); else picked.add(no);
      draw();
      this.store();
      return "";
    };
    const all: PicPack = { ...pack, choose: { round, on: (n) => picked.has(n), toggle } }, series = !!pack.series;
    const cells = files.map((f, i) => {
      const cell = h("div", "flow-pick"), mark = named(h("button", "flow-mark"), t("flow.choose", { no: i + 1 }));
      mark.innerHTML = sign("pick");
      mark.addEventListener("click", () => toggle(i + 1));
      // over a picture its number, or its name in a series; a tile with a name of its own says only that it is new
      const pic = f.kind === "image" || f.kind === "video", now = fresh?.includes(i + 1), over = pic ? (series ? f.name.replace(/\.[^.]*$/, "") : String(i + 1)) : now ? t("flow.new") : series ? "" : String(i + 1);
      cell.append(fileTile(this.id, this.page, this.api, f, all, whole), ...(over ? [h("i", `${now && !whole ? "new" : ""}${pic ? "" : " edge"}`.trim(), over)] : []), ...(whole && now && round > 1 ? [h("small", "", t("flow.redrawn"))] : []), mark);
      return cell;
    });
    const draw = () => cells.forEach((c, i) => { const on = picked.has(i + 1); c.classList.toggle("on", on); c.querySelector(".flow-mark")!.setAttribute("aria-pressed", String(on)); });
    if (files.length === 1) { picked.add(1); this.only.add(parcel); }
    draw();
    this.choose.set(parcel, (nos) => { this.say(""); picked.clear(); for (const no of nos) if (no <= files.length) picked.add(no); draw(); });
    return cells;
  }

  private attach(parcel: string, was: AddedFile[] = []): HTMLElement {
    const box = h("div", "flow-attach"), list = h("div", "flow-files"), pick = document.createElement("input"), b = h("button", "flow-add", `+ ${parcel}`);
    pick.type = "file";
    pick.multiple = true;
    pick.hidden = true;
    const put = (f: AddedFile) => {
      if (this.added.some((x) => x.path === f.path)) return;
      this.added.push(f);
      this.adds();
      const cell = h("div", "flow-pick"), x = named(h("button", "flow-x", "×"), t("flow.fileOff"));
      x.addEventListener("click", () => { this.drop(f); this.store(); this.onSize?.(); });
      this.tiles.set(f, cell);
      cell.append(fileTile(this.id, this.page, this.api, { name: f.name, path: f.path, kind: f.image ? "image" : "any" }), x);
      list.append(cell);
    };
    was.forEach(put);
    const add = async (files: File[]) => {
      for (const f of files) put({ name: f.name, path: this.api.pathForFile(f) || await this.api.saveImage(new Uint8Array(await f.arrayBuffer()), /\/(\w+)/.exec(f.type)?.[1] ?? "png"), image: f.type.startsWith("image/") });
      this.say("");
      this.store();
      this.onSize?.();
    };
    b.addEventListener("click", () => pick.click());
    pick.addEventListener("change", () => { void add(Array.from(pick.files ?? [])); pick.value = ""; });
    this.root.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
    this.root.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); void add(Array.from(e.dataTransfer?.files ?? [])); });
    box.append(list, b, pick);
    return box;
  }
  private drop(f: AddedFile) { this.added.splice(this.added.indexOf(f), 1); this.tiles.get(f)?.remove(); this.tiles.delete(f); this.adds(); }

  /** Remarks put right on what is seen lie in the field until a button of the square sends them: the picture beside the words, a line for each. */
  private readonly remarks: Remark[] = [];
  remark(r: Remark): boolean {
    // (about one of the pictures here: under that one)
    const f = [...this.notes.values()].find((n) => r.of?.includes(n.path))?.field ?? this.field;
    if (!f) return false;
    this.remarks.push(r);
    f.attached.show(r.path);
    f.input.value = withLine(f.input.value, r.line);
    f.input.scrollTop = f.input.scrollHeight;
    this.say("");
    f.fit();
    this.store();
    return true;
  }
  /** So many of them are still there; so many marks they have had. */
  get remarked(): number { const has = this.beside(); return this.remarks.filter((r) => has.has(r.path)).length; }
  get marks(): number { return this.remarks.reduce((n, r) => n + r.marks, 0); }

  /** The files that lie beside the words, at all the fields. */
  private beside(): Set<string> { return new Set([this.field, ...[...this.notes.values()].map((n) => n.field)].flatMap((f) => f?.attached.files.map((x) => x.path) ?? [])); }

  private say(text: string) {
    if (this.note.textContent === text) return;
    this.note.textContent = text;
    this.note.hidden = !text;
    this.onSize?.();
  }

  /** one: of this one alone, by the button under it; what there is to say of it stands there too. */
  private async give(parcel: string, c: Out["content"], one?: { no: number; cell: HTMLElement; back: boolean }) {
    if (this.busy || Date.now() < this.calm) return;
    if (one) one.cell.append(this.note); else this.ask.querySelector(":scope > .flow-gives")!.before(this.note);
    this.busy = true;
    this.root.classList.add("busy");
    this.say(await this.tryGive(parcel, c, one).catch(words));
    this.busy = false;
    this.root.classList.remove("busy");
  }
  /** "" when it was given, or when nothing came of what was just said; else why not. */
  private async tryGive(parcel: string, c: Out["content"], one?: { no: number; back: boolean }): Promise<string> {
    const again = c.revise && this.sheet?.of === c.of, picked = one ? [one.no] : (again ? this.again() : [...this.picks.get(c.of ?? "") ?? []]).sort((a, b) => a - b);
    if (again && !this.ticks && !picked.length) return t("flow.goesNone");
    // it goes on as it is, and something is written that nobody would mend: is that meant?
    if (one && !one.back && this.sure !== one.no && [this.field, ...[...this.notes.values()].map((n) => n.field)].some((f) => f?.written)) { this.sure = one.no; return t("flow.takeNoted"); }
    if (c.pick && (picked.length < c.pick[0] || (c.pick[1] === 1 && picked.length > 1))) return `${this.picks.size > 1 ? `${c.of}: ` : ""}${t(c.pick[0] === 1 ? "flow.pickOne" : "flow.pickSome", { no: c.pick[0] })}`;
    const has = this.field && await this.taken(this.field);
    if (this.field && !has) return this.note.textContent!; // the microphone's own word stays
    // all that lies here goes, whatever the button: words and files stand beside a parcel that holds none; of a parcel that holds files these are among them
    const beside = has?.files ?? [], along = c.files ? [] : this.withAdded(beside), files = c.files ? [...new Set([...this.added, ...beside].map((f) => f.path))] : [];
    if (c.text && !has!.text && !along.length) { this.field!.input.focus(); return t("flow.textFirst", { parcel }); }
    if (c.files && files.length < c.files[0]) return t("flow.filesFirst", { parcel, no: c.files[0] });
    const why = await this.api.flowGive(this.id, this.call.id, { parcel, ...(has ? { text: has.text } : {}), ...(along.length ? { along } : {}), ...(c.files ? { files } : {}), ...(c.pick ? { picked } : {}) });
    if (!why) { this.gone = true; this.keep(); }
    return why;
  }
  dispose() { clearInterval(this.clock); this.field?.dispose(); this.fieldOfBack?.dispose(); for (const n of this.notes.values()) n.field.dispose(); this.seenWide.disconnect(); this.box?.dispose(); }
}
/** All of it are pictures. */
const pictures = (g: FlowGiven) => g.files.length > 0 && g.files.every((f) => f.kind === "image");
const bare = (name: string) => name.replace(/\.[^.]*$/, "");
const firstLine = (text: string) => text.split("\n").find((x) => x.trim())?.trim() ?? "";
