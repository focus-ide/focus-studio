// The AIs settled in a tab: their names and colours, their list above the chat (a card each in its own colours: the
// family's emblem, the name, a state dot, under the name what it does right now; the last card adds one), the accounts'
// limits (they stand under the chat's input), and the menu of each. A left click addresses it in the chat's input, a
// right click opens the menu: its console, stop, pause, model and effort, compact, a new conversation, out of the tab.
import type { AutoHolds, LensApi } from "./bridge.js";
import type { AllLimits, LimitWin, MemberInfo, MemberKind, MemberState } from "./tabTypes.js";
import { t } from "./i18n.js";
import { confirmYesNo, showError } from "./filesPanel.js";
import { claudeModels, claudeModelName, niceSlug, CLAUDE_EFFORTS, type CodexModel } from "./models.js";

/** Shades a family's messages take in turn (style.css .fam-claude.tint-N, .fam-codex.tint-N). */
const TINTS = 4;
const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** The families' emblems: a burst of rays, a knot. */
const EMBLEM: Record<MemberKind, string> = {
  claude: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14.2 12.2 23.2 12.8M13.8 13.2 20.5 17.7M13.0 14.0 16.9 22.1M11.8 14.2 11.3 22.2M10.8 13.8 5.7 21.3M10.0 13.0 2.8 16.5M9.8 11.8 0.8 11.2M10.2 10.8 3.5 6.3M11.0 10.0 7.1 1.9M12.2 9.8 12.7 1.8M13.2 10.2 18.3 2.7M14.0 11.0 21.2 7.5"/></svg>',
  codex: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/></svg>',
};

/** "Claude John", "GPT Colin": the family word and the AI's own name in the tab. */
export const fullName = (m: MemberInfo) => `${t(m.kind === "claude" ? "member.claude" : "member.codex")} ${m.name}`.trim();
/** The classes that colour an element as this AI's: its family's oval, its own shade of the background and frame. */
export const familyClass = (m: Pick<MemberInfo, "kind" | "tint">) => `fam-${m.kind} tint-${Math.max(0, m.tint || 0) % TINTS}`;

/** What an AI does now, in a few plain words. waits: a question on its screen; ran: its process was up already;
 *  until: held by the autopause (ms). */
export function doingText(st: MemberState | undefined, waits: boolean, ran: boolean, paused: boolean, until?: number): string {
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

/** A moment (ms): the time today, else the day and the time. */
function clock(ms: number): string {
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString() ? d.toTimeString().slice(0, 5)
    : d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** The accounts' limits: per account that has AIs in the tab its emblem and a small meter for each window; the moment a
 *  window renews is in the tooltip, and beside the meter once little is left. */
export function limitLines(l: AllLimits, kinds: Set<MemberKind>): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const kind of ["claude", "codex"] as MemberKind[]) {
    const a = l[kind];
    if (!a || !kinds.has(kind)) continue;
    const tips: string[] = [t(kind === "claude" ? "member.claude" : "member.codex")], parts: HTMLElement[] = [];
    const win = (w: LimitWin | undefined, key: string) => {
      if (!w) return;
      const gone = !!w.resets && w.resets * 1000 <= Date.now(); // renewed since the last numbers came
      const pct = gone ? 0 : Math.max(0, Math.min(100, Math.round(w.pct)));
      const part = h("span", `lim${pct >= LIM_HOT ? " hot" : pct >= LIM_WARM ? " warm" : ""}`), bar = h("i", "lim-bar"), fill = h("i");
      fill.style.width = `${pct}%`;
      bar.append(fill);
      part.append(h("span", "", t(key)), bar, h("b", "", `${pct}%`));
      if (w.resets && !gone) {
        tips.push(t(`${key}Tip`, { n: pct, when: clock(w.resets * 1000) }));
        if (pct >= LIM_WARM) part.append(h("span", "", t("limits.till", { when: clock(w.resets * 1000) })));
      }
      parts.push(part);
    };
    win(a.five, "limits.five");
    win(a.week, "limits.week");
    if (!parts.length) continue;
    const row = h("div", `mem-limit fam-${kind}`), emb = h("span", "emb");
    emb.innerHTML = EMBLEM[kind];
    row.append(emb, ...parts);
    row.title = tips.join("\n");
    out.push(row);
  }
  return out;
}

