// Settings → AI limits: at which percent of the 5-hour and the weekly limit an AI is paused, stopped and switched off.

import type { LimitKind, PauseLine, PauseLines } from "../tabTypes.js";
import { h, named } from "./helpers.js";
import { t } from "./i18n.js";

export interface LimitsApi {
  /** The lines as they are set, the usual ones, and the percent below which none goes. */
  pauseLinesGet(): Promise<{ lines: PauseLines; usual: PauseLines; least: number }>;
  pauseLinesSet(kind: LimitKind, line: PauseLine): Promise<void>;
}

/** The scale shows a whole limit, but not evenly: the points mostly stand in its last fifth, which takes almost a half of the
 *  width, so that a percent there is easy to catch. The bend is marked under the scale. */
const BEND = 80, BEND_AT = 55;
const STEPS = ["pause", "stop", "off"] as const;
/** How far each pin is turned from standing on its tip: the first and the third lean apart, the second hangs. */
const TURN = { pause: -45, stop: 180, off: 45 };
const PIN = "M9 23.7C7.5 19.7 1 14.7 1 8.7a8 8 0 0 1 16 0c0 6-6.5 11-8 15zM9 5.6a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2z";
/** A map pin of its colour; the light on it comes from above, whichever way it is turned. */
const pin = (turn: number) => `<svg viewBox="0 0 18 24"><defs><linearGradient id="pl-light${turn}" gradientTransform="rotate(${-turn} .5 .36)" x1=".5" y1="0" x2=".5" y2=".72">` +
  `<stop stop-color="#fff" stop-opacity=".5"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient></defs>` +
  `<path fill="currentColor" fill-rule="evenodd" d="${PIN}"/><path fill="url(#pl-light${turn})" fill-rule="evenodd" stroke="#fff" stroke-opacity=".32" stroke-width=".7" d="${PIN}"/></svg>`;
/** The place of a percent on the scale, in percent of its width, and the percent at a place. */
const place = (n: number) => n <= BEND ? (n / BEND) * BEND_AT : BEND_AT + ((n - BEND) / (100 - BEND)) * (100 - BEND_AT);
const percentAt = (x: number) => x <= BEND_AT ? (x / BEND_AT) * BEND : BEND + ((x - BEND_AT) / (100 - BEND_AT)) * (100 - BEND);

export async function limitsPage(api: LimitsApi, body: HTMLElement) {
  const { lines, usual, least } = await api.pauseLinesGet();
  const words = h("dl", "pl-words");
  for (const s of STEPS) words.append(h("dt", `pl-${s}`, t(`lim.${s}`)), h("dd", "", t(`lim.${s}Note`)));
  body.replaceChildren(h("h2", "", t("lim.title")), h("p", "dlg-note", t("lim.note")),
    scale("five", lines.five, usual.five), scale("week", lines.week, usual.week), words, h("p", "dlg-note", t("lim.earlier")));

  /** One limit: its checkbox, and the scale with the three points, which do not pass each other. */
  function scale(kind: LimitKind, line: PauseLine, usually: PauseLine) {
    const name = t(`lim.${kind}`), save = () => void api.pauseLinesSet(kind, line);
    const field = h("div", "pl-field"), head = h("div", "pl-head"), row = h("label", "upd-auto");
    const box = h("input") as HTMLInputElement, reset = h("button", "dlg-link pl-reset", t("lim.usual"));
    const bar = h("div", "pl-bar"), track = h("div", "pl-track"), bend = h("span", "pl-bend", `${BEND}%`);
    box.type = "checkbox";
    row.append(box, h("b", "", name));
    head.append(row, reset);
    bend.style.left = `${BEND_AT}%`;
    track.append(bend);
    bar.append(h("span", "pl-end", "0%"), track, h("span", "pl-end", "100%"));
    field.append(head, bar);
    const points = STEPS.map((s, i) => {
      const p = named(h("button", `pl-point pl-${s}`), `${name}: ${t(`lim.${s}`)}`), label = h("span"), pct = h("b"), mark = h("i");
      p.removeAttribute("title"); // its name is written beside it
      p.setAttribute("role", "slider");
      label.append(`${t(s === "off" ? "lim.offPin" : `lim.${s}`)} `, pct);
      mark.innerHTML = pin(TURN[s]);
      p.append(label, mark);
      track.append(p);
      /** To a percent, as far as its neighbours let it. */
      const move = (n: number) => {
        const lo = i ? line.at[i - 1] : least, hi = i < 2 ? line.at[i + 1] : 100, to = Math.min(hi, Math.max(lo, Math.round(n)));
        p.classList.toggle("held", Math.round(n) !== to);
        if (to === line.at[i]) return;
        line.at[i] = to;
        draw();
      };
      let from: { x: number; at: number } | undefined, was = 0;
      p.addEventListener("pointerdown", (e) => {
        if (e.button || !line.on) return;
        p.setPointerCapture(e.pointerId);
        from = { x: e.clientX, at: was = line.at[i] };
        p.classList.add("drag");
      });
      p.addEventListener("pointermove", (e) => { if (from) move(percentAt(place(from.at) + ((e.clientX - from.x) / track.clientWidth) * 100)); });
      p.addEventListener("lostpointercapture", () => {
        from = undefined;
        p.classList.remove("drag", "held");
        if (line.at[i] !== was) save();
      });
      p.addEventListener("keydown", (e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        const old = line.at[i];
        move(old + by);
        p.classList.remove("held");
        if (line.at[i] !== old) save();
      });
      return { p, pct };
    });
    const draw = () => {
      points.forEach(({ p, pct }, i) => {
        p.style.left = `${place(line.at[i])}%`;
        pct.textContent = `${line.at[i]}%`;
        p.setAttribute("aria-valuemin", String(least));
        p.setAttribute("aria-valuemax", "100");
        p.setAttribute("aria-valuenow", String(line.at[i]));
        (p as HTMLButtonElement).disabled = !line.on;
        track.style.setProperty(`--${STEPS[i]}`, `${place(line.at[i])}%`);
      });
      const stop = place(line.at[1]) - BEND_AT;
      bend.classList.toggle("under", stop > -8 && stop < 27); // the second point hangs there with its name
      box.checked = line.on;
      field.classList.toggle("off", !line.on);
      reset.hidden = !line.on || line.at.every((n, i) => n === usually.at[i]);
    };
    box.addEventListener("change", () => { line.on = box.checked; draw(); save(); });
    reset.addEventListener("click", () => { line.at = [...usually.at]; draw(); save(); });
    draw();
    return field;
  }
}
