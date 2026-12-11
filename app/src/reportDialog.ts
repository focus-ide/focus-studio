// The person's yes for a Focus problem report: the exact text that will go (already cleaned by Focus), what goes with
// it, the screenshots; Да / Да, без скриншотов / Нет. Esc = Нет. It lives in its tab's page, not
// over the whole window: other tabs stay at hand and the question waits in its tab.
import { t } from "./i18n.js";

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export interface ReportView { kind: string; tab: string; text: string; cut: number; thumbs: string[]; skipped: number }
export type ReportAnswer = "yes" | "noShots" | "no";

export function confirmReport(r: ReportView, page: HTMLElement): Promise<ReportAnswer> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back lens-confirm in-page");
    const box = h("div", "dlg report-dlg");
    box.append(
      h("h2", "", t(r.kind === "user" ? "report.titleUser" : "report.titleAuto")),
      h("p", "dlg-note", t("report.from", { tab: r.tab })),
      h("pre", "report-text", r.text),
      h("p", "dlg-note", t(r.cut ? "report.cut" : "report.clean", { n: r.cut })),
    );
    if (r.thumbs.length) {
      const shots = h("div", "report-shots");
      for (const src of r.thumbs) { const img = document.createElement("img"); img.src = src; shots.appendChild(img); }
      box.append(h("p", "dlg-note report-warn", t("report.shots", { n: r.thumbs.length })), shots);
    }
    if (r.skipped) box.appendChild(h("p", "dlg-note", t("report.skipped", { n: r.skipped })));
    const bar = h("div", "confirm-bar");
    const yes = h("button", "dlg-primary", t("common.yes"));
    const plain = r.thumbs.length ? h("button", "dlg-secondary", t("report.noShots")) : undefined;
    const no = h("button", "dlg-secondary", t("common.no"));
    bar.append(...[yes, plain, no].filter((b): b is HTMLElement => !!b));
    box.appendChild(bar);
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
