// The "+" of the tab bar: whom to settle in a new tab, a project or a branch, an earlier tab.
import type { MemberKind } from "../tabTypes.js";
import { api } from "./boot.js";
import { duoProjectMenu, fmtWhen, importDuo, type DuoProject, type DuoProjectHost } from "./duoProjects.js";
import { h, samePath } from "./helpers.js";
import { t } from "./i18n.js";
import { menuRows, popup } from "./members.js";
import { chooseBranch } from "./projectsDialog.js";
import { activate, current, openTab, pages } from "./tabs.js";

/** A new tab in a project, on a branch, as a review, or an earlier tab - chosen in the projects window. */
export async function projectTab(onlyEarlier = false) {
  const pick = await chooseBranch(api, onlyEarlier ? undefined : current?.info.repo, false, onlyEarlier);
  if (pick?.home) openHome(pick.home);
  else if (pick?.repo) await openTab({ repo: pick.repo, branch: pick.branch, newBranch: pick.newBranch, review: pick.review || undefined });
}

/** An earlier tab by its folder: gone to when open, else opened again (its chat, board, frames and AIs come back). */
function openHome(home: string) {
  const open = [...pages.values()].find((p) => samePath(p.info.home, home));
  if (open) activate(open); else void openTab({ home });
}

/** The actions of a tab's folder from a tab's own menu and the "+" list: the same as in the projects window. */
export const tabHost: DuoProjectHost = { open: (p) => openHome(p.dir), changed: () => { /* the list is read anew the next time it opens */ } };

const EARLIER = 6; // rows of earlier tabs in the menu
const plusBtn = document.getElementById("plus")!;
export function wirePlusMenu() {
  plusBtn.addEventListener("click", () => {
    const r = plusBtn.getBoundingClientRect();
    popup(r.left, r.bottom + 4, (close) => {
      const box = h("div"), kind = (k: MemberKind) => () => void openTab({ kind: k });
      const list = h("div", "plus-earlier");
      list.append(h("div", "head", t("menu.earlier")));
      const row = (title: string, note: string, go: () => void, menu?: (x: number, y: number) => void) => {
        const b = h("button");
        b.append(h("span", "ds-title", title), ...(note ? [h("span", "ds-note", note)] : []));
        b.title = title;
        b.addEventListener("click", () => { close(); go(); });
        if (menu) b.addEventListener("contextmenu", (e) => { e.preventDefault(); close(); menu(e.clientX, e.clientY); });
        list.append(b);
      };
      box.append(menuRows([
        { kind: "claude", text: t("menu.claude"), tip: t("menu.claudeTip"), run: kind("claude") },
        { kind: "codex", text: t("menu.codex"), tip: t("menu.codexTip"), run: kind("codex") },
        { text: t("menu.projects"), tip: t("menu.projectsTip"), run: () => void projectTab() },
      ], close), list);
      void api.duoProjects().catch(() => [] as DuoProject[]).then((all) => {
        if (!box.isConnected) return;
        for (const p of [...all].sort((a, b) => b.at - a.at).slice(0, EARLIER)) {
          const open = [...pages.values()].some((x) => samePath(x.info.home, p.dir));
          row(p.title, open ? t("menu.duoOpen") : fmtWhen(p.at), () => openHome(p.dir), (x, y) => duoProjectMenu(api, { ...p, open }, x, y, tabHost));
        }
        if (all.length > EARLIER) row(t("menu.duoAll"), "", () => void projectTab(true));
        row(t("duo.import"), "", () => void importDuo(api, tabHost)); // a tab exported on another computer
      });
      return box;
    }, "plus-menu");
  });
}