/** A limit's meter turns yellow, then red, from these shares (percent). */
const LIM_WARM = 75, LIM_HOT = 90;

/** Puts a menu at (x, y), inside the window. */
function clamp(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  el.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
}

/** sub: its click shows this in the menu's place. */
export interface MenuItem { text: string; tip?: string; off?: boolean; run?: () => void; sub?: () => HTMLElement }
let openPopup: (() => void) | undefined;
/** A small menu at (x, y); closes on Esc, a press outside it, or an item's click. */
export function popup(x: number, y: number, build: (close: () => void) => HTMLElement, cls = ""): () => void {
  openPopup?.();
  const el = h("div", `views-menu mem-menu ${cls}`.trim());
  const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) close(); };
  const close = () => {
    if (openPopup === close) openPopup = undefined;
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
/** The rows of such a menu. */
export function menuRows(items: MenuItem[], close: () => void): HTMLElement {
  const box = h("div", "mem-menu-rows");
  for (const it of items) {
    const b = h("button", "", it.text) as HTMLButtonElement;
    if (it.tip) b.title = it.tip;
    b.disabled = !!it.off;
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

let codexOnce: Promise<CodexModel[]> | undefined;
/** ChatGPT's models, asked of Codex once per run (again after an empty answer). */
function codexModels(api: LensApi): Promise<CodexModel[]> {
  return (codexOnce ??= api.codexModels().then((l) => { if (!l.length) codexOnce = undefined; return l; }, () => { codexOnce = undefined; return []; }));
}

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
  private codex: CodexModel[] = [];
  /** /compact asked for while the AI worked: typed in when it is free. */
  private readonly compactNext = new Set<string>();
  private readonly cells = new Map<string, { el: HTMLElement; line: HTMLElement; name: HTMLElement; upd: HTMLElement }>();
  private open?: string;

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

  constructor(private readonly id: string, private readonly api: LensApi) {
    this.plus.append(h("b", "", "+"), h("span", "", t("member.invite")));
    this.plus.title = t("member.addTip");
    this.plus.addEventListener("click", () => {
      const r = this.plus.getBoundingClientRect();
      popup(r.left, r.bottom + 4, (close) => menuRows((["claude", "codex"] as MemberKind[]).map((kind) => ({
        text: t(kind === "claude" ? "member.addClaude" : "member.addCodex"), run: () => void this.add(kind),
      })), close));
    });
    this.root.append(this.row);
    void api.duoPaused(id).then((p) => this.setPaused(p)).catch(() => undefined);
    void api.duoAuto(id).then((a) => this.setHolds(a)).catch(() => undefined);
    void api.duoModels(id).then((p) => { this.picks = p ?? {}; }).catch(() => undefined);
    void codexModels(api).then((l) => { this.codex = l; });
  }

  here(): MemberInfo[] { return this.list.filter((m) => !m.gone); }
  get(mid: string): MemberInfo | undefined { return this.list.find((m) => m.id === mid); }
  state(mid: string): MemberState | undefined { return this.states.get(mid); }
  busy(mid: string): boolean { const s = this.states.get(mid); return !!s?.running && s.state === "busy"; }
  name(mid: string): string { const m = this.get(mid); return m ? fullName(m) : mid; }

  set(list: MemberInfo[]) {
    this.list = list;
    for (const mid of [...this.states.keys()]) if (!this.here().some((m) => m.id === mid)) this.states.delete(mid);
    this.draw();
    this.onChange?.();
  }
  setState(mid: string, st: MemberState) {
    this.states.set(mid, st);
    if (st.running) this.ran.add(mid);
    if (st.model) this.picks[mid] = undefined; // its own word about the model is newer than the pick
    this.flushCompact();
    this.draw();
    this.onChange?.();
  }
  setPaused(p: Record<string, boolean> | undefined) { this.paused = p ?? {}; this.draw(); }
  setHolds(a: AutoHolds | undefined) { this.holds = a ?? {}; this.draw(); }
  setLimits(l: AllLimits | null | undefined) { this.limits = l ?? {}; this.drawLimits(); }
  /** Whose console is open: its cell gets a frame. */
  setOpen(mid: string | undefined) { this.open = mid; this.draw(); }
  redraw() { this.flushCompact(); this.draw(); }

  async add(kind: MemberKind) {
    const why = await this.api.memberAdd(this.id, kind);
    if (why) void showError(why);
  }

  private draw() {
    const here = this.here();
    if (!this.plus.parentElement) this.row.prepend(this.plus); // the cells stand before it
    for (const [mid, c] of this.cells) if (!here.some((m) => m.id === mid)) { c.el.remove(); this.cells.delete(mid); }
    for (const m of here) {
      let c = this.cells.get(m.id);
      if (!c) {
        const el = h("button", "mem-cell"), emb = h("span", "emb"), text = h("span", "mem-text"), top = h("span", "mem-top");
        const name = h("b", "mem-name"), line = h("span", "mem-line");
        emb.innerHTML = EMBLEM[m.kind];
        // its program has an update that starts with its next run: a mark in the card's corner
        const upd = h("i", "mem-upd", "↑");
        upd.title = t("member.updateTip");
        upd.hidden = true;
        top.append(name, h("i", "mem-dot"));
        text.append(top, line);
        el.append(emb, text, upd);
        el.addEventListener("click", () => this.onAddress?.(m));
        el.addEventListener("contextmenu", (e) => { e.preventDefault(); this.menu(m.id, e.clientX, e.clientY); });
        c = { el, line, name, upd };
        this.cells.set(m.id, c);
      }
      const st = this.states.get(m.id), waits = this.waits(m.id) || (this.asked(m.id) && !this.busy(m.id)), paused = !!this.paused[m.id], hold = paused ? this.holds[m.id] : undefined;
      c.el.className = `mem-cell ${familyClass(m)}`;
      c.el.classList.toggle("open", this.open === m.id);
      c.el.classList.toggle("busy", this.busy(m.id) && !waits);
      c.el.classList.toggle("wait", waits || st?.state === "wait");
      c.el.classList.toggle("paused", paused);
      c.el.classList.toggle("off", !st?.running);
      const text = doingText(st, waits, this.ran.has(m.id), paused, hold ? hold.until * 1000 : undefined);
      if (c.name.textContent !== fullName(m)) c.name.textContent = fullName(m);
      if (c.line.textContent !== text) c.line.textContent = text;
      c.upd.hidden = !st?.update;
      c.el.title = [text, ...(st?.update ? [t("member.updateTip")] : []), t("member.cellTip")].join("\n");
      if (c.el.parentElement !== this.row) this.row.insertBefore(c.el, this.plus);
    }
    this.drawLimits();
  }

  private drawLimits() {
    this.limitsBox.replaceChildren(...limitLines(this.limits, new Set(this.here().map((m) => m.kind))));
    this.limitsBox.hidden = !this.limitsBox.childElementCount;
  }

  // ---------- the menu of one AI ----------

  menu(mid: string, x: number, y: number) {
    const m = this.get(mid);
    if (!m || m.gone) return;
    const who = fullName(m), st = this.states.get(mid), paused = !!this.paused[mid], busy = this.busy(mid);
    const cur = this.current(mid);
    const hold = paused ? this.holds[mid] : undefined;
    popup(x, y, (close) => {
      const box = h("div");
      const head = h("div", `mem-menu-head ${familyClass(m)}`);
      head.append(h("span", "oval", who));
      box.append(head, menuRows([
        { text: t(this.open === mid ? "member.consoleHide" : "member.console"), run: () => this.onConsole?.(mid) },
        { text: t("member.stop"), tip: t("member.stopTip"), off: !busy && !this.waits(mid), run: () => this.api.memberStop(this.id, mid) },
        { text: t(paused ? "member.resume" : "member.pause"),
          tip: (hold ? t("member.heldTip", { limit: t(hold.kind === "five" ? "member.limitFive" : "member.limitWeek"), n: Math.round(hold.pct), when: clock(hold.until * 1000) }) + "\n" : "") +
            t(paused ? "member.resumeTip" : "member.pauseTip"),
          run: () => this.api.duoPause(this.id, mid, !paused) },
        { text: t("member.model", { what: cur ? `${this.modelName(m, cur.model)}${cur.effort ? ` · ${cur.effort}` : ""}` : "…" }) + (st?.next ? " …" : ""),
          tip: t("member.modelTip"), sub: () => this.modelBox(m, close) },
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
    if (!(await confirmYesNo(t("member.resetQ", { who: fullName(m) }), t("member.resetText")))) return;
    await this.api.memberReset(this.id, m.id);
  }
  private async remove(m: MemberInfo) {
    if (!(await confirmYesNo(t("member.removeQ", { who: fullName(m) }), t("member.removeText")))) return;
    await this.api.memberRemove(this.id, m.id);
  }

  /** What it runs (or is switching to): model id and effort. */
  private current(mid: string): { model: string; effort: string } | undefined {
    const st = this.states.get(mid), id = st?.model?.id?.toLowerCase().replace(/\[.*$/, "");
    return st?.next ?? this.picks[mid] ?? (st?.model ? { model: id || st.model.name, effort: st.model.effort ?? "" } : undefined);
  }
  private modelName(m: MemberInfo, id: string): string {
    if (m.kind === "codex") return this.codex.find((x) => x.slug === id)?.name ?? niceSlug(id);
    return claudeModelName(id) ?? (this.states.get(m.id)?.model?.name || id);
  }

  /** The models by full name with the version, then the effort levels the chosen one has. */
  private modelBox(m: MemberInfo, close: () => void): HTMLElement {
    const box = h("div", "mdl-box");
    let picked: string | undefined;
    const button = (text: string, on: boolean, click: () => void) => {
      const b = h("button", on ? "on" : "", text);
      b.addEventListener("click", click);
      return b;
    };
    const fill = () => {
      const cur = this.current(m.id), model = picked ?? cur?.model;
      box.replaceChildren(h("div", "hd", t("strip.model")));
      let efforts: string[], def: string | undefined;
      // a model chosen: switched to at once with the effort it had (or the model's own default when it lacks it); the
      // menu stays open for the effort
      const pick = (id: string, has: string[], d?: string) => {
        const e = cur?.effort && has.includes(cur.effort) ? cur.effort : d && has.includes(d) ? d : has.includes("high") ? "high" : has[0];
        if (!e) return;
        this.apply(m.id, id, e);
        picked = id;
        fill();
      };
      if (m.kind === "codex") {
        if (!this.codex.length) box.append(h("div", "mdl-none", t(codexOnce ? "member.modelsLoading" : "member.modelsNone")));
        const r = h("div", "row");
        for (const x of this.codex) r.append(button(x.name, x.slug === model, () => pick(x.slug, x.efforts, x.def)));
        box.append(r);
        const x = this.codex.find((y) => y.slug === model);
        efforts = x?.efforts ?? (cur?.effort ? [cur.effort] : []);
        def = x?.def;
      } else { // one row per family, newest first: every button names the version ("Opus 5.5")
        const all = claudeModels();
        for (const f of [...new Set(all.map((x) => x.family))]) {
          const r = h("div", "row");
          for (const x of all.filter((y) => y.family === f)) r.append(button(x.name, x.id === model, () => pick(x.id, CLAUDE_EFFORTS)));
          box.append(r);
        }
        efforts = CLAUDE_EFFORTS;
      }
      if (!efforts.length || !model) return;
      box.append(h("div", "hd", t("strip.effort")));
      const r = h("div", "row"), effort = cur && cur.model === model ? cur.effort : def;
      for (const e of efforts) r.append(button(e, e === effort, () => { this.apply(m.id, model, e); close(); }));
      box.append(r);
    };
    fill();
    if (m.kind === "codex" && !this.codex.length) void codexModels(this.api).then((l) => { this.codex = l; if (box.isConnected) fill(); });
    return box;
  }

  private apply(mid: string, model: string, effort: string) {
    this.picks[mid] = { model, effort };
    this.api.duoSetModel(this.id, mid, model, effort);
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
