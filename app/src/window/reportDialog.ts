// A Focus problem report waits for the person without getting in the way. Claude's report_focus_problem answers at once;
// the report itself becomes a small pill in its tab page's corner and a bug badge on its tab. Nothing pops up and nothing
// takes focus: a report that grabbed the keyboard got closed by the next typed key. Only a deliberate mouse click on the
// pill (or the badge) opens the view: what this is, what went wrong in one sentence of the person's language, which tab;
// what goes with it and what Focus cut out; the exact English text, folded; Отправить / Отправить без снимков / Не
// отправлять. The view never answers to keys: Esc, a click outside or «Свернуть» only fold it back to the pill, and only
// a mouse click on one of the three buttons decides. Several reports: the pill counts them, the view shows them in turn.
import { t } from "./i18n.js";

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON = {
  bug: svg('<path d="M9 6.6a3 3 0 0 1 6 0"/><rect x="6.5" y="6.6" width="11" height="13.4" rx="5.5"/><path d="M12 10.5V20"/>' +
    '<path d="M6.5 11 3.5 9M17.5 11l3-2M6.5 14.5H3M17.5 14.5H21M7 17.8l-3 2.2M17 17.8l3 2.2M10.2 4.2 8.8 2.6M13.8 4.2l1.4-1.6"/>'),
  text: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
  shot: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10.5" r="1.6"/><path d="m21 15.5-4.5-4.5L7 19"/>'),
  meta: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  fold: svg('<path d="m6 15 6-6 6 6"/>'),
};
const icon = (name: keyof typeof ICON, cls?: string) => { const s = h("span", cls); s.innerHTML = ICON[name]; return s; };

export interface ReportView { kind: string; tab: string; summary: string; text: string; cut: number; thumbs: string[]; skipped: number }
export type ReportAnswer = "yes" | "noShots" | "no";
/** A report waiting in its tab: what the view shows, Focus's token for it and Claude's text as it came (to skip repeats). */
interface Pending { view: ReportView; token: string; raw: string }

/** What went wrong, one line: Claude's sentence for the person, or else the first sentence of the report, cut short. */
function gist(r: ReportView): string {
  const flat = (s: string) => s.replace(/\s+/g, " ").trim();
  let s = flat(r.summary);
  if (!s) {
    const line = flat(r.text.split(/\r?\n/).find((l) => l.trim()) ?? "");
    s = /^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line;
  }
  return s.length > 220 ? s.slice(0, 219).trimEnd() + "…" : s;
}

/** One line of "what goes": an icon, the main words, a smaller explanation under them. */
function item(name: keyof typeof ICON, main: string, note?: string, warn = false) {
  const li = h("li");
  const body = h("div");
  body.appendChild(h("span", "", main));
  if (note) body.appendChild(h("small", warn ? "report-warn" : "", note));
  li.append(icon(name, "report-li-icon"), body);
  return { li, body };
}

/** A control that only a mouse works: never in the Tab order, never takes focus on press, ignores clicks made by keys
 *  (Enter or Space on a focused control give a click with detail 0). */
function mouseOnly<T extends HTMLElement>(e: T, act: () => void): T {
  e.tabIndex = -1;
  e.addEventListener("mousedown", (ev) => ev.preventDefault());
  e.addEventListener("click", (ev) => { ev.stopPropagation(); if (ev.detail > 0) act(); });
  return e;
}

