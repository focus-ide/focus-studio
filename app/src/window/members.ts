// The AIs settled in a tab: their names and colours, their list above the chat (small chips, unlike the messages: the name
// and an icon of what it does right now, the words in a hint; "+" adds one), the accounts' limits (one short meter each
// under the chat's input), and the menu of each. A left click addresses it in the chat's input, a right click opens the
// menu: its console, stop, pause, model and effort, compact, a new conversation, out of the tab.
import type { AutoHolds, FocusApi } from "../bridge.js";
import type { AiPick, AllLimits, LimitWin, MemberInfo, MemberKind, MemberState } from "../tabTypes.js";
import { lang, t } from "./i18n.js";
import { familyName, KINDS, whoEl, whoLine } from "./llmIcons.js";
import { aiItems, startChoices } from "./pickAi.js";
import { confirmYesNo, showError } from "./confirmDialogs.js";
import { claudeModelName, families, modelIn, niceSlug, type CodexModel } from "./models.js";
import { h } from "./helpers.js";
import { aiKey, aiMark, picksOf, subLine, subOf, subWord } from "./subs.js";

/** Shades a family's messages take in turn (styles/members.css .fam-<kind>.tint-N). */
const TINTS = 4;
/** The words that add an AI. */
const ADD: Record<MemberKind, string> = { claude: "member.addClaude", codex: "member.addCodex", gemini: "member.addGemini", grok: "member.addGrok" };
/** A question's words in a hint, at most. */
const HINT_MAX = 240;

/** What an AI does, as a small drawing: MemberDoing.k, and free / wait / pause / off. The parts a, b, c move a little while
 *  it goes on (static/styles/members.css .mem-act). */
const ICON: Record<string, string> = {
  think: '<path d="M7.5 17.2a4.2 4.2 0 0 1-.9-8.3 5.4 5.4 0 0 1 10.3-1.3 4.8 4.8 0 0 1 .4 9.6z"/><circle cx="6.8" cy="20.3" r="1.2" fill="currentColor" stroke="none"/><g stroke-width="2.3"><path class="a" d="M9.3 12.6h.01"/><path class="a b" d="M12.3 12.6h.01"/><path class="a c" d="M15.3 12.6h.01"/></g>',
  edit: '<g class="a"><path d="M4 20l1.1-4.6L16.2 4.3a1.9 1.9 0 0 1 2.7 0l.8.8a1.9 1.9 0 0 1 0 2.7L8.6 18.9z"/><path d="M14.2 6.3l3.5 3.5"/></g><path class="b" d="M12.5 20.3h8"/>',
  read: '<path d="M12 6.6C10 5 7 4.6 3.6 4.9v13C7 17.6 10 18 12 19.6c2-1.6 5-2 8.4-1.7v-13C17 4.6 14 5 12 6.6z"/><path d="M12 6.6v13"/><path class="a" d="M12 6.6c2-1.6 5-2 8.4-1.7v13c-3.4-.3-6.4.1-8.4 1.7"/>',
  search: '<g class="a"><circle cx="10.5" cy="10.5" r="6.3"/><path d="M15.2 15.2L20.5 20.5"/></g>',
  run: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7 9.5l3 2.7-3 2.7"/><path class="a" d="M12.5 15h4.5"/>',
  build: '<g class="a"><path d="M15 12l-8.4 8.4a2.1 2.1 0 0 1-3-3L12 9M18 15l4-4"/><path d="M21.5 11.5l-1.9-1.9A2 2 0 0 1 19 8.2V7l-2.3-2.3A6 6 0 0 0 12.5 3H9l.9.8A6.2 6.2 0 0 1 12 8.4V10l2 2h1.2a2 2 0 0 1 1.4.6l1.9 1.9"/></g>',
  test: '<path d="M9.5 3.5h5M10.3 3.5v6L4.9 18a1.9 1.9 0 0 0 1.6 2.9h11A1.9 1.9 0 0 0 19.1 18l-5.4-8.5v-6"/><path d="M7.6 14.7h8.8"/><g fill="currentColor" stroke="none"><circle class="a" cx="10" cy="18.4" r="1.1"/><circle class="a b" cx="14" cy="18.4" r="1.1"/></g>',
  git: '<circle cx="7" cy="5.5" r="2.2"/><circle cx="7" cy="18.5" r="2.2"/><circle cx="17" cy="8" r="2.2"/><path d="M7 7.7v8.6M17 10.2c0 4-5.5 3.3-9.3 6.3"/><g fill="currentColor" stroke="none"><circle class="a" cx="7" cy="5.5" r="2.2"/><circle class="a b" cx="7" cy="18.5" r="2.2"/><circle class="a c" cx="17" cy="8" r="2.2"/></g>',
  web: '<circle cx="12" cy="12" r="8.7"/><path d="M3.3 12h17.4"/><path class="a" d="M12 3.3v17.4"/><path class="a b" d="M12 3.3v17.4"/><path class="a c" d="M12 3.3v17.4"/>',
  look: '<path d="M2.5 12C5 7.7 8.2 5.7 12 5.7s7 2 9.5 6.3c-2.5 4.3-5.7 6.3-9.5 6.3S5 16.3 2.5 12z"/><circle class="a" cx="12" cy="12" r="2.9"/>',
  plan: '<path d="M11.8 6.5h8.5M11.8 12.5h8.5M11.8 18.5h8.5"/><path class="a" d="M4 6.2l1.5 1.5L8.2 5"/><path class="a b" d="M4 12.2l1.5 1.5L8.2 11"/><path class="a c" d="M4 18.2l1.5 1.5L8.2 17"/>',
  agents: '<circle cx="12" cy="7" r="3"/><path d="M6.8 19.5c0-3.7 2-6 5.2-6s5.2 2.3 5.2 6z"/><path class="a" d="M5.6 6.3a2.3 2.3 0 0 0 0 4.5M2.5 17.5c0-2.3 1-3.9 2.8-4.5"/><path class="a b" d="M18.4 6.3a2.3 2.3 0 0 1 0 4.5M21.5 17.5c0-2.3-1-3.9-2.8-4.5"/>',
  tool: '<path class="a" d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  chat: '<path d="M4.5 4.5h15a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-2A1.5 1.5 0 0 1 3 15V6a1.5 1.5 0 0 1 1.5-1.5z"/><path class="a" d="M7.5 9h9"/><path class="b" d="M7.5 12.3h5.5"/>',
  free: '<path class="a" d="M2.8 15.8h4.4l-4.4 5h4.4"/><path class="a b" d="M8.6 9.6h5l-5 5.7h5"/><path class="a c" d="M15 2.6h6l-6 6.8h6"/>',
  wait: '<circle cx="12" cy="12" r="8.7"/><g class="a"><path d="M9.3 9.6a2.7 2.7 0 1 1 4 2.4c-.9.5-1.3 1-1.3 2"/><path d="M12 16.9h.01" stroke-width="2.3"/></g>',
  advice: '<path d="M8.6 7V5.6a1.9 1.9 0 0 1 1.9-1.9h8.6a1.9 1.9 0 0 1 1.9 1.9v5.3a1.9 1.9 0 0 1-1.9 1.9h-.5"/><path d="M4.9 8.8h9a1.9 1.9 0 0 1 1.9 1.9v4.6a1.9 1.9 0 0 1-1.9 1.9H9.2L6 20.2v-3H4.9A1.9 1.9 0 0 1 3 15.3v-4.6a1.9 1.9 0 0 1 1.9-1.9z"/><g stroke-width="2.1"><path class="a" d="M6.5 13h.01"/><path class="a b" d="M9.4 13h.01"/><path class="a c" d="M12.3 13h.01"/></g>',
  pause: '<path d="M8.5 5v14M15.5 5v14" stroke-width="2.6"/>',
  off: '<path d="M12 3.5v8M7.3 6.3a7.5 7.5 0 1 0 9.4 0"/>',
};
const icon = (k: string) => `<svg class="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON[k] ?? ICON.tool}</svg>`;
/** Two people before the number of an AI's helpers. */
export const HELPERS = '<svg viewBox="0 0 18 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.6" cy="4.6" r="2.7"/><path d="M1.4 14.4c0-3.3 2-5.2 5.2-5.2s5.2 1.9 5.2 5.2z"/><path d="M12.2 2.2a2.6 2.6 0 0 1 0 4.9M14 9.8c1.8.7 2.7 2.3 2.7 4.6"/></svg>';
const PLUS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>';

