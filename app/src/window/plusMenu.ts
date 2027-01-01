// The "+" of the tab bar: which AIs to settle in a new tab, a template, an earlier tab, a tab from an archive.
import type { TemplateName } from "../bridge.js";
import type { MemberKind, StartChoices } from "../tabTypes.js";
import { api } from "./boot.js";
import { earlierTabMenu, fmtWhen, importTab, showEarlierTabs, type EarlierTab, type EarlierTabHost } from "./earlierTabs.js";
import { h, samePath } from "./helpers.js";
import { t } from "./i18n.js";
import { familyName } from "./llmIcons.js";
import { menuRows, popup, sideMenu, type MenuItem } from "./members.js";
import { aiItems, startChoices } from "./pickAi.js";
import { subLine, subWord } from "./subs.js";
import { activate, openTab, pages } from "./tabs.js";

/** An earlier tab by its folder: gone to when open, else opened again (its chat, board, frames and AIs come back). */
const pageOf = (home: string) => [...pages.values()].find((p) => samePath(p.info.home, home));
function openHome(home: string) {
  const open = pageOf(home);
  if (open) activate(open); else void openTab({ home });
}

/** The actions of a tab's folder from its own menu, the "+" menu and the list of all earlier tabs. */
export const tabHost: EarlierTabHost = { open: (p) => openHome(p.dir), close: async (p) => { await pageOf(p.dir)?.close(true); }, busy: (p) => pageOf(p.dir)?.busyNames() ?? "", page: (p) => pageOf(p.dir)?.exporting,
  changed: () => { /* the list is read anew the next time it opens */ } };

const TIP: Record<MemberKind, string> = { claude: "menu.claudeTip", codex: "menu.codexTip", gemini: "menu.geminiTip", grok: "menu.grokTip" };
/** What a new tab can start with. teams: the AIs that worked together, one of each kind or subscription; ais: one AI. */
export function newTabItems(c: StartChoices): { teams: MenuItem[]; ais: MenuItem[] } {
  return {
    teams: c.teams.map((ais) => ({ ais, tip: t("menu.teamTip", { names: ais.map((x) => familyName(x.kind) + subWord(x)).join(", ") }), run: () => openTab({ ais }) })),
    ais: aiItems(api, c, (ai) => ({ ais: [ai], tip: [t(TIP[ai.kind]), subLine(ai)].filter(Boolean).join("\n"), run: () => openTab({ kind: ai.kind, sub: ai.sub }) })),
  };
}

/** The row "Templates" and what comes out beside it: those that come with Focus, the person's own, a new one. */
function templateRow(l: { ready: TemplateName[]; own: TemplateName[] }, close: () => void): HTMLElement {
  const box = h("div", "mem-menu-rows"), row = h("button", "more", t("template.menu"));
  const rows = (list: TemplateName[]) => menuRows(list.map(({ name, about }) => ({ text: name, tip: about || undefined, run: () => openTab({ template: name }) })), close);
  sideMenu(row, () => {
    const out = h("div");
    out.append(...[l.ready, l.own].filter((x) => x.length).map(rows), menuRows([
      { text: t("template.menuNew"), tip: t("template.menuNewTip"), run: () => openTab({ template: "" }) },
      { text: t("template.menuFolder"), run: () => api.templateFolder() },
    ], close));
    return out;
  }, "template-menu");
  box.append(row);
  return box;
}

const EARLIER = 6; // rows of earlier tabs in the menu
const plusBtn = document.getElementById("plus")!;
export function wirePlusMenu() {
  plusBtn.addEventListener("click", () => void Promise.all([startChoices(api), api.templateList().catch(() => ({ ready: [], own: [] }))]).then(([c, templates]) => {
    const r = plusBtn.getBoundingClientRect(), { teams, ais } = newTabItems(c);
    popup(r.left, r.bottom + 4, (close) => {
      const box = h("div");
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
      box.append(...(teams.length ? [menuRows(teams, close)] : []), menuRows(ais, close), templateRow(templates, close), list);
      void api.earlierTabs().catch(() => [] as EarlierTab[]).then((all) => {
        if (!box.isConnected) return;
        for (const p of [...all].sort((a, b) => b.at - a.at).slice(0, EARLIER)) {
          const open = [...pages.values()].some((x) => samePath(x.info.home, p.dir));
          row(p.title, open ? t("menu.earlierOpen") : fmtWhen(p.at), () => openHome(p.dir), (x, y) => earlierTabMenu(api, { ...p, open }, x, y, tabHost));
        }
        if (all.length > EARLIER) row(t("menu.earlierAll"), "", () => showEarlierTabs(api, tabHost));
        row(t("transfer.import"), "", () => void importTab(api, tabHost)); // a tab exported on another computer
      });
      return box;
    }, "plus-menu");
  }));
}
