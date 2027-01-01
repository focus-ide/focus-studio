// The right button on a picture: the picture itself onto the clipboard, or a link to its file. Such a link, pasted under a message, puts the picture there with no copy
// of it made (attached.ts); anywhere else it is the file's path.
import type { FocusApi } from "../bridge.js";
import { showError } from "./confirmDialogs.js";
import { copyText, h } from "./helpers.js";
import { t } from "./i18n.js";
import { menuRows, popup } from "./members.js";

const api = () => (window as unknown as { focusApi: Pick<FocusApi, "chatCopyImage"> }).focusApi; // (not from boot.ts: the parts of the window that import this one are built for the tests too)
let link = "";
/** The picture's file, when what is pasted is the link that was copied here last. */
export const pastedLink = (text: string) => (link && text.trim() === link ? link : "");
/** A menu is open over the page: Esc is for it. */
export const menuOpen = () => !!document.querySelector(".mem-menu");

/** file: which picture is under the mouse, "": none. */
export function pictureMenu(el: HTMLElement, file: (e: MouseEvent) => string) {
  el.addEventListener("contextmenu", (e) => {
    const f = file(e);
    if (!f) return;
    e.preventDefault();
    e.stopPropagation();
    popup(e.clientX, e.clientY, (close) => {
      const rows = menuRows([
        { text: t("pics.copy"), run: async () => { if (!await api().chatCopyImage(f).catch(() => false)) void showError(t("pics.notCopied")); } },
        { text: t("pics.copyLink"), run: async () => { if (await copyText(f)) link = f; else void showError(t("pics.notCopied")); } },
      ], close), under = h("div", "pic-under"); // a click past the menu closes it alone, not the picture under it
      for (const k of ["click", "contextmenu"]) under.addEventListener(k, (x) => { x.preventDefault(); x.stopPropagation(); close(); });
      rows.append(under);
      return rows;
    });
  });
}