/** "Claude John", "GPT Colin": the family word and the AI's own name in the tab, for texts and hints; the person sees the
 *  family's mark in place of the word (llmIcons.ts). */
export const fullName = (m: MemberInfo) => `${familyName(m.kind)} ${m.name}`.trim();
/** The classes that colour an element as this AI's: its family's oval, its own shade of the background and frame. */
export const familyClass = (m: Pick<MemberInfo, "kind" | "tint">) => `fam-${m.kind} tint-${Math.max(0, m.tint || 0) % TINTS}`;

/** What an AI does now, in a few plain words. waits: a question on its screen; ran: its process was up already;
 *  until: held (or switched off) by the autopause (ms). */
export function doingText(st: MemberState | undefined, waits: boolean, ran: boolean, paused: boolean, until?: number): string {
  if (!st?.running && st?.off) return until ? t("member.switchedOffTill", { when: clock(until) }) : t("member.switchedOff");
  if (!st?.running) return t(ran ? "member.off" : "member.starting");
  if (waits || st.state === "wait") return t("member.waits");
  if (st.state === "busy") {
    const d = st.doing;
    if (!d) return t("member.busy");
    const what = (d.what ?? "").trim();
    return what ? t(`member.do.${d.k}What`, { what }) : t(`member.do.${d.k}`);
  }
  if (paused) return until ? t("member.pausedTill", { when: clock(until) }) : t("member.paused");
  return t("member.free");
}

const up = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
/** The icon of the same. */
function doingIcon(st: MemberState | undefined, waits: boolean, paused: boolean): string {
  if (!st?.running) return "off";
  if (waits || st.state === "wait") return "wait";
  if (st.state === "busy") return st.doing?.k ?? "think";
  return paused ? "pause" : "free";
}