/** The view of one report: the same content the person always saw, with «Свернуть» in the head. */
function buildView(r: ReportView, at: number, of: number, answer: (a: ReportAnswer) => void, fold: () => void): HTMLElement {
  const box = h("div", "dlg report-dlg");
  box.setAttribute("role", "dialog");

  const head = h("div", "report-head");
  const titles = h("div", "report-titles");
  const from = t("report.from", { tab: r.tab }) + (of > 1 ? " · " + t("report.ofN", { n: at, m: of }) : "");
  titles.append(h("h2", "", t("report.title")), h("small", "", from));
  const shut = mouseOnly(h("button", "report-fold"), fold);
  shut.append(icon("fold"), h("span", "", t("report.fold")));
  shut.title = t("report.foldTip");
  head.append(icon("bug", "report-icon"), titles, shut);

  const what = h("div", "report-what");
  what.append(h("b", "", t("report.what")), h("span", "", gist(r)));

  const goes = h("ul", "report-list");
  goes.appendChild(item("text", t("report.textItem"), t(r.cut ? "report.cut" : "report.clean", { n: r.cut })).li);
  if (r.thumbs.length) {
    const shots = item("shot", t("report.shots", { n: r.thumbs.length }), t("report.shotsNote"), true);
    const row = h("div", "report-shots");
    for (const src of r.thumbs) { const img = document.createElement("img"); img.src = src; row.appendChild(img); }
    shots.body.appendChild(row);
    goes.appendChild(shots.li);
  }
  if (r.skipped) goes.appendChild(item("shot", t("report.skipped", { n: r.skipped })).li);
  goes.appendChild(item("meta", t("report.meta"), t("report.metaNote")).li);

  const full = h("details", "report-full");
  const sum = h("summary", "", t("report.showText"));
  sum.tabIndex = -1;
  sum.addEventListener("mousedown", (e) => e.preventDefault()); // unfolding the text does not take the focus either
  full.append(sum, h("pre", "report-text", r.text));

  // the head and the answer stay in sight: only the middle scrolls when the box is taller than the page
  const foot = h("div", "report-foot");
  const safe = h("p", "report-safe");
  safe.append(icon("lock"), h("span", "", t("report.noClick")));
  const bar = h("div", "confirm-bar");
  const yes = mouseOnly(h("button", "dlg-primary", t("report.send")), () => answer("yes"));
  const plain = r.thumbs.length ? mouseOnly(h("button", "dlg-secondary", t("report.sendNoShots")), () => answer("noShots")) : undefined;
  const no = mouseOnly(h("button", "dlg-secondary", t("report.dontSend")), () => answer("no"));
  bar.append(...[yes, plain, no].filter((b): b is HTMLElement => !!b));
  foot.append(safe, bar);

  const body = h("div", "report-body");
  body.append(h("p", "report-lead", t(r.kind === "user" ? "report.leadUser" : "report.leadAuto")), what,
    h("p", "report-sub", t("report.goes")), goes, full);
  full.addEventListener("toggle", () => { // unfolded: the text comes into view in a short page
    if ((full as HTMLDetailsElement).open)
      body.scrollBy({ top: full.getBoundingClientRect().top - body.getBoundingClientRect().top - 8, behavior: "smooth" });
  });
  box.append(head, body, foot);
  return box;
}

/** The reports waiting in one tab: the pill in its page, the badge on its tab, the view opened by a click. decide gets
 *  the person's answer and returns the outcome in English ("Sent to…" / "Not sent: …"); "" for Не отправлять. */
