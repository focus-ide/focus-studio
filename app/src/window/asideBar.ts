// The line above a tab's chat after a jump that set changes aside in git stash: how many files, under what name, and the
// buttons Take, Discard and ×.
import type { JumpAside } from "../bridge.js";
import { api } from "./boot.js";
import { showError } from "./confirmDialogs.js";
import { h, named } from "./helpers.js";
import { t } from "./i18n.js";
import type { TabPage } from "./tabPage.js";

export class AsideBar {
  readonly root = h("div", "jump-bar");
  private aside?: JumpAside;

  constructor(private readonly page: TabPage) {}

  /** A jump set aside the main folder's changes of no tab: the bar says how many and the stash name, Take / Discard. */
  set(a: JumpAside) { this.aside = a; this.draw(); }

  private draw() {
    const bar = this.root, a = this.aside;
    bar.replaceChildren();
    bar.classList.toggle("show", !!a);
    if (!a) return;
    const button = (text: string, fn: (b: HTMLButtonElement) => void, cls = "gp-btn") => {
      const b = h("button", cls, text) as HTMLButtonElement;
      b.addEventListener("click", () => fn(b));
      return b;
    };
    const act = (how: "take" | "drop", b: HTMLButtonElement) => {
      b.disabled = true;
      void api.asideDo(this.page.info.id, a.sha, how).then((r) => {
        if (r) { b.disabled = false; void showError(r.message, r.details); return; }
        if (this.aside === a) { this.aside = undefined; this.draw(); }
        void this.page.files.refresh();
      });
    };
    // "Discard" asks once more on the button itself (no window): the changes would be gone for good
    let armed = 0;
    const hide = button("×", () => { this.aside = undefined; this.draw(); }, "gp-btn jump-close");
    named(hide, t("tab.asideHide"));
    bar.append(h("span", "jump-text", t("tab.asideText", { n: String(a.files), label: a.label })),
      button(t("tab.asideTake"), (b) => act("take", b)),
      button(t("tab.asideDrop"), (b) => {
        if (Date.now() - armed < 4000) { act("drop", b); return; }
        armed = Date.now();
        b.textContent = t("tab.asideDropSure");
        setTimeout(() => { if (b.isConnected && !b.disabled) b.textContent = t("tab.asideDrop"); }, 4000);
      }),
      hide);
  }
}
