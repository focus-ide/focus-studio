// The tabs with no room in the bar (tabStrip.ts packs them): the button "5 more" before "+" and its list. A click on a row
// goes to that tab, and it stands in the bar's last place.
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import { popup } from "./members.js";
import type { TabPage } from "./tabPage.js";
import type { TabStrip } from "./tabStrip.js";

const WIDTH = 230;
/** Something new in it: changes on its map, an AI that waits for the person or is done. */
const hasNews = (el: HTMLElement) => el.classList.contains("fresh") || el.dataset.cl === "wait" || el.dataset.cl === "done" || (!!el.dataset.moved && !el.dataset.moved.endsWith("%"));

export function moreTabs(btn: HTMLElement, strip: TabStrip, pageOf: (el: HTMLElement) => TabPage | undefined, go: (p: TabPage) => void) {
  const words = btn.querySelector("span")!;
  let packed: HTMLElement[] = [];
  strip.onPacked = (list) => {
    packed = list;
    const text = list.length ? t("tabs.more", { n: list.length }) : "", news = list.some(hasNews);
    // the bar is laid out again after every change in it: only a real one is written
    if (btn.hidden !== !text) btn.hidden = !text;
    if (words.textContent !== text) words.textContent = text;
    if (btn.classList.contains("fresh") !== news) btn.classList.toggle("fresh", news);
  };
  // a press on the button closes an open menu before its click comes: that click does not open it again
  let was = false;
  window.addEventListener("pointerdown", (e) => { was = btn.contains(e.target as Node) && !!document.querySelector(".more-menu"); }, true);
  btn.addEventListener("click", () => {
    if (was || !packed.length) return;
    const r = btn.getBoundingClientRect();
    const look: (() => void)[] = [];
    popup(r.right - WIDTH, r.bottom + 3, (close) => {
      const box = h("div", "mem-menu-rows");
      for (const el of packed) {
        const p = pageOf(el);
        if (!p) continue;
        const row = h("button", hasNews(el) ? "fresh" : ""), bar = h("i", "more-bar");
        bar.style.background = el.style.getPropertyValue("--tab-accent");
        const moved = h("small", "", el.dataset.moved); // how far its export is
        row.append(bar, h("span", "", p.title), moved, h("i", "more-dot"));
        look.push(() => { moved.textContent = el.dataset.moved ?? ""; });
        row.title = el.title;
        row.addEventListener("click", () => { close(); if (!p.closed) go(p); });
        box.append(row);
      }
      const tick = setInterval(() => { if (box.isConnected) look.forEach((fn) => fn()); else clearInterval(tick); }, 500);
      return box;
    }, "more-menu");
  });
}
