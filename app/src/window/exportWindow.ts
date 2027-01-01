// The export of a tab. Its window is there at once and fills while the tab is counted; the question answered, it shows how the archive is written and what
// came of it. An open tab has it over its own page: that tab waits, the others go on, and the tab's card in the bar shows how far it is. A closed tab is
// asked about over the whole window, and its archive is written behind the pill in the bar (transfers.ts).
import { copyWords, fmtBytes, type EarlierTab, type EarlierTabsApi, type ExportInfo, type ExportSoFar } from "./earlierTabs.js";
import { h, words } from "./helpers.js";
import { lang, t } from "./i18n.js";
import { familyName, llmIcon } from "./llmIcons.js";
import { leftWords, transfer, type TransferStep } from "./transfers.js";
import type { AiMemory, PartChoice, RunsChoice } from "../tabTypes.js";

/** Above this an export or import takes a while and a lot of disk. */
export const BIG = 2 * 1024 * 1024 * 1024;

/** The page of an open tab, as its export needs it. */
export interface ExportPage {
  root: HTMLElement;
  /** Its export's window, if there is one. */
  window?: ExportWindow;
  /** Nothing of the page can be used until it is let go. */
  hold(on: boolean): void;
  /** On the tab's card: how much is done (percents), or how it ended while nobody looked; undefined: nothing of it. */
  mark(what?: number | "ok" | "err"): void;
  /** Is somebody at work in it? */
  busy(): boolean;
}
interface Choice { memory: boolean; parts: PartChoice[]; runs: RunsChoice }

