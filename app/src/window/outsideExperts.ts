// Settings -> Experts, its last part: the access for AIs outside of Focus - the switch, the help to copy, their latest questions. (Their consultations belong to no tab: stateSummary.ts has them and shows one.)
import type { Consult, ConsultAsk, ExpertsApi } from "../expertTypes.js";
import { mmss } from "./clips.js";
import { showError } from "./confirmDialogs.js";
import { brief, copyText, h, words } from "./helpers.js";
import { lang, t } from "./i18n.js";
import { llmIcon } from "./llmIcons.js";

/** Under it the main process tells of them, where a tab's id stands else. */
export const OUTSIDE = "outside";

let access: boolean | undefined, asked: Consult[] = [];
/** The list on the screen now. */
let hear: (() => void) | undefined, listening = false;
const got = (l: Consult[]) => { asked = l; hear?.(); };
/** The part of the page. on: a switch as the experts have it. */
export function outsidePart(api: ExpertsApi, onOff: (on: boolean, name: string, set: (on: boolean) => Promise<unknown>) => HTMLElement): HTMLElement {
  const el = h("div", "xp-outside"), box = h("div", "xp"), top = h("div", "xp-top"), txt = h("span", "xp-txt"), copy = h("button", "dlg-secondary small sub-add", t("exp.outsideCopy")), list = h("div", "xp-asks");
  const name = t("exp.outside"), sw = h("span");
  let shown: boolean | undefined;
  const draw = (on: boolean) => { if (on === shown) return; shown = on; sw.replaceChildren(onOff(on, name, (v) => { access = shown = v; return api.outsideSwitch(v); })); };
  txt.append(h("b", "", t("exp.outsideAllow")), h("small", "", t("exp.outsideNote")));
  top.append(txt, sw);
  box.append(top);
  copy.addEventListener("click", async () => {
    const ok = await api.outsideGuide().then(copyText).catch((e) => { void showError(words(e)); return false; });
    if (!ok) return;
    copy.textContent = t("exp.outsideCopied");
    setTimeout(() => { copy.textContent = t("exp.outsideCopy"); }, 1500);
  });
  draw(access ?? false);
  void api.outsideGet().then((x) => { access = x.on; draw(x.on); }).catch(() => undefined);
  const title = h("h3", "", t("exp.outsideAsks"));
  const asks = () => {
    const all = asked.flatMap((c) => c.asks.map((a) => ({ c, a }))).sort((x, y) => y.a.no - x.a.no);
    title.hidden = list.hidden = !all.length;
    list.replaceChildren(...all.map(row));
  };
  asks();
  hear = asks;
  if (!listening) { listening = true; api.onConsults((id, l) => { if (id === OUTSIDE) got(l); }); }
  void api.consultsGet(OUTSIDE).then(got).catch(() => undefined);
  el.append(h("h3", "", name), box, copy, title, list);
  return el;
}

function row({ c, a }: { c: Consult; a: ConsultAsk }): HTMLElement {
  const b = h("button", "xp-ask"), ais = h("span", "xp-ask-ais"), d = new Date(a.at);
  for (const s of a.seats) { const i = llmIcon(s.kind); i.classList.toggle("missing", s.state === "out"); ais.append(i); }
  const loose = a.state === "done" && !a.says.some((s) => s.k === "answer"); // (nobody could write the one answer)
  const state = loose ? t("cons.loose") : a.state === "done" ? mmss(Math.floor(((a.endAt ?? a.at) - (a.startedAt ?? a.at)) / 1000)) : a.state === "queued" ? t("cons.queued") : a.state === "thinking" ? t("exp.askGoes") : t(`cons.${a.state}`);
  b.append(ais, h("b", "", c.by.name), h("span", "xp-ask-text", brief(a.question)), h("small", a.state === "failed" || loose ? "xp-why" : "", state), h("small", "", `${d.toLocaleDateString(lang(), { day: "numeric", month: "short" })} ${d.toTimeString().slice(0, 5)}`));
  b.title = t("cons.title", { who: c.by.name, expert: c.expert.name });
  b.addEventListener("click", () => window.dispatchEvent(new CustomEvent("focus-outside-open", { detail: a.no })));
  return b;
}
