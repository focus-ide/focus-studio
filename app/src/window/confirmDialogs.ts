// The small windows over the page: an error, a yes/no question, and the question before files' changes are thrown away.
import type { FileEntry } from "./filesPanel.js";
import { h } from "./helpers.js";
import { t } from "./i18n.js";

/** Focus-style error: a plain sentence; git's own words folded under "Details". */
export function showError(message: string, details?: string): Promise<void> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm");
    const box = h("div", "dlg");
    box.appendChild(h("p", "dlg-msg", message));
    if (details) {
      const more = h("details", "dlg-details");
      more.append(h("summary", "", t("common.details")), h("pre", "", details));
      box.appendChild(more);
    }
    const bar = h("div", "confirm-bar");
    const ok = h("button", "dlg-primary", t("common.ok"));
    bar.appendChild(ok);
    box.appendChild(bar);
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    const done = () => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); done(); } };
    document.addEventListener("keydown", key, true);
    ok.addEventListener("click", done);
    ok.focus();
  });
}

/** Focus-style question: title, a short explanation ("" = none), Yes / No; Esc or a click outside = No. */
export function confirmYesNo(title: string | Node, text: string, more?: Node): Promise<boolean> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm");
    const box = h("div", "dlg");
    const bar = h("div", "confirm-bar");
    const yes = h("button", "dlg-primary", t("common.yes"));
    const no = h("button", "dlg-secondary", t("common.no"));
    bar.append(yes, no);
    const head = h("h2");
    head.append(title);
    box.append(head, ...(text ? [h("p", "dlg-note", text)] : []), ...(more ? [more] : []), bar);
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    const done = (v: boolean) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); } };
    document.addEventListener("keydown", key, true);
    yes.addEventListener("click", () => done(true));
    no.addEventListener("click", () => done(false));
    back.addEventListener("mousedown", (e) => { if (e.target === back) done(false); });
    no.focus();
  });
}

/** Focus-style confirmation: list of files (new ones "will be deleted"), Yes / No, Esc = No; peek gives a row its diff popup. */
export function confirmRevert(title: string, files: FileEntry[], peek?: (row: HTMLElement, f: FileEntry) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm");
    const box = h("div", "dlg");
    box.appendChild(h("h2", "", title));
    const list = h("div", "confirm-list");
    for (const f of files.slice(0, 400)) {
      const row = h("div", "confirm-row");
      row.append(h("span", "confirm-path", f.path));
      peek?.(row, f);
      if (f.status === "?" || f.status === "A") row.append(h("span", "confirm-del", t("confirm.willDelete")));
      list.appendChild(row);
    }
    if (files.length > 400) list.appendChild(h("div", "confirm-more", t("confirm.more", { n: files.length - 400 })));
    const bar = h("div", "confirm-bar");
    const yes = h("button", "dlg-primary danger", t("common.yes"));
    const no = h("button", "dlg-secondary", t("common.no"));
    bar.append(yes, no);
    box.append(list, bar);
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    const done = (v: boolean) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
    };
    document.addEventListener("keydown", key, true);
    yes.addEventListener("click", () => done(true));
    no.addEventListener("click", () => done(false));
    back.addEventListener("mousedown", (e) => { if (e.target === back) done(false); });
    no.focus();
  });
}
