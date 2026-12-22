// Hooks for Focus's self-test (--screenshot): the main process calls them from outside the window.
import type { FrameKind, FrameSet } from "../tabTypes.js";
import { api, setWindowSkin } from "./boot.js";
import { chooseBranch } from "./projectsDialog.js";
import { openSettings } from "./settings.js";
import { contrastReport, skinList } from "./skins.js";
import { activate, current, openTab, pages } from "./tabs.js";
import { player } from "./windowState.js";

export function wireSelftest() {
  (window as any).__focusSettings = () => openSettings(api);
  api.onSelftest((what, arg) => {
    if (what === "new-tab") void openTab(current?.info.repo ? { repo: current.info.repo } : {});
    if (what === "activate" && arg) { const t = pages.get(arg); if (t) activate(t); }
  });
  (window as any).__focusSelect = (id: string) => { current?.frames.open("map", "focus"); return current?.map.selectForTest(id); };
  (window as any).__focusProjects = () => void chooseBranch(api);
  (window as any).__focusCards = (id: string) => pages.get(id)?.changeCards() ?? -1;
  /** Opens a frame on the active tab (the panel tool without an AI). */
  (window as any).__focusPanel = (kind: FrameKind) => current?.frames.open(kind, "focus");
  (window as any).__focusSet = (set: FrameSet, by = "focus") => current?.frames.choose(set, by);
  api.onSelftestInput((m) => void pages.get(m.tab)?.chat.fillAndSend(m.text, m.image));
  // the YouTube player (open a link, read its state).
  (window as any).__focusYt = { open: (u: string) => player.open(u), probe: () => player.probe() };
  (window as any).__focusCardStatus = (id: string) => pages.get(id)?.cardStatus() ?? "";
  // wear a skin on the active tab; contrast of the main texts of the active page.
  (window as any).__focusSkin = (id: string) => {
    if (!current || !skinList().some((s) => s.id === id)) return false;
    current.setSkin(id);
    setWindowSkin(current.skin);
    return true;
  };
  (window as any).__focusContrast = () => contrastReport(document, [
    ["tab", ".tab.on .name"], ["gitTitle", ".page.on .gp-title"], ["gitFile", ".page.on .gp .files-name"], ["gitDir", ".page.on .gp .files-dir"],
    ["gitHead", ".page.on .files-head span"], ["member", ".page.on .mem-cell .mem-name"], ["limits", ".page.on .mem-limits .lim"],
    ["input", ".page.on .chat-input"], ["sendBtn", ".page.on .chat-send"], ["msgUser", ".page.on .from-user .chat-text"], ["msgAi", ".page.on .from-ai .chat-text"],
    ["viewBtn", ".page.on .views button.on"], ["status", ".page.on .status"], ["selection", ".page.on .selection"], ["mapTitle", ".page.on .lcm-title"], ["mapSub", ".page.on .lcm-sub"],
  ]);
}
