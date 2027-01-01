// A picture from the disk in the window: its address, and the look at it over the whole page of the tab.
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import { markPlace } from "./marking.js";
import { menuOpen, pictureMenu } from "./pictureMenu.js";

export const fileUrl = (p: string) => "file:///" + encodeURI(p.replace(/\\/g, "/").replace(/^\/+/, "")).replace(/#/g, "%23").replace(/\?/g, "%3F");

/** Large over the page; a click or Esc closes it. */
export function viewPicture(page: HTMLElement, file: string) {
  const back = h("div", "chat-view");
  const img = document.createElement("img");
  img.src = fileUrl(file);
  back.title = t("chat.closeImage");
  back.appendChild(img);
  const off = markPlace(page, { box: back, over: true, rect: () => img.getBoundingClientRect(), about: () => ({ what: "", paths: [file] }) });
  const close = () => { document.removeEventListener("keydown", key, true); off(); back.remove(); };
  const key = (e: KeyboardEvent) => {
    if (!back.isConnected) { close(); return; } // its tab is closed
    if (e.key !== "Escape" || menuOpen() || getComputedStyle(back).visibility === "hidden" || page.querySelector(".mark-window")) return;
    e.preventDefault(); e.stopPropagation(); close();
  };
  back.addEventListener("click", close);
  pictureMenu(img, () => file);
  document.addEventListener("keydown", key, true);
  page.appendChild(back);
}