/** A moment (ms): the time today, else the day and the time. */
export function clock(ms: number): string {
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString() ? d.toTimeString().slice(0, 5)
    : d.toLocaleString(lang(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** A small window of words at an element while the mouse is on it: under it, or above it where there is no room. */
let hintEl: HTMLElement | undefined, hintLook = 0;
function hint(el: HTMLElement, fill: (box: HTMLElement) => void, cls = "") {
  const show = () => {
    hide();
    if (el.closest(".quiet")) return;
    const box = (hintEl = h("div", `hint ${cls}`.trim()));
    fill(box);
    document.body.append(box); // over everything, the video too; the window wears the shown tab's skin
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    box.style.left = `${Math.max(4, Math.min(r.left, innerWidth - b.width - 4))}px`;
    box.style.top = `${r.bottom + 6 + b.height > innerHeight ? r.top - b.height - 6 : r.bottom + 6}px`;
    hintLook = window.setInterval(() => { if (!el.isConnected || !el.offsetParent) hide(); }, 250); // drawn anew or its tab left: no "mouseleave" comes
  };
  const hide = () => { window.clearInterval(hintLook); hintEl?.remove(); hintEl = undefined; };
  el.addEventListener("mouseenter", show);
  el.addEventListener("mouseleave", hide);
  el.addEventListener("mousedown", hide);
}

/** An AI at work redraws its screen all the time (the seconds, the spinner). Nothing new there for so long (ms): its icon stands. */
const STILL_MS = 30_000;

/** A limit's meter turns yellow, then red, from these shares (percent). */
const LIM_WARM = 75, LIM_HOT = 90;

/** A window as long as its kind is, when the numbers do not say (seconds). */
const WIN_LEN: Record<string, number> = { "limits.five": 5 * 3600, "limits.week": 7 * 86400 };

/** A window's use now (a window renewed since the last numbers came is empty), when it renews (ms) and the share of its
 *  time that has gone (percent). */
function winNow(w: LimitWin, len: number): { pct: number; till?: number; gone?: number } {
  const left = w.resets - Date.now() / 1000;
  if (w.resets && left <= 0) return { pct: 0 };
  return { pct: Math.max(0, Math.min(100, Math.round(w.pct))),
    ...(w.resets ? { till: w.resets * 1000, gone: Math.max(0, Math.min(100, (1 - left / len) * 100)) } : {}) };
}
/** What is left of a window, in its two largest units: 3d 4h, 2h 15m, 9m 5s, 40s. */
function leftShort(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), hh = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  return d ? `${d}d ${hh}h` : hh ? `${hh}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
}
/** A window's meter: filled by what is used, the tick is the moment within the window. */
function limBar(pct: number, gone?: number): HTMLElement {
  const bar = h("i", "lim-bar"), fill = h("i"), tick = h("u");
  fill.style.width = `${pct}%`;
  bar.append(fill);
  if (gone !== undefined) { tick.style.left = `${gone.toFixed(1)}%`; bar.append(tick); }
  return bar;
}
/** The meters on the pages go by the clock: the time left and the tick, once a second. */
const ticking = new Set<{ el: HTMLElement; draw: () => void }>();
setInterval(() => {
  for (const x of [...ticking]) if (!x.el.isConnected) ticking.delete(x); else if (!document.hidden) x.draw();
}, 1000);
/** One window under the message box: its meter and the time left. */
function limWin(w: LimitWin, len: number): HTMLElement {
  const row = h("span", "lim-w"), left = h("span", "lim-left");
  let was = "";
  const draw = () => {
    const { pct, till, gone } = winNow(w, len), text = till ? leftShort(till - Date.now()) : "", key = `${pct} ${gone?.toFixed(1)}`;
    if (left.textContent !== text) left.textContent = text;
    if (key === was) return;
    was = key;
    row.className = `lim-w${heat(pct)}`;
    row.replaceChildren(limBar(pct, gone), left);
  };
  draw();
  ticking.add({ el: row, draw });
  return row;
}
const heat = (pct: number) => (pct >= LIM_HOT ? " hot" : pct >= LIM_WARM ? " warm" : "");

/** The accounts' limits, for each account (a kind's subscription) that has AIs in the tab, its workflow included: its mark and a short meter per window,
 *  the 5 hours over the week (an account without the first has the second only). The percents and the moments they renew are in the
 *  hint. */
export function limitLines(l: AllLimits, here: AiPick[]): HTMLElement[] {
  const out: HTMLElement[] = [], keys = new Set(here.map(aiKey));
  for (const ai of KINDS.flatMap(picksOf)) {
    const { kind } = ai, a = l[aiKey(ai)];
    if (!a || !keys.has(aiKey(ai))) continue;
    const wins = ([["limits.five", a.five], ["limits.week", a.week]] as [string, LimitWin | undefined][])
      .flatMap(([key, w]) => (w ? [{ key, w }] : []));
    if (!wins.length) continue;
    const name = familyName(kind) + subWord(ai);
    const el = h("span", `lim fam-${kind}`), len = (x: { key: string; w: LimitWin }) => x.w.len ?? WIN_LEN[x.key];
    el.setAttribute("aria-label", name);
    el.dataset.ai = aiKey(ai);
    const mark = aiMark(ai);
    untitled(mark); // the meter has its own hint
    const rows = h("span", "lim-wins");
    rows.append(...wins.map((x) => limWin(x.w, len(x))));
    el.append(mark, rows);
    hint(el, (box) => {
      const head = h("b", `fam-${kind}`);
      head.append(aiMark(ai), name);
      box.append(head);
      for (const x of wins) {
        const { key, w } = x, { pct, till, gone } = winNow(w, len(x)), bar = limBar(pct, gone);
        bar.className += ` fam-${kind}${heat(pct)}`;
        box.append(h("span", "", t(key)), bar, h("span", "", `${pct}%`), h("em", "", till ? t(new Date(till).toDateString() === new Date().toDateString() ? "limits.renewsAt" : "limits.renews", { when: clock(till) }) : ""));
      }
    }, "lim-hint");
    out.push(el);
  }
  return out;
}

/** Puts a menu at (x, y), inside the window. */
function clamp(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  el.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
}

/** ais: these AIs, each as its mark and its family's name (one with a text: the mark before the text); note: small words at
 *  the end; grey: it cannot be taken as it is; sub: its click shows this in the menu's place. */
export interface MenuItem { text?: string; ais?: AiPick[]; note?: string; grey?: boolean; tip?: string; off?: boolean; run?: () => unknown; sub?: () => HTMLElement }
/** Such an item as a button; what its click does is up to the place it stands in. */
export function itemButton(it: MenuItem): HTMLButtonElement {
  const b = h("button", it.grey ? "grey" : "") as HTMLButtonElement;
  if (it.ais) it.ais.forEach((ai, i) => {
    const who = h("span", "who");
    who.append(aiMark(ai), (it.text ?? familyName(ai.kind)) + (subOf(ai)?.icon ? "" : subWord(ai))); // the icon says it
    b.append(i ? " + " : "", who);
  });
  else b.append(it.text ?? "");
  if (it.note) b.append(h("small", "", it.note));
  if (it.tip) b.title = it.tip;
  b.disabled = !!it.off;
  return b;
}
let openPopup: (() => void) | undefined, side: HTMLElement | undefined;
const closeSide = () => { side?.remove(); side = undefined; };
/** A small menu at (x, y); closes on Esc, a press outside it, or an item's click. */
export function popup(x: number, y: number, build: (close: () => void) => HTMLElement, cls = ""): () => void {
  openPopup?.();
  const el = h("div", `views-menu mem-menu ${cls}`.trim());
  const off = (e: Event) => {
    if (e instanceof KeyboardEvent ? e.key !== "Escape" : el.contains(e.target as Node) || side?.contains(e.target as Node)) return;
    if (e instanceof KeyboardEvent) e.stopPropagation(); // the window it was opened from stays
    close();
  };
  const close = () => {
    if (openPopup === close) openPopup = undefined;
    closeSide();
    el.remove();
    document.removeEventListener("pointerdown", off, true);
    document.removeEventListener("keydown", off, true);
  };
  openPopup = close;
  el.append(build(close));
  document.body.append(el);
  clamp(el, x, y);
  document.addEventListener("pointerdown", off, true);
  document.addEventListener("keydown", off, true);
  return close;
}
/** A menu that comes out beside a row of the open one, by the mouse over it or a click; another row of that menu takes it away. */
export function sideMenu(row: HTMLElement, build: () => HTMLElement, cls = "") {
  let timer = 0;
  const show = () => {
    clearTimeout(timer);
    const menu = row.closest<HTMLElement>(".mem-menu");
    if (!menu || row.classList.contains("out")) return;
    closeSide();
    const el = side = h("div", `views-menu mem-menu ${cls}`.trim());
    el.append(build());
    document.body.append(el);
    row.classList.add("out");
    const at = menu.getBoundingClientRect(), left = at.right + 2 + el.offsetWidth > innerWidth - 4 ? at.left - el.offsetWidth - 2 : at.right + 2;
    clamp(el, left, row.getBoundingClientRect().top - 5);
    const away = (e: Event) => {
      const over = (e.target as Element).closest?.("button");
      if (side === el && (!over || over === row)) return;
      menu.removeEventListener("pointerover", away);
      row.classList.remove("out");
      if (side === el) closeSide();
    };
    menu.addEventListener("pointerover", away);
  };
  row.addEventListener("click", show);
  row.addEventListener("pointerenter", () => { timer = window.setTimeout(show, 120); });
  row.addEventListener("pointerleave", () => clearTimeout(timer));
}
/** The rows of such a menu. */
export function menuRows(items: MenuItem[], close: () => void): HTMLElement {
  const box = h("div", "mem-menu-rows");
  for (const it of items) {
    const b = itemButton(it);
    b.addEventListener("click", () => {
      if (!it.sub) { close(); it.run?.(); return; }
      const menu = box.closest<HTMLElement>(".mem-menu"), at = menu?.getBoundingClientRect();
      box.replaceWith(it.sub());
      if (menu && at) clamp(menu, at.left, at.top);
    });
    box.append(b);
  }
  return box;
}

const asking: Record<string, Promise<CodexModel[]> | undefined> = {};
/** The models an AI's program offers. Those of the others are asked of it once per run for each subscription (again after an
 *  empty answer); Claude's each time: main keeps them for a while, as Claude Code updates itself while Focus is open. */
export function askModels(api: FocusApi, ai: AiPick): Promise<CodexModel[]> {
  const key = aiKey(ai), none = (): CodexModel[] => { delete asking[key]; return []; };
  if (ai.kind === "claude") return (asking[key] ??= api.claudeModels(ai.sub).catch(none).finally(() => { delete asking[key]; }));
  return (asking[key] ??= (ai.kind === "codex" ? api.codexModels(ai.sub) : ai.kind === "grok" ? api.grokModels() : api.geminiModels()).then((l) => (l.length ? l : none()), none));
}
/** An expert's "the best model there is now" (expertTypes.ts), and which of the list it is: Claude's alias, else the first one. */
export const STRONGEST = "strongest";
export const strongest = (list: CodexModel[]) => list.find((x) => x.slug === "opus") ?? list[0];

/** The models by full name with the version (Claude's a row per family), then the effort levels the chosen one has. best: "the best one" can be
 *  chosen too; load tells whether the list is another one now. */
export function modelMenu(o: { kind: MemberKind; best?: true; list: () => CodexModel[]; asks: () => boolean; load: () => Promise<boolean>;
  now: () => { model: string; effort: string } | undefined; apply: (model: string, effort: string) => void; close: () => void }): HTMLElement {
  const box = h("div", "mdl-box");
  let picked: string | undefined;
  const button = (text: string, on: boolean, click: () => void) => {
    const b = h("button", on ? "on" : "", text);
    b.addEventListener("click", click);
    return b;
  };
  const fill = () => {
    const cur = o.now(), model = picked ?? cur?.model, all = o.list(), top = !!o.best && model === STRONGEST, x = top ? strongest(all) : modelIn(all, model);
    box.replaceChildren(h("div", "hd", t("strip.model")));
    // a model chosen: switched to at once with the effort it had (or the model's own default when it lacks it); the
    // menu stays open for the effort
    const pick = (id: string, has: string[], d?: string) => {
      const e = cur?.effort && has.includes(cur.effort) ? cur.effort : d && has.includes(d) ? d : has.includes("high") ? "high" : has[0] ?? (o.kind === "claude" ? "auto" : "");
      if (!e) return;
      o.apply(id, e);
      picked = id;
      fill();
    };
    if (o.best) {
      const r = h("div", "row"), s = strongest(all);
      r.append(button(t("exp.strongest"), top, () => pick(STRONGEST, s?.efforts ?? [cur?.effort || "high"], s?.def)));
      box.append(r);
    }
    if (!all.length) box.append(h("div", "mdl-none", t(o.asks() ? "member.modelsLoading" : "member.modelsNone")));
    for (const list of o.kind === "claude" ? families(all) : [all]) {
      const r = h("div", "row");
      for (const y of list) r.append(button(y.name, !top && y === x, () => pick(y.slug, y.efforts, y.def)));
      box.append(r);
    }
    const efforts = x?.efforts ?? (cur?.effort ? [cur.effort] : []);
    if (!efforts.length || !model) return;
    box.append(h("div", "hd", t("strip.effort")));
    const r = h("div", "row"), effort = cur && (cur.model === model || x && modelIn(all, cur.model) === x) ? cur.effort : x?.def;
    for (const e of efforts) r.append(button(e, e === effort, () => { o.apply(model, e); o.close(); }));
    box.append(r);
  };
  const had = o.list().length;
  if (o.kind === "claude" || !had) void o.load().then((other) => { if (box.isConnected && (other || !had)) fill(); });
  fill();
  return box;
}

/** No hint of the mark's own: what it stands in has one. */
function untitled(mark: HTMLElement) { mark.title = ""; mark.querySelectorAll<HTMLElement>("[title]").forEach((x) => { x.title = ""; }); }

export class Members {
  /** The list above the chat. */
  readonly root = h("div", "mem");
  private readonly row = h("div", "mem-row");
  /** The accounts' limits (chatPane.ts puts them under the input). */
  readonly limitsBox = h("div", "mem-limits");
  private readonly plus = h("button", "mem-plus") as HTMLButtonElement;
  /** Everyone who is or was in the tab. */
  list: MemberInfo[] = [];
  private readonly states = new Map<string, MemberState>();
  private readonly ran = new Set<string>();
  private paused: Record<string, boolean> = {};
  private holds: AutoHolds = {};
  private picks: Record<string, { model: string; effort: string } | undefined> = {};
  private limits: AllLimits = {};
  /** The accounts of the AIs of the tab's workflow: their limits stand in the same row. */
  private flow: { ai: AiPick; on: boolean }[] = [];
  private readonly models = new Map<string, CodexModel[]>(); // by the account (aiKey)
  /** /compact asked for while the AI worked: typed in when it is free. */
  private readonly compactNext = new Set<string>();
  private readonly cells = new Map<string, { el: HTMLElement; mark: HTMLElement; icon?: string; name: HTMLElement; model: HTMLElement; upd: HTMLElement; act: HTMLElement; advice: HTMLElement; team: HTMLElement; k: string; text: string }>();
  private open?: string;
  /** At work, but nothing new came to its screen for STILL_MS. */
  private readonly still = new Set<string>();
  private readonly stillTimers = new Map<string, number>();

  /** A left click on an AI. */
  onAddress?: (m: MemberInfo) => void;
  /** "Console" in its menu. */
  onConsole?: (mid: string) => void;
  /** Someone came, left, or changed state. */
  onChange?: () => void;
  /** Has a question on its screen (asks.ts). */
  waits: (mid: string) => boolean = () => false;
  /** Asked the person something in the chat and has no answer yet (chatPane.ts). */
  asked: (mid: string) => boolean = () => false;
  /** The expert whose advice it waits for (consults.ts). */
  advice: (mid: string) => string | undefined = () => undefined;
  /** It has asked experts here; a click on the sign of it, or its menu, shows that. */
  advised: (mid: string) => boolean = () => false;
  onAdvice?: (mid: string) => void;
  /** The words of the question it waits with. */
  question: (mid: string) => string | undefined = () => undefined;

  constructor(private readonly id: string, private readonly api: FocusApi) {
    this.plus.innerHTML = PLUS;
    this.plus.title = t("member.addTip");
    this.plus.addEventListener("click", () => void startChoices(api).then((c) => {
      const r = this.plus.getBoundingClientRect();
      popup(r.left, r.bottom + 4, (close) => menuRows(aiItems(api, c, (ai) => ({ ais: [ai], text: t(ADD[ai.kind]), tip: subLine(ai), run: () => this.add(ai) })), close));
    }));
    this.root.append(this.row);
    void api.membersPaused(id).then((p) => this.setPaused(p)).catch(() => undefined);
    void api.autoHolds(id).then((a) => this.setHolds(a)).catch(() => undefined);
    void api.memberModels(id).then((p) => { this.picks = p ?? {}; }).catch(() => undefined);
    void this.loadModels({ kind: "codex" });
  }

  here(): MemberInfo[] { return this.list.filter((m) => !m.gone); }
  get(mid: string): MemberInfo | undefined { return this.list.find((m) => m.id === mid); }
  state(mid: string): MemberState | undefined { return this.states.get(mid); }
  busy(mid: string): boolean { const s = this.states.get(mid); return !!s?.running && s.state === "busy"; }
  /** How many helpers (subagents) of it are at work. */
  helpers(mid: string): number { const s = this.states.get(mid); return (s?.running && s.helpers) || 0; }
  name(mid: string): string { const m = this.get(mid); return m ? fullName(m) : mid; }

  set(list: MemberInfo[]) {
    this.list = list;
    for (const mid of [...this.states.keys()]) if (!this.here().some((m) => m.id === mid)) this.states.delete(mid);
    this.draw();
    this.drawLimits(); // an account shows while the tab has AIs of it
    for (const m of this.here()) if (m.kind !== "claude" && !this.modelsOf(m).length) void this.loadModels(m);
    this.onChange?.();
  }
  setState(mid: string, st: MemberState) {
    this.states.set(mid, st);
    this.alive(mid);
    if (st.running) this.ran.add(mid);
    if (st.model) this.picks[mid] = undefined; // its own word about the model is newer than the pick
    this.flushCompact();
    this.draw();
    this.onChange?.();
  }
  /** Something new on its screen, or a new word about what it does: it is alive. */
  alive(mid: string) {
    window.clearTimeout(this.stillTimers.get(mid));
    this.stillTimers.set(mid, window.setTimeout(() => { this.still.add(mid); this.draw(); }, STILL_MS));
    if (this.still.delete(mid)) this.draw();
  }
  setPaused(p: Record<string, boolean> | undefined) { this.paused = p ?? {}; this.draw(); }
  setHolds(a: AutoHolds | undefined) { this.holds = a ?? {}; this.draw(); }
  setLimits(l: AllLimits | null | undefined) { this.limits = l ?? {}; this.drawLimits(); }
  setFlow(list: { ai: AiPick; on: boolean }[]) {
    const keys = (l: { ai: AiPick }[]) => l.map((x) => aiKey(x.ai)).join(), same = keys(this.flow) === keys(list);
    this.flow = list;
    if (same) this.greyLimits(); else this.drawLimits();
  }
  /** A subscription got another name or icon, one came or went. */
  subsChanged() { this.draw(); this.drawLimits(); }
  /** Whose console is open: its cell gets a frame. */
  setOpen(mid: string | undefined) { this.open = mid; this.draw(); }
  redraw() { this.flushCompact(); this.draw(); }

  async add(ai: AiPick) {
    const why = await this.api.memberAdd(this.id, ai.kind, ai.sub);
    if (why) void showError(why);
  }

  private draw() {
    const here = this.here();
    if (!this.plus.parentElement) this.row.prepend(this.plus); // the cells stand before it
    for (const [mid, c] of this.cells) if (!here.some((m) => m.id === mid)) { c.el.remove(); this.cells.delete(mid); }
    for (const m of here) {
      let c = this.cells.get(m.id);
      if (!c) {
        const el = h("button", "mem-cell"), mark = h("span"), who = h("span", "mem-who"), name = h("b", "mem-name"), model = h("small", "mem-model"), act = h("i", "mem-act");
        who.append(name, model);
        // its program has an update that starts with its next run: a mark after the name
        const upd = h("i", "mem-upd", "↑");
        upd.hidden = true;
        // it waits for an expert's advice: in place of "free", or beside what it does meanwhile
        const advice = h("i", "mem-act mem-advice");
        advice.innerHTML = icon("advice");
        advice.hidden = true;
        advice.addEventListener("click", (e) => { e.stopPropagation(); this.onAdvice?.(m.id); });
        // its helpers at work; their place is always there, so the cell never changes its size with them
        const team = h("i", "mem-team"), count = h("b");
        team.innerHTML = HELPERS;
        team.append(count);
        el.append(mark, who, upd, act, advice, team);
        const cell = (c = { el, mark, icon: "-", name, model, upd, act, advice, team: count, k: "", text: "" });
        el.addEventListener("click", () => this.onAddress?.(m));
        el.addEventListener("contextmenu", (e) => { e.preventDefault(); this.menu(m.id, e.clientX, e.clientY); });
        hint(el, (box) => {
          box.append(h("div", "", cell.text));
          const sub = subLine(m);
          if (sub) box.append(h("div", "hint-more", sub));
          const n = this.states.get(m.id)?.helpers;
          if (n) box.append(h("div", "", t("member.helpers", { n })));
          if (!advice.hidden) box.append(...(cell.k === "free" ? [] : [h("div", "", up(t("member.advice", { expert: this.advice(m.id) ?? "" })))]), h("div", "hint-more", t("member.adviceTip")));
          const q = cell.k === "wait" ? this.question(m.id)?.replace(/\s+/g, " ").trim() : "";
          if (q) box.append(h("div", "hint-more", q.length > HINT_MAX ? q.slice(0, HINT_MAX) + "…" : q));
          if (el.classList.contains("still")) box.append(h("div", "hint-more", t("member.still")));
          if (!upd.hidden) box.append(h("div", "hint-more", t("member.updateTip")));
          box.append(h("small", "", t("member.cellTip")));
        });
        this.cells.set(m.id, c);
      }
      const sign = subOf(m)?.icon;
      if (c.icon !== sign) { // its mark, with the icon of its subscription
        const mark = aiMark(m);
        untitled(mark); // the cell has its own hint
        c.mark.replaceWith(mark);
        c.mark = mark;
        c.icon = sign;
      }
      const st = this.states.get(m.id), waits = this.waits(m.id) || (this.asked(m.id) && !this.busy(m.id)), paused = !!this.paused[m.id], hold = paused ? this.holds[m.id] : undefined;
      c.el.className = `mem-cell ${familyClass(m)}`;
      c.el.classList.toggle("open", this.open === m.id);
      c.el.classList.toggle("busy", this.busy(m.id) && !waits);
      c.el.classList.toggle("still", this.busy(m.id) && !waits && this.still.has(m.id));
      c.el.classList.toggle("wait", waits || st?.state === "wait");
      c.el.classList.toggle("paused", paused);
      c.el.classList.toggle("off", !st?.running);
      let text = doingText(st, waits, this.ran.has(m.id), paused, hold && (!st?.off || hold.off) ? hold.until * 1000 : undefined);
      const k = doingIcon(st, waits, paused), expert = this.advice(m.id);
      if (expert && k === "free") text = t("member.advice", { expert });
      c.advice.hidden = !expert;
      c.act.hidden = !!expert && k === "free";
      if (c.name.textContent !== m.name) c.name.textContent = m.name;
      const runs = this.runs(m) || "\u00a0"; // its line is always there: the name does not move when the model is known
      if (c.model.textContent !== runs) c.model.textContent = runs;
      if (c.k !== k) { c.k = k; c.act.innerHTML = icon(k); }
      c.el.classList.toggle("free", k === "free");
      c.text = up(text);
      const n = st?.helpers ?? 0;
      c.el.classList.toggle("team", n > 0);
      if (n) c.team.textContent = String(Math.min(n, 99)); // none: the last number fades with the mark
      c.el.setAttribute("aria-label", `${fullName(m)}: ${text}${n ? `. ${t("member.helpers", { n })}` : ""}`);
      c.upd.hidden = !st?.update;
      if (c.el.parentElement !== this.row) this.row.insertBefore(c.el, this.plus);
    }
    this.greyLimits();
  }

  private drawLimits() {
    this.limitsBox.replaceChildren(...limitLines(this.limits, [...this.here(), ...this.flow.map((x) => x.ai)]));
    this.limitsBox.style.setProperty("--n", String(this.limitsBox.childElementCount || 1));
    this.limitsBox.hidden = !this.limitsBox.childElementCount;
    this.greyLimits();
  }
  /** The meter of an account whose AIs are all paused or switched off is grey, as they are above the chat; of a workflow's AI also
   *  while it is not started. */
  private greyLimits() {
    const awake = new Set(this.here().filter((m) => this.states.get(m.id)?.running && (!this.paused[m.id] || this.busy(m.id))).map(aiKey));
    for (const x of this.flow) if (x.on) awake.add(aiKey(x.ai));
    for (const el of Array.from(this.limitsBox.children)) el.classList.toggle("idle", !awake.has((el as HTMLElement).dataset.ai ?? ""));
  }

  // ---------- the menu of one AI ----------

  menu(mid: string, x: number, y: number) {
    const m = this.get(mid);
    if (!m || m.gone) return;
    const st = this.states.get(mid), paused = !!this.paused[mid], busy = this.busy(mid);
    const cur = this.current(mid);
    const hold = paused ? this.holds[mid] : undefined;
    popup(x, y, (close) => {
      const box = h("div");
      const head = h("div", `mem-menu-head ${familyClass(m)}`);
      head.append(whoEl(m, "oval"));
      box.append(head, menuRows([
        { text: t(this.open === mid ? "member.consoleHide" : "member.console"), run: () => this.onConsole?.(mid) },
        { text: t("member.stop"), tip: t("member.stopTip"), off: !busy && !this.waits(mid) && !this.helpers(mid), run: () => this.api.memberStop(this.id, mid) },
        st?.off || (!st?.running && this.ran.has(mid))
          ? { text: t("member.switchOn"), tip: t("member.switchOnTip"), run: () => this.api.memberOn(this.id, mid) }
          : { text: t("member.switchOff"), tip: t("member.switchOffTip"), off: !st?.running, run: () => this.api.memberOff(this.id, mid) },
        { text: t(paused ? "member.resume" : "member.pause"),
          tip: (hold ? t("member.heldTip", { limit: t(hold.kind === "five" ? "member.limitFive" : "member.limitWeek"), n: Math.round(hold.pct), when: clock(hold.until * 1000) }) + "\n" : "") +
            t(paused ? "member.resumeTip" : "member.pauseTip"),
          run: () => this.api.memberPause(this.id, mid, !paused) },
        { text: t("member.model", { what: cur ? `${this.modelName(m, cur.model)}${cur.effort ? ` · ${cur.effort}` : ""}` : "…" }) + (st?.next ? " …" : ""),
          tip: t("member.modelTip"), sub: () => this.modelBox(m, close) },
        ...(this.advised(mid) ? [{ text: t("member.consults"), run: () => this.onAdvice?.(mid) }] : []),
        { text: typeof st?.ctx === "number" ? t("member.compactPct", { n: Math.round(st.ctx) }) : t("member.compact"),
          tip: t(this.compactNext.has(mid) ? "member.compactWait" : "member.compactTip"), run: () => this.compact(mid) },
        ...(st?.update ? [{ text: t("member.restart"), tip: t("member.restartTip"), run: () => void this.restart(mid) }] : []),
        { text: t("member.reset"), tip: t("member.resetTip"), run: () => void this.reset(m) },
        { text: t("member.remove"), tip: t("member.removeTip"), run: () => void this.remove(m) },
      ], close));
      return box;
    });
  }

  /** Starts it again with its installed update; its conversation goes on. */
  private async restart(mid: string) {
    const why = await this.api.memberRestart(this.id, mid);
    if (why) void showError(why);
  }
  private async reset(m: MemberInfo) {
    if (!(await confirmYesNo(whoLine(t("member.resetQ", { who: fullName(m) }), [m]), t("member.resetText")))) return;
    await this.api.memberReset(this.id, m.id);
  }
  private async remove(m: MemberInfo) {
    if (!(await confirmYesNo(whoLine(t("member.removeQ", { who: fullName(m) }), [m]), t("member.removeText")))) return;
    await this.api.memberRemove(this.id, m.id);
  }

  /** What it runs (or is switching to): model id and effort. */
  private current(mid: string): { model: string; effort: string } | undefined {
    const st = this.states.get(mid), id = st?.model?.id?.toLowerCase().replace(/\[.*$/, "");
    return st?.next ?? this.picks[mid] ?? (st?.model ? { model: id || st.model.name, effort: st.model.effort ?? "" } : undefined);
  }
  /** The model it runs, as short as its button takes: without "(1M context)". "": not known yet. */
  private runs(m: MemberInfo): string {
    const md = this.states.get(m.id)?.model, id = md?.id?.toLowerCase().replace(/\[.*$/, "") || md?.name || this.picks[m.id]?.model;
    return id ? this.modelName(m, id).replace(/\s*\(.*$/, "") : "";
  }
  private modelsOf(ai: AiPick): CodexModel[] { return this.models.get(aiKey(ai)) ?? []; }
  /** Asks for them; tells whether they are others now. */
  private async loadModels(ai: AiPick): Promise<boolean> {
    const was = JSON.stringify(this.modelsOf(ai)), list = await askModels(this.api, ai);
    this.models.set(aiKey(ai), list);
    this.draw();
    return JSON.stringify(list) !== was;
  }
  private modelName(m: MemberInfo, id: string): string {
    if (m.kind === "codex") return this.modelsOf(m).find((x) => x.slug === id)?.name ?? niceSlug(id);
    if (m.kind === "gemini" || m.kind === "grok") {
      const md = this.states.get(m.id)?.model;
      return this.modelsOf(m).find((x) => x.slug === id)?.name ?? (md?.id === id ? md.name : niceSlug(id).replace(/-/g, " "));
    }
    return modelIn(this.modelsOf(m), id)?.name ?? claudeModelName(id) ?? (this.states.get(m.id)?.model?.name || niceSlug(id));
  }

  private modelBox(m: MemberInfo, close: () => void): HTMLElement {
    return modelMenu({ kind: m.kind, list: () => this.modelsOf(m), asks: () => !!asking[aiKey(m)], load: () => this.loadModels(m), now: () => this.current(m.id), apply: (model, effort) => this.apply(m.id, model, effort), close });
  }

  private apply(mid: string, model: string, effort: string) {
    this.picks[mid] = { model, effort };
    this.api.memberSetModel(this.id, mid, model, effort);
  }

  /** /compact now when the AI is free and asks nothing; else it waits for that (a second click while it waits takes
   *  it back). */
  private compact(mid: string) {
    if (this.compactNext.has(mid)) { this.compactNext.delete(mid); return; }
    this.compactNext.add(mid);
    this.flushCompact();
  }
  private flushCompact() {
    for (const mid of this.compactNext) {
      const st = this.states.get(mid);
      if (!st?.running || st.state === "busy" || this.waits(mid)) continue;
      this.compactNext.delete(mid);
      this.command(mid, "/compact");
    }
  }
  /** A command typed into its console as keys, the way a person types it. */
  command(mid: string, text: string) {
    this.api.memberInput(this.id, mid, text);
    setTimeout(() => this.api.memberInput(this.id, mid, "\r"), 200);
  }
}