export const newJob = () => `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** It broke off without an answer: that is an end too. */
export const failed = (e: unknown): { error: string } => ({ error: words(e) });
const counts = new Map<string, (x: ExportSoFar) => void>(), steps = new Map<string, (pct: number, more: TransferStep) => void>();
let listening = false;
function listen(api: EarlierTabsApi) {
  if (listening) return;
  listening = true;
  api.onTabExportCount((job, x) => counts.get(job)?.(x));
  api.onTabTransfer((job, pct, more) => steps.get(job)?.(pct, more));
}
/** A piece of work whose percents come under this name. */
export async function withSteps<T>(api: EarlierTabsApi, job: string, step: (pct: number, more: TransferStep) => void, fn: () => Promise<T>): Promise<T> {
  listen(api);
  let at = Date.now(), pct = 0, more: TransferStep = {};
  steps.set(job, (p, m) => { at = Date.now(); pct = p; more = m; step(p, m); });
  const tick = setInterval(() => { const still = Math.round((Date.now() - at) / 1000); if (still >= STILL) step(pct, { ...more, still }); }, 1000);
  try { return await fn(); } finally { steps.delete(job); clearInterval(tick); }
}
/** After so many seconds without a move that is said. */
const STILL = 15;

/** One of several texts in one place, as high as the highest of them: what stands under it does not move when another one is said. */
function oneOf(tag: "p" | "span", cls: string, texts: string[]): { el: HTMLElement; say(i: number, more?: string): void } {
  const el = h(tag, `${cls} one-of`.trim()), all = texts.map((x) => h("span", "", x));
  el.append(...all);
  return { el, say: (i, more = "") => all.forEach((x, k) => { x.className = k === i ? `on ${more}`.trim() : ""; x.setAttribute("aria-hidden", String(k !== i)); }) };
}
/** A line of what goes: its tick (none: it always goes), its name, a word beside it, its size - a grey stroke until it is known. */
function line(name: string, o: { on?: boolean; note?: string; size?: number; set?: (on: boolean) => void } = {}) {
  const el = h(o.set ? "label" : "div", "export-part"), size = h("span", "export-size"), text = h("span", "export-path", name);
  let tick: HTMLInputElement | undefined;
  if (o.set) {
    tick = h("input") as HTMLInputElement;
    tick.type = "checkbox";
    tick.checked = !!o.on;
    tick.addEventListener("change", () => o.set!(tick!.checked));
  }
  text.title = name;
  const weigh = (n?: number, said = n === undefined ? "" : fmtBytes(n)) => { size.textContent = said; size.classList.toggle("wait", n === undefined); };
  weigh(o.size);
  el.append(tick ?? h("i", "export-always"), text, h("small", "", o.note ?? ""), size);
  return { el, tick, weigh };
}

export class ExportWindow {
  private readonly back = h("div", "dlg-back focus-confirm export-back");
  private readonly box = h("div", "dlg export-dlg");
  private readonly state = h("div", "export-state");
  private readonly said = h("span");
  private readonly amount = h("b", "export-amount");
  private readonly track = h("div", "transfer-bar wait");
  private readonly fill = h("i");
  private readonly body = h("div", "export-body");
  private readonly bar = h("div", "confirm-bar");
  private info: ExportSoFar = {};
  private readonly job = newJob();
  private counted = false;
  private going = false;
  private closed = false;
  /** Drawn anew when a part of the count comes. */
  private onInfo?: (x: ExportSoFar) => void;
  private choice: () => Choice = () => ({ memory: false, parts: [], runs: "all" });
  private big?: HTMLElement;

  constructor(private readonly api: EarlierTabsApi, private readonly tab: EarlierTab, private readonly page?: ExportPage) {
    listen(api);
    this.track.append(this.fill);
    this.state.append(this.said, this.amount);
    this.box.append(h("h2", "", t("transfer.exportQ", { title: tab.title })), this.state, this.track, this.body, this.bar);
    this.box.tabIndex = -1;
    this.back.append(this.box);
    if (page) { this.back.classList.add("in-page"); page.window = this; page.hold(true); }
    for (const kind of ["dragover", "drop"]) this.back.addEventListener(kind, (e) => { e.preventDefault(); e.stopPropagation(); }); // (a file dropped on it is not for the chat behind)
    this.back.addEventListener("keydown", (e) => { if (e.key === "Escape" && !this.going) { e.preventDefault(); e.stopPropagation(); this.close(); } });
    (page?.root ?? document.body).append(this.back);
    void this.count();
  }

  focus() { (this.bar.querySelector<HTMLElement>("button:not(:disabled)") ?? this.box).focus(); }
  /** Is an archive being written? */
  get writing() { return this.going; }
  /** It ends here, whatever it was at; half an archive is deleted. */
  close() {
    if (this.closed) return;
    this.leave();
    this.api.tabTransferStop(this.job);
  }
  private leave() {
    this.closed = true;
    counts.delete(this.job);
    this.back.classList.remove("in");
    setTimeout(() => this.back.remove(), 160);
    if (!this.page) return;
    this.page.window = undefined;
    this.page.hold(false);
    this.page.mark();
  }

  /** Shown; its lower edge stays where it is from now on, so the buttons do not move under the mouse whatever comes above them. */
  private place() {
    if (this.box.style.bottom) return;
    const half = Math.round(this.box.offsetHeight / 2);
    this.box.style.bottom = `calc(50% - ${half}px)`;
    this.box.style.maxHeight = `calc(50% + ${half - 12}px)`;
    this.back.classList.add("in");
    this.focus();
  }
  private buttons(...list: { text: string; main?: boolean; off?: boolean; run: () => void }[]) {
    const all = list.map((x) => { const b = h("button", x.main ? "dlg-primary" : "dlg-secondary", x.text) as HTMLButtonElement; b.disabled = !!x.off; b.addEventListener("click", x.run); return b; });
    this.bar.replaceChildren(...all);
    if (this.back.classList.contains("in")) this.focus();
    return all;
  }

  // ---------- 1. the question, while it is counted ----------

  private async count() {
    const [save] = this.buttons({ text: t("transfer.exportSave"), main: true, off: true, run: () => void this.write() }, { text: t("common.cancel"), run: () => this.close() });
    this.said.textContent = t("transfer.counting");
    this.amount.textContent = " ";
    const slow = setTimeout(() => this.place(), 150); // (what the tab has at all is known at once: it opens with that)
    counts.set(this.job, (x) => {
      const first = !this.info.has && !!x.has;
      this.info = { ...this.info, ...x };
      if (first) this.lines();
      this.onInfo?.(x);
      if (first) this.place();
    });
    const all: ExportInfo & { error?: string } = await this.api.tabExportInfo(this.tab.dir, this.job).catch(failed);
    clearTimeout(slow);
    counts.delete(this.job);
    if (this.closed) return;
    if (all.error) { this.failed(all.error); this.place(); return; }
    this.info = { ...this.info, ...all };
    if (!this.info.has) { this.info.has = { ais: all.ais ?? [], ...(all.runs ? { runs: all.runs.names } : {}) }; this.lines(); }
    this.counted = true;
    this.track.className = "transfer-bar idle";
    this.last();
    this.onInfo?.(all);
    this.place();
    save.disabled = false;
    if (this.back.contains(document.activeElement)) save.focus();
  }

  /** What the tab has: its files, its workflow runs, its AIs' conversations; the sizes come as they are counted. */
  private lines() {
    const { ais, runs } = this.info.has!, names = runs?.join(", ") ?? "", parts: PartChoice[] = [];
    let take: RunsChoice = "all", want = true;
    const list = h("div", "export-parts"), base = line(t("transfer.base")), heavy = h("div", "export-parts come");
    const flow = runs && line(t("transfer.runs"), { on: true, set: (on) => { take = on ? "all" : "none"; draw(); } });
    const about = oneOf("p", "export-runs", names ? [t("transfer.runsOpen", { names }), t("transfer.runsStay", { names })] : []);
    list.append(base.el, ...(flow ? [flow.el] : []), ...(names ? [about.el] : []));

    // the conversations; those of the participants of runs go with the runs
    const memory = () => (this.info.memory ?? 0) + (take !== "none" ? this.info.runs?.memory ?? 0 : 0);
    const any = () => !this.info.ais || this.info.ais.some((a) => a.memory) || (take !== "none" && !!this.info.runs?.goes);
    const mem = line(t("transfer.exportMemory"), { on: true, set: (on) => { want = on; draw(); } }), who = h("div", "export-ais"), notes = h("div", "export-notes");
    const lines = ais.map((a) => ({ a, ...oneOf("span", "", [t("transfer.aiGoes"), t("transfer.aiWithout"), t(a.kind === "gemini" || a.kind === "grok" ? "transfer.aiCannot" : "transfer.aiNone")]) }));
    who.append(...lines.flatMap(({ a, el }) => [llmIcon(a.kind), h("b", "", a.name || familyName(a.kind)), el]));
    const note = oneOf("p", "dlg-note", [t("transfer.exportMemoryNote"), t("transfer.exportMemoryOff"), t("transfer.exportNoMemory")]);
    let runsNote: ReturnType<typeof oneOf> | undefined;
    notes.append(note.el);
    this.body.append(list, mem.el, who, notes);

    const goes = (a?: AiMemory) => !a || a.memory; // (not looked for yet: as if)
    const draw = () => {
      const { info, counted } = this, has = any(), on = has && want, r = info.runs, along = take === "all" ? r : undefined;
      mem.tick!.disabled = !has;
      mem.tick!.checked = on;
      const known = info.ais && (counted || !runs); // (those of the runs' participants come last)
      mem.weigh(known ? memory() : undefined, known && has ? fmtBytes(memory()) : "");
      lines.forEach(({ say }, i) => { const g = goes(info.ais?.[i]); say(!g ? 2 : on ? 0 : 1, g && on ? "" : "stays"); });
      note.say(!has ? 2 : want ? 0 : 1);
      about.say(take === "none" ? 1 : 0, take === "none" ? "stays" : "");
      if (r?.all && !runsNote) { // (its words are known only now)
        const n = { n: r.names.length, all: r.all, goes: r.goes };
        runsNote = oneOf("p", "dlg-note", [t("transfer.runsNone", n), t(r.goes < r.all ? "transfer.runsSome" : r.done ? "transfer.runsGoOn" : "transfer.runsGo", n)]);
        notes.prepend(runsNote.el);
      }
      runsNote?.say(take === "none" ? -1 : on && r!.goes ? 1 : 0);
      base.weigh(info.bytes === undefined ? undefined : info.bytes - (info.parts ?? []).reduce((n, p) => n + p.bytes, 0));
      flow?.weigh(counted ? r?.bytes ?? 0 : undefined);
      this.said.textContent = t(counted ? "transfer.takes" : "transfer.counting");
      const off = (info.parts ?? []).filter((_p, i) => parts[i] && !parts[i].on);
      const sum = counted ? { files: off.reduce((n, p) => n - p.files, info.files ?? 0) + (along?.files ?? 0), bytes: off.reduce((n, p) => n - p.bytes, info.bytes ?? 0) + (along?.bytes ?? 0) + (on ? memory() : 0) } : info.seen;
      if (sum) this.amount.textContent = t("transfer.amount", { size: fmtBytes(sum.bytes), n: sum.files.toLocaleString(lang()) });
      if (this.big) this.big.style.visibility = (sum?.bytes ?? 0) > BIG ? "" : "hidden";
    };
    this.onInfo = (x) => {
      if (x.parts?.length && !parts.length) {
        for (const p of x.parts) {
          const one = { path: p.path, on: !p.remade };
          parts.push(one);
          heavy.append(line(p.path, { on: one.on, size: p.bytes, note: p.remade ? t("transfer.exportRemade") : "", set: (on) => { one.on = on; draw(); } }).el);
        }
        this.body.append(h("p", "dlg-note come", t("transfer.exportHeavy")), heavy);
      }
      draw();
    };
    this.choice = () => ({ memory: any() && want, parts, runs: take });
    this.onInfo(this.info);
  }
  /** What else is to be known, when all is counted. */
  private last() {
    const { info } = this, add = (cls: string, text: string) => { const p = h("p", `${cls} come`, text); this.body.append(p); return p; };
    if (info.copies?.length) add("dlg-err", t("transfer.exportCopies", { list: copyWords(info.copies) }));
    if (info.tmp) add("dlg-note", t("transfer.exportTmp", { size: fmtBytes(info.tmp) }));
    if ((info.bytes ?? 0) + (info.runs?.bytes ?? 0) + (info.memory ?? 0) + (info.runs?.memory ?? 0) > BIG) this.big = add("dlg-err", t("transfer.exportBig"));
  }

  // ---------- 2. the archive is written ----------

  private async write() {
    const { api, tab, page } = this, choice = this.choice(), buttons = Array.from(this.bar.querySelectorAll("button"));
    for (const b of buttons) b.disabled = true; // (the system's window is open)
    const place: { file?: string; error?: string } = await api.tabExportPlace(tab.dir, this.job).catch(failed);
    for (const b of buttons) b.disabled = false;
    if (this.closed) return;
    if (place.error) return this.failed(place.error);
    if (!place.file) return this.focus(); // cancelled there: the question stands as it was
    if (!page) { this.leave(); return behind(api, tab, choice, this.job); }
    this.going = true;
    this.track.className = "transfer-bar";
    const file = h("p", "dlg-note export-file", place.file), left = h("p", "dlg-note export-left");
    let stopping = false;
    const far = (pct: number, m: TransferStep) => {
      if (!stopping) this.said.textContent = t(m.step === "pack" ? "transfer.packing" : m.step === "compare" ? "transfer.comparing" : "transfer.listing");
      left.textContent = m.step === "compare" && !m.still ? t("transfer.once") : leftWords(m);
      this.amount.textContent = `${pct}%`;
      this.fill.style.width = `${pct}%`;
      page.mark(pct);
    };
    far(0, {});
    this.body.replaceChildren(left, file, h("p", "dlg-note", t(page.busy() ? "transfer.waitWork" : "transfer.wait")));
    this.buttons({ text: t("transfer.stop"), run: () => { stopping = true; this.said.textContent = t("transfer.stopping"); api.tabTransferStop(this.job); } });
    const r: { file?: string; bytes?: number; notes?: string[]; error?: string } = await withSteps(api, this.job, far, () => api.tabExport(tab.dir, choice.memory, choice.parts, choice.runs, this.job)).catch(failed);
    this.going = false;
    if (this.closed) return;
    if (r.error) return this.failed(r.error);
    if (!r.file) return this.close(); // stopped
    page.mark("ok");
    this.state.classList.add("ok");
    this.said.textContent = t("transfer.ready");
    this.amount.textContent = fmtBytes(r.bytes);
    this.fill.style.width = "100%";
    this.body.replaceChildren(file, ...(r.notes ?? []).map((n) => h("p", "dlg-note", n)));
    this.buttons({ text: t("common.ok"), main: true, run: () => this.close() }, { text: t("transfer.reveal"), run: () => void api.tabTransferReveal(r.file!) });
  }

  /** It did not work: why, and once more from the beginning. */
  private failed(why: string) {
    this.page?.mark("err");
    this.state.className = "export-state err";
    this.said.textContent = t("transfer.not");
    this.amount.textContent = "";
    this.track.className = "transfer-bar idle";
    this.body.replaceChildren(h("p", "dlg-err", why));
    this.buttons({ text: t("main.tryAgain"), main: true, run: () => { this.close(); new ExportWindow(this.api, this.tab, this.page); } }, { text: t("common.close"), run: () => this.close() });
  }
}

/** The exports of closed tabs that go on, with their folders. */
const goOn = new Map<string, string>();
/** The archive of a closed tab: its progress and its end are behind the pill in the bar. */
async function behind(api: EarlierTabsApi, tab: EarlierTab, choice: Choice, job: string) {
  const it = transfer(t("transfer.exporting", { title: tab.title }), (n) => t("transfer.pillExport", { n: n ?? 0 }), { stop: () => api.tabTransferStop(job), reveal: (f) => void api.tabTransferReveal(f) });
  goOn.set(job, tab.dir);
  const r: { file?: string; bytes?: number; notes?: string[]; error?: string } = await withSteps(api, job, (pct, more) => it.progress(pct, more), () => api.tabExport(tab.dir, choice.memory, choice.parts, choice.runs, job)).catch(failed);
  goOn.delete(job);
  if (r.error) it.end({ text: r.error, short: t("transfer.not"), error: true });
  else if (!r.file) it.gone(); // stopped
  else it.end({ text: t("transfer.exported", { title: tab.title, size: fmtBytes(r.bytes) }), short: t("transfer.ready"), notes: r.notes, file: r.file });
}
/** The tab is to be deleted: no archive of it is written any more. */
export function stopExportsOf(api: EarlierTabsApi, dir: string) { for (const [job, d] of goOn) if (d === dir) api.tabTransferStop(job); }
