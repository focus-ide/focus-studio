// A picture from the disk in the window: its address, and the look at it over the whole page of the tab.
import { h } from "./helpers.js";
import { t } from "./i18n.js";

export const fileUrl = (p: string) => "file:///" + encodeURI(p.replace(/\\/g, "/").replace(/^\/+/, "")).replace(/#/g, "%23").replace(/\?/g, "%3F");

/** Large over the page; a click or Esc closes it. */
export function viewPicture(page: HTMLElement, file: string) {
  const back = h("div", "chat-view");
  const img = document.createElement("img");
  img.src = fileUrl(file);
  back.title = t("chat.closeImage");
  back.appendChild(img);
  const close = () => { document.removeEventListener("keydown", key, true); back.remove(); };
  const key = (e: KeyboardEvent) => {
    if (!back.isConnected) { close(); return; } // its tab is closed
    if (e.key !== "Escape" || getComputedStyle(back).visibility === "hidden") return;
    e.preventDefault(); e.stopPropagation(); close();
  };
  back.addEventListener("click", close);
  document.addEventListener("keydown", key, true);
  page.appendChild(back);
}
