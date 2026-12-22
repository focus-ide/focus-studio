// The button with the sets of frames (src/window/frames.ts): a menu of small schemes of the page. A set the person picks stays, the
// AIs only propose another; the row below gives the choice back to them.
import { SETS, SET_IDS, type Frames } from "./frames.js";
import { t } from "./i18n.js";
import { popup } from "./members.js";

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export function setsMenu(btn: HTMLElement, frames: () => Frames | undefined) {
  // a press on the button closes an open menu before its click comes: that click does not open it again
  let was = false;
  window.addEventListener("pointerdown", (e) => { was = btn.contains(e.target as Node) && !!document.querySelector(".sets-menu"); }, true);
  btn.addEventListener("click", () => {
    const f = frames(), r = btn.getBoundingClientRect();
    if (!f || was) return;
    popup(r.right, r.bottom + 4, (close) => {
      const box = h("div", "sets"), { set, locked } = f.info;
      for (const id of SET_IDS) {
        const tile = h("button", "set-tile" + (id === set ? " on" : "")), scheme = h("span", "set-scheme" + (f.chatLeft ? " chat-left" : ""));
        const { git, big } = SETS[id], middle = h("span", "set-mid");
        middle.append(...big.map((k) => h("i", `s-${k}`)));
        // git keeps to the edge away from the chat
        const row = [...(git ? [h("i", "s-git")] : []), middle, h("i", "s-chat")];
        scheme.append(...(f.chatLeft ? row.reverse() : row));
        tile.append(scheme, h("span", "set-name", t(`set.${id}`)));
        tile.addEventListener("click", () => { close(); f.choose(id, "user"); });
        box.append(tile);
      }
      const free = h("button", "sets-free" + (locked ? "" : " on"), t("frames.auto"));
      free.title = t("frames.autoTip");
      free.addEventListener("click", () => { close(); f.release(); });
      box.append(free);
      return box;
    }, "sets-menu");
  });
}
