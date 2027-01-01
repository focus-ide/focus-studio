// A small copy icon, under a message and on a picture of a chat.
import { h } from "./helpers.js";
import { t } from "./i18n.js";

const COPY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.6"/><path d="M10.5 3.2V3A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.3"/></svg>';
const CHECK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8.5 3 3 7-7"/></svg>';

/** copy: does it, false when it did not work; after a copy the button says so for a moment. */
export function copyButton(cls: string, tip: string, copy: () => Promise<boolean>): HTMLElement {
  const b = h("button", cls);
  b.innerHTML = COPY;
  b.title = tip;
  let timer: number | undefined;
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    void copy().catch(() => false).then((ok) => {
      if (!ok) return;
      b.classList.add("done");
      b.innerHTML = CHECK;
      b.appendChild(h("span", "chat-copied", t("chat.copied")));
      clearTimeout(timer);
      timer = window.setTimeout(() => { b.classList.remove("done"); b.innerHTML = COPY; }, 1400);
    });
  });
  return b;
}
