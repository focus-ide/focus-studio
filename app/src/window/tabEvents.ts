// What the main process tells about the tabs: each word goes to its tab's page.
import type { AllLimits, SubInfo } from "../tabTypes.js";
import { api } from "./boot.js";
import { showError } from "./confirmDialogs.js";
import { showEmpty } from "./emptyScreen.js";
import { askStrange } from "./flow/flowStrange.js";
import { holdMarks } from "./marking.js";
import { OUTSIDE } from "./outsideExperts.js";
import { outside } from "./stateSummary.js";
import { setSubs } from "./subs.js";
import { activate, current, earlyReady, pages } from "./tabs.js";

/** The accounts' limits: one snapshot for the app. */
export let limits: AllLimits = {};
function gotLimits(l: AllLimits | null) {
  limits = l ?? {};
  for (const p of pages.values()) p.members.setLimits(limits);
}

/** The AIs' subscriptions: their icons and names stand wherever an AI is chosen or shown. */
function gotSubs(list: SubInfo[]) {
  setSubs(list);
  for (const p of pages.values()) p.members.subsChanged();
  if (!document.getElementById("empty")!.hidden) void showEmpty(); // the start screen offers them
}

export function wireTabEvents() {
  api.onSubs(gotSubs);
  void api.subsGet().then(gotSubs).catch(() => undefined);
  api.onTabMoved((info) => pages.get(info.id)?.moved(info));
  // A background fetch or an AI's git moved refs: panels of that repository's tabs re-read git (hidden ones too).
  api.onPanelsRefresh((ids) => { for (const id of ids) void pages.get(id)?.files.refresh(); });
  api.onTabReady((info) => { const p = pages.get(info.id); if (p) p.tabReady(info); else earlyReady.set(info.id, info); });
  api.onTabJump((_id, error) => void showError(error.message, error.details));
  api.onBranchWay((ids, way, over) => { for (const id of ids) pages.get(id)?.branchWay(way, over); });
  api.onLimits((l) => gotLimits(l));
  void api.limitsGet().then((l) => gotLimits(l));
  // the AIs, their consoles, the chat, the result
  api.onMembers((id, list) => pages.get(id)?.setMembers(list));
  api.onMemberState((id, mid, st) => pages.get(id)?.setMember(mid, st));
  api.onMemberData((id, mid, d) => pages.get(id)?.memberData(mid, d));
  api.onMemberExit((id, mid, code) => pages.get(id)?.memberExit(mid, code));
  api.onMemberReset((id, mid) => pages.get(id)?.memberReset(mid));
  api.onChatMsg((id, m) => pages.get(id)?.message(m));
  api.onGrabKey((held) => { holdMarks(held ? current?.root : undefined); });
  api.onBoardHand((no, id, ids) => void (pages.get(id)?.board.hand(ids) ?? Promise.resolve({ error: "" })).catch((e) => ({ error: String(e) })).then((x) => api.boardHanded(no, x)));
  api.onFlow((id, shot, front) => { const p = pages.get(id); p?.setFlow(shot, front); if (p) askStrange(api, id, p.info.title || p.info.id, shot); });
  api.onFlowTime((id, no, time) => pages.get(id)?.flow.worked(no, time));
  api.onResult((id, info) => pages.get(id)?.result.show(info));
  api.onResultReload((id, files) => pages.get(id)?.result.reload(false, files));
  // a click on a tab's notification; the person back at the window sees the tab that is in front
  api.onTabShow((id) => { const p = pages.get(id); if (p) activate(p); });
  window.addEventListener("focus", () => current?.came());
  api.onTabTitle((id, title) => pages.get(id)?.setTitle(title));
  api.onMembersPaused((id, p) => pages.get(id)?.members.setPaused(p));
  api.onAutoHolds((id, a) => pages.get(id)?.members.setHolds(a));
  api.onAlarms((id, list) => pages.get(id)?.alarms.set(list));
  api.onConsults((id, list) => (id === OUTSIDE ? outside : pages.get(id)?.consults)?.set(list));
}
