// Header summary: a yellow chip "1 waiting" (click - the next tab that waits for you), grey "2 working", the expert an AI outside of Focus asks now (click - the consultation); empty when idle.
import { Consults, goes } from "./consults.js";
import { t } from "./i18n.js";
import { OUTSIDE } from "./outsideExperts.js";
import { activate, current, pages } from "./tabs.js";

/** The consultations of the AIs outside of Focus: they belong to no tab. */
export const outside = new Consults(OUTSIDE, document.body);
const outsideNow = () => { const open = outside.all().filter((x) => goes(x.a)); return open.find((x) => x.a.state === "thinking") ?? open[0]; };

const stateSum = document.createElement("div");
stateSum.id = "claude-sum";
const waitChip = document.createElement("button");
waitChip.className = "cs-wait";
const busySum = document.createElement("span");
const outChip = document.createElement("button");
outChip.className = "cs-out";

export function wireStateSummary() {
  outside.onChange = stateSummary;
  window.addEventListener("focus-outside-open", (e) => outside.open((e as CustomEvent<number>).detail)); // (a line of the settings)
  outChip.addEventListener("click", () => { const now = outsideNow(); if (now) outside.open(now.a.no); });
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
  const out = outsideNow();
  outChip.textContent = out ? t("cl.sumOutside", { expert: out.c.expert.name }) : "";
  outChip.title = out ? t("cons.title", { who: out.c.by.name, expert: out.c.expert.name }) : "";
  stateSum.replaceChildren(...(wait ? [waitChip] : []), ...(busy ? [busySum] : []), ...(out ? [outChip] : []));
}
