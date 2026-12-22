// Header summary: a yellow chip "1 waiting" (click - the next tab that waits for you), grey "2 working"; empty when idle.
import { t } from "./i18n.js";
import { activate, current, pages } from "./tabs.js";

const stateSum = document.createElement("div");
stateSum.id = "claude-sum";
const waitChip = document.createElement("button");
waitChip.className = "cs-wait";
const busySum = document.createElement("span");

export function wireStateSummary() {
  document.getElementById("tabbar")!.insertBefore(stateSum, document.getElementById("update"));
  waitChip.title = t("cl.goWait");
  waitChip.addEventListener("click", () => {
    const all = [...pages.values()], waiting = all.filter((p) => p.state() === "wait");
    if (!waiting.length) return;
    // the next waiting tab after the current one (in tab order), so repeated clicks walk through all of them
    const from = current ? all.indexOf(current) : -1;
    const next = waiting.find((p) => all.indexOf(p) > from) ?? waiting[0];
    if (next !== current) activate(next);
  });
}

export function stateSummary() {
  const all = [...pages.values()];
  const busy = all.filter((p) => p.state() === "busy").length, wait = all.filter((p) => p.state() === "wait").length;
  waitChip.textContent = wait ? t("cl.sumWait", { n: wait }) : "";
  busySum.textContent = busy ? t("cl.sumBusy", { n: busy }) : "";
  stateSum.replaceChildren(...(wait ? [waitChip] : []), ...(busy ? [busySum] : []));
}