export class ReportNotice {
  private readonly list: Pending[] = [];
  /** Texts being prepared right now: a repeat that comes meanwhile is not queued twice either. */
  private readonly coming = new Set<string>();
  private readonly pill = h("div", "report-pill");
  private readonly pillText = h("span", "report-pill-t");
  private readonly pillN = h("span", "report-pill-n");
  private readonly badge = h("span", "report-tab");
  private back?: HTMLElement;
  /** Where the person was typing when the view opened: it gets the focus back if a click inside the view took it. */
  private was?: Element | null;
  private noteTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly page: HTMLElement, tabEl: HTMLElement, after: Element,
    private readonly decide: (token: string, a: ReportAnswer) => Promise<string>) {
    this.pill.hidden = this.badge.hidden = true;
    this.pill.setAttribute("role", "status");
    this.pill.append(icon("bug", "report-pill-i"), this.pillText, this.pillN);
    mouseOnly(this.pill, () => { if (this.list.length) this.open(); });
    this.badge.innerHTML = ICON.bug;
    this.badge.title = t("report.pillTip");
    this.badge.addEventListener("click", (e) => { if (e.detail > 0 && this.list.length) this.open(); }); // the tab's own mousedown shows the tab first
    page.appendChild(this.pill);
    after.after(this.badge);
    document.addEventListener("keydown", this.key, true);
  }

  /** Esc only folds the view of the shown tab; every other key goes where the person types, as if the view were not there. */
  private readonly key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.back || getComputedStyle(this.page).visibility === "hidden") return;
    e.preventDefault(); e.stopPropagation(); this.fold();
  };
  /** Its tab is closed. */
  dispose() { clearTimeout(this.noteTimer); document.removeEventListener("keydown", this.key, true); }

  /** false: the same text already waits (or is being prepared) in this tab. */
  reserve(raw: string): boolean {
    if (this.coming.has(raw) || this.list.some((p) => p.raw === raw)) return false;
    this.coming.add(raw);
    return true;
  }

  release(raw: string) { this.coming.delete(raw); }

  add(view: ReportView, token: string, raw: string) {
    this.coming.delete(raw);
    this.list.push({ view, token, raw });
    if (this.back) this.show(); else this.paint();
  }

  /** The pill and the badge as the queue is: hidden when nothing waits. */
  private paint() {
    const n = this.list.length;
    this.badge.hidden = !n;
    this.badge.dataset.n = n > 1 ? String(n) : "";
    if (this.noteTimer) return; // a short outcome line is on the pill
    this.pill.className = "report-pill";
    this.pill.hidden = !n || !!this.back;
    this.pillText.textContent = t("report.pill");
    this.pillN.textContent = n > 1 ? String(n) : "";
    this.pill.title = t("report.pillTip");
  }

  private open() {
    clearTimeout(this.noteTimer);
    this.noteTimer = undefined;
    this.was = document.activeElement;
    this.show();
  }

  /** The view of the first waiting report, over its tab's page only (the tab strip and other tabs stay usable). */
  private show() {
    const p = this.list[0];
    if (!p) return this.fold();
    const back = h("div", "dlg-back focus-confirm in-page report-back");
    back.appendChild(buildView(p.view, 1, this.list.length, (a) => void this.answer(p, a), () => this.fold()));
    // a press on the view's background or text does not move the focus away from where the person types (except in
    // the English text, which can be selected); a click outside the box folds it
    back.addEventListener("mousedown", (e) => { if (!(e.target as HTMLElement).closest(".report-text")) e.preventDefault(); });
    back.addEventListener("click", (e) => { if (e.target === back && e.detail > 0) this.fold(); });
    if (this.back) { this.back.replaceWith(back); back.classList.add("in"); }
    else { this.page.appendChild(back); requestAnimationFrame(() => back.classList.add("in")); }
    this.back = back;
    this.paint();
  }

  private fold() {
    const back = this.back;
    this.back = undefined;
    if (back) { back.classList.remove("in"); setTimeout(() => back.remove(), 160); }
    this.refocus();
    this.paint();
  }

  /** The focus back where the person was typing, if the view took it (a click into the English text). */
  private refocus() {
    const was = this.was, now = document.activeElement;
    if (was instanceof HTMLElement && was.isConnected && was !== now && (!now || now === document.body || this.page.contains(now)))
      was.focus({ preventScroll: true });
  }

  private async answer(p: Pending, a: ReportAnswer) {
    const i = this.list.indexOf(p);
    if (i < 0) return;
    this.list.splice(i, 1);
    if (this.list.length && this.back) this.show(); else this.fold();
    const out = await this.decide(p.token, a);
    if (a !== "no") this.note(out);
  }

  /** The outcome of a send, for a few seconds on the pill: sent, or why not. */
  private note(out: string) {
    const ok = out.startsWith("Sent"); // sendReport's words: "Sent to the Focus developers…" / "Not sent: …"
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => { this.noteTimer = undefined; this.paint(); }, ok ? 4000 : 9000);
    this.pill.className = "report-pill " + (ok ? "ok" : "fail");
    this.pill.hidden = !!this.back;
    this.pillText.textContent = ok ? t("report.sent")
      : t("report.notSent", { why: /too many/.test(out) ? t("report.whyLimit") : out.replace(/^Not sent:\s*/, "").replace(/\.$/, "") });
    this.pillN.textContent = "";
    this.pill.title = out;
  }
}
