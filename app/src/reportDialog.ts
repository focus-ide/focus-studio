// The person's yes for a Focus problem report. Read top down: what this is (Claude found a Focus failure and offers to
// send a report), what went wrong in one sentence of the person's language, which tab; what goes with it and what Focus
// cut out; the exact English text, folded; Отправить / Отправить без снимков / Не отправлять. Esc = Не отправлять. It
// lives in its tab's page, not over the whole window: other tabs stay at hand and the question waits in its tab.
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
};
const icon = (name: keyof typeof ICON, cls?: string) => { const s = h("span", cls); s.innerHTML = ICON[name]; return s; };

export interface ReportView { kind: string; tab: string; summary: string; text: string; cut: number; thumbs: string[]; skipped: number }
export type ReportAnswer = "yes" | "noShots" | "no";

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

export function confirmReport(r: ReportView, page: HTMLElement): Promise<ReportAnswer> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back lens-confirm in-page");
    const box = h("div", "dlg report-dlg");
    box.setAttribute("role", "alertdialog");

    const head = h("div", "report-head");
    const titles = h("div", "report-titles");
    titles.append(h("h2", "", t("report.title")), h("small", "", t("report.from", { tab: r.tab })));
    head.append(icon("bug", "report-icon"), titles);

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
    full.append(h("summary", "", t("report.showText")), h("pre", "report-text", r.text));

    // the head and the answer stay in sight: only the middle scrolls when the box is taller than the page
    const foot = h("div", "report-foot");
    const safe = h("p", "report-safe");
    safe.append(icon("lock"), h("span", "", t("report.noClick")));
    const bar = h("div", "confirm-bar");
    const yes = h("button", "dlg-primary", t("report.send"));
    const plain = r.thumbs.length ? h("button", "dlg-secondary", t("report.sendNoShots")) : undefined;
    const no = h("button", "dlg-secondary", t("report.dontSend"));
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
    back.appendChild(box);
    page.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    const done = (v: ReportAnswer) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || getComputedStyle(back).visibility === "hidden") return; // its tab is not the shown one
      e.preventDefault(); e.stopPropagation(); done("no");
    };
    document.addEventListener("keydown", key, true);
    yes.addEventListener("click", () => done("yes"));
    plain?.addEventListener("click", () => done("noShots"));
    no.addEventListener("click", () => done("no"));
    no.focus();
  });
}
