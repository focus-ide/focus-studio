// Experts in the drawing of a scheme: what stands on the step of one, the card of one that others ask - at the right of all steps, with a line to each who asks: solid - it has to, dotted - it may - and what is
// shown and done where an expert is not here.
import type { ConsultAsk } from "../../expertTypes.js";
import type { FlowAsked, FlowExpert, FlowRun, FlowScheme, FlowSquare } from "../../flowTypes.js";
import { confirmYesNo, showError } from "../confirmDialogs.js";
import { h, words } from "../helpers.js";
import { t } from "../i18n.js";
import { llmIcon } from "../llmIcons.js";
import { type MenuItem, menuRows, popup, STRONGEST } from "../members.js";
import type { FlowApi } from "./flowApi.js";
import { aiDisc, type Hue } from "./flowDiscs.js";
import type { Box, FlowPlan, Size } from "./flowLayout.js";
import { took } from "./flowParts.js";
import type { Scene } from "./flowScene.js";
import type { SideCard } from "./flowWatch.js";

/** Who stands in a step an expert does (main/flow/graph.ts). */
export const EXPERT = "expert";
export const GOLD: Hue = ["#f0d27a", "#a47a1e"], RED: Hue = ["#ff8a8a", "#a3343b"];
/** The consultations of the tab (../consults.ts). */
export interface Talks { find(no: number): { a: ConsultAsk } | undefined; open(no: number): void }
/** So wide is the card of one that others ask, in a frame that has the room and in a narrow one; so far it stands from the steps. */
const WIDE = 252, SLIM = 196, FAR = 74, NEAR = 50, NARROW = 900, APART = 18;
const NS = "http://www.w3.org/2000/svg";
let marks = 0;

/** All that was asked in a run, inside of its things too, in its order. */
const askedIn = (r: FlowRun | undefined): FlowAsked[] => r?.calls.flatMap((c) => [...(c.advice ?? []), ...(c.subs ?? []).flatMap((x) => askedIn(x.run))]).filter((x) => x.no) ?? [];

export class FlowExperts {
  talks?: Talks;
  /** Where it is told how long they have been at it, by the numbers of the questions. */
  private lines: { el: HTMLElement; no: number; brief: boolean }[] = [];

  private readonly clock = window.setInterval(() => this.tick(), 5000);

  constructor(private readonly id: string, private readonly api: FlowApi) {}
  dispose() { clearInterval(this.clock); }

  /** What is drawn is a run, not the scheme alone. */
  private run = false;
  /** Why each of its team does not take part; no: in this question. */
  private outOf(x: FlowExpert, no?: number): (string | undefined)[] {
    const asked = no === undefined ? undefined : this.talks?.find(no)?.a;
    if (!asked || asked.seats.length !== x.seats.length) return x.seats.map((s) => s.missing);
    this.outs.set(no!, asked.seats.filter((s) => s.state === "out").length);
    return asked.seats.map((s) => (s.state === "out" ? s.why ?? "?" : undefined));
  }
  /** How many had dropped out of the questions that are drawn; fell: more have since, the drawing has to be made anew. */
  private outs = new Map<number, number>();
  fell(): boolean { return [...this.outs].some(([no, n]) => (this.talks?.find(no)?.a.seats.filter((s) => s.state === "out").length ?? n) !== n); }
  /** Who of its team does not take part: in this question, or if it were asked now. */
  without(x: FlowExpert, no?: number): HTMLElement[] {
    const out = this.outOf(x, no).flatMap((why, i) => (why === undefined ? [] : [{ name: x.seats[i]?.name ?? "?", why }]));
    if (!out.length) return [];
    const el = h("div", "flow-xwithout", t("flow.xWithout", { who: out.map((s) => s.name).join(", ") }));
    el.title = out.map((s) => `${s.name}: ${s.why}`).join("\n");
    return [el];
  }
  /** Everything is drawn anew. */
  begin(run: boolean) { this.lines = []; this.outs.clear(); this.run = run; }
  tick() { this.lines = this.lines.filter((x) => x.el.isConnected); for (const { el, no, brief } of this.lines) { const text = this.told(no, brief); if (text !== el.textContent) el.textContent = text; } }
  private told(no: number, brief: boolean): string { const a = this.talks?.find(no)?.a; return !a || a.state !== "thinking" ? t("flow.xWait") : `${brief ? "" : `${t("flow.xThink")} · `}${took(Date.now() - (a.startedAt ?? a.at))}`; }
  /** How it stands with a question that is open; a click shows the consultation. */
  going(no: number, before = ""): HTMLElement {
    const el = h("button", "flow-xgo"), text = h("span", "", this.told(no, !!before));
    el.append(h("i"), ...(before ? [`${before} · `] : []), text);
    el.title = t("flow.xOpen");
    this.opens(el, no);
    this.lines.push({ el: text, no, brief: !!before });
    return el;
  }
  private opens(el: HTMLElement, no: number) { el.addEventListener("click", (e) => { e.stopPropagation(); this.talks?.open(no); }); }
  discs(x: FlowExpert, no?: number): HTMLElement[] { const out = this.outOf(x, no); return x.seats.slice(0, 5).map((s, i) => { const d = aiDisc({ kind: s.kind, tint: 0 }, s.name); d.classList.toggle("out", out[i] !== undefined); return d; }); }

  /** Why it cannot be asked, and what the user can do about it. */
  mends(expert: string, x: FlowExpert): HTMLElement[] {
    const why = h("div", "flow-xwhy", [...(x.why ? [`${x.why[0].toUpperCase()}${x.why.slice(1)}.`] : []), ...(x.carried ? [t("flow.xCarried")] : []), ...(this.run ? [] : [t("flow.xNoRun")])].join(" ")), row = h("div", "flow-xdo");
    const button = (text: string, go: (at: HTMLElement) => unknown, main = false) => { const b = h("button", main ? "main" : "", text); b.addEventListener("click", (e) => { e.stopPropagation(); void go(b); }); row.append(b); };
    if (x.carried) button(t("flow.xAdd"), () => this.add(x), true);
    if (x.state === "off") button(t("flow.xOn"), () => this.api.expertSwitch(x.id, true).catch((e) => showError(words(e))), true);
    button(t("flow.xSwap"), (at) => this.swap(expert, x, at));
    return [why, row];
  }
  kicker(x: FlowExpert): string { return x.state === "ok" ? t("flow.expert") : t(x.state === "none" ? "flow.xNone" : x.state === "off" ? "flow.xOff" : "flow.xOut"); }
  /** It stands in the place of the one the scheme names: a click changes that. */
  instead(expert: string, x: FlowExpert): HTMLElement[] {
    if (!x.instead) return [];
    const b = h("button", "flow-xinstead", t("flow.xInstead", { name: x.instead }));
    b.title = t("flow.xSwap");
    b.addEventListener("click", (e) => { e.stopPropagation(); void this.swap(expert, x, b); });
    return [b];
  }
  /** The card that came with the scheme: somebody else wrote it, so it is read first. */
  private async add(x: FlowExpert) {
    const c = await this.api.flowExpertCard(this.id, x.id).catch(words);
    if (typeof c !== "object") return void showError(c || t("flow.xNone"));
    const more = h("div", "flow-xread"), part = (title: string, text: string) => more.append(h("h4", "", title), h("div", "", text)), team = h("div", "flow-xteam");
    for (const m of c.members) { const one = h("span"); one.append(llmIcon(m.kind), [m.model === STRONGEST ? t("exp.strongest") : m.model ?? t("exp.ownModel"), m.effort].filter(Boolean).join(", ")); team.append(one); }
    if (c.about) more.append(h("div", "", c.about));
    more.append(h("h4", "", t("flow.xWho")), team);
    part(t("flow.xWords"), c.words);
    for (const s of c.skills) { part(`${t("flow.xSkill", { name: s.id })}${s.kept ? ` (${t("flow.xKept")})` : ""}`, s.text); if (s.more) more.append(h("div", "", t("flow.xMore", { files: s.more.join(", ") }))); }
    if (!(await confirmYesNo(t("flow.xAddQ", { name: c.name }), t("flow.xAddText"), more))) return;
    const why = await this.api.flowExpertAdd(this.id, x.id, c.print).catch(words);
    if (why) void showError(why);
  }
  private async swap(expert: string, x: FlowExpert, at: HTMLElement) {
    const list = await this.api.expertsGet().catch(() => []), put = async (by?: string) => { const why = await this.api.flowExpertSwap(this.id, expert, by).catch(words); if (why) void showError(why); };
    if (!at.isConnected) return;
    const items: MenuItem[] = [...(x.instead ? [{ text: t("flow.xOwn", { name: x.instead }), run: () => put() }] : []), ...list.filter((y) => y.on && !y.why && y.id !== x.id && !(x.instead && y.id === expert)).map((y) => ({ text: y.name, tip: y.about, run: () => put(y.id) }))];
    const b = at.getBoundingClientRect();
    popup(b.left, b.bottom + 4, (close) => menuRows(items.length ? items : [{ text: t("flow.xNobody"), off: true }], close));
  }

  // ---- the card of one that others ask ----

  /** The cards at the side and their lines, for a scheme that is being laid out. sc: which part of the drawing a step is in now (a folded stage has several); more: cards of others that stand there too. Undefined: nobody stands there. */
  sides(s: FlowScheme, r: FlowRun | undefined, sc: Scene, all: Record<string, FlowExpert>, more: SideCard[] = []): Sides | undefined {
    const part = new Map<string, string>(), put = (q: FlowSquare, id: string): void => { part.set(q.id, id); for (const y of q.each?.scheme.squares ?? []) put(y, id); };
    for (const x of sc.items.values()) for (const q of x.stage?.squares ?? (x.q ? [x.q] : [])) put(q, x.id);
    const squares = (y: FlowScheme): FlowSquare[] => y.squares.flatMap((q) => [q, ...(q.each ? squares(q.each.scheme) : [])]), links = new Map<string, Map<string, { must: boolean; on: boolean }>>(), running = r?.state === "running";
    const now = new Set<string>(), see = (y: FlowRun | undefined): void => { for (const c of y?.calls ?? []) { if (c.state === "open") for (const a of c.advice ?? []) if (a.state === "asked") now.add(`${c.square}\n${a.expert}`); for (const z of c.subs ?? []) see(z.run); } };
    if (running) see(r);
    for (const q of squares(s)) for (const { expert, must } of q.advice ?? []) {
      const at = part.get(q.id);
      if (!at) continue;
      const own = links.get(expert) ?? new Map<string, { must: boolean; on: boolean }>(), was = own.get(at);
      links.set(expert, own.set(at, { must: !!must || !!was?.must, on: now.has(`${q.id}\n${expert}`) || !!was?.on }));
    }
    if (!links.size && !more.length) return undefined;
    const asked = askedIn(r).filter((x) => x.by), svg = document.createElementNS(NS, "svg"), defs = document.createElementNS(NS, "defs");
    svg.setAttribute("class", "flow-xlines");
    svg.append(defs);
    const cards = [...links].map(([expert, own]) => {
      const x = all[expert] ?? { id: expert, name: expert, about: "", seats: [], state: "none" as const }, bad = x.state !== "ok", el = h("div", `flow-xp${bad ? " bad" : ""}`), top = h("div", "flow-xtop"), name = h("div", "flow-xname"), hers = asked.filter((y) => y.expert === expert), open = running ? hers.filter((y) => y.state === "asked") : [];
      name.append(h("b", "", x.name), h("small", "", this.kicker(x)), ...this.instead(expert, x));
      if (!bad) { const d = h("div", "flow-xdiscs"); d.append(...this.discs(x, open.at(-1)?.no)); top.append(d); }
      top.append(name);
      el.append(top, ...(bad ? this.mends(expert, x) : [...open.map((y) => this.going(y.no)), ...this.without(x, open.at(-1)?.no)]));
      if (!bad && !open.length && hers.length) el.append(h("div", "flow-xwhy", t("flow.xAsks", { n: hers.length })));
      el.classList.toggle("on", open.length > 0);
      el.title = x.about;
      el.dataset.part = `expert ${expert}`;
      const last = open.at(-1) ?? hers.at(-1);
      if (last) { el.classList.add("click"); this.opens(el, last.no); }
      const id = `flow-xa-${++marks}`, hue = (bad ? RED : GOLD)[0], mark = document.createElementNS(NS, "marker");
      for (const [k, v] of Object.entries({ id, viewBox: "0 0 10 10", refX: 7, refY: 5, markerWidth: 10, markerHeight: 10, markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" })) mark.setAttribute(k, String(v));
      mark.innerHTML = `<path d="M2 1.500L7 5L2 8.500" fill="none" stroke="${hue}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
      defs.append(mark);
      const ways = [...own].map(([at, y]) => {
        const p = document.createElementNS(NS, "path"), tip = document.createElementNS(NS, "title");
        tip.textContent = `${s.squares.find((q) => q.id === at)?.what ?? at.replace(/^stage\//, "")}: ${t(y.must ? "flow.xMust" : "flow.xMay")}`;
        p.setAttribute("class", `${y.must ? "must" : "may"}${y.on ? " on" : ""}`);
        p.setAttribute("stroke", hue);
        for (const k of ["marker-start", "marker-end"]) p.setAttribute(k, `url(#${id})`);
        p.append(tip);
        svg.append(p);
        return { at, p };
      });
      return { el, ways };
    });
    for (const x of more) svg.append(...x.ways.map((w) => w.p), ...(x.chain ? [x.chain] : []));
    return new Sides([...cards, ...more], svg, sc);
  }
}

export class Sides {
  constructor(private readonly cards: SideCard[], readonly svg: SVGSVGElement, private readonly sc: Scene) {}
  get els(): HTMLElement[] { return this.cards.map((c) => c.el); }
  /** Beside the steps that ask, clear of everything that lies there. lies: the names on the lines, lines: the drawing's own. Tells how much the whole takes with them. */
  place(plan: FlowPlan, view: number, lies: Box[], lines: SVGElement): Size {
    const slim = view < NARROW, wide = slim ? SLIM : WIDE, gap = slim ? NEAR : FAR, box = (id: string) => plan.boxes.get(id)!;
    for (const { el } of this.cards) { el.style.width = `${wide}px`; el.classList.toggle("slim", slim); }
    const high = this.cards.map((c) => c.el.offsetHeight), mid = this.cards.map((c) => c.ways.reduce((n, w) => n + box(w.at).y + box(w.at).h / 2, 0) / c.ways.length), order = this.cards.map((_c, i) => i).sort((a, b) => mid[a] - mid[b]), top = new Map<number, number>();
    let low = 0;
    for (const i of order) { const y = Math.max(low, mid[i] - high[i] / 2, 14); top.set(i, y); low = y + high[i] + APART; }
    const y0 = Math.min(...top.values(), ...this.cards.flatMap((c) => c.ways.map((w) => box(w.at).y))) - 10, y1 = Math.max(low, ...this.cards.flatMap((c) => c.ways.map((w) => box(w.at).y + box(w.at).h))) + 10;
    const round = Array.from(lines.querySelectorAll<SVGPathElement>(".flow-line:is(.past, .back) > .way"), (p) => { const b = p.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
    const x = Math.max(...[...plan.boxes.values(), ...plan.zones.values(), ...lies, ...round].filter((b) => b.y < y1 && b.y + b.h > y0).map((b) => b.x + b.w)) + gap;
    this.cards.forEach((c, i) => {
      const y = top.get(i)!, n = c.ways.length, step = Math.min(30, (high[i] - 30) / Math.max(1, n));
      c.el.style.left = `${Math.round(x)}px`;
      c.el.style.top = `${Math.round(y)}px`;
      [...c.ways].sort((a, b) => box(a.at).y - box(b.at).y).forEach((w, k) => {
        const b = box(w.at), it = this.sc.items.get(w.at)!, row = this.sc.rows[it.row], end = { x: x - 7, y: y + high[i] / 2 + (k - (n - 1) / 2) * step };
        // (one that stands before others in its row is left over them)
        if (it.col < it.of - 1) {
          const edge = Math.max(...row.map((id) => box(id).x + box(id).w)) + 6, bend = Math.max(24, (end.x - edge) / 2), over = lies.filter((l) => l.x < edge && l.x + l.w > b.x + b.w - 60 && l.y < b.y - 5 && l.y + l.h > b.y - 25);
          const up = Math.min(b.y - 15, ...over.map((l) => l.y - 7)), from = Math.max(b.x + 50, Math.min(b.x + b.w - 40, ...over.map((l) => l.x - 14))); // (above the names on the lines)
          w.p.setAttribute("d", `M${from},${b.y - 5}L${from},${up + 12}Q${from},${up} ${from + 12},${up}L${edge},${up}C${edge + bend},${up} ${end.x - bend},${end.y} ${end.x},${end.y}`);
        } else {
          const from = { x: b.x + b.w + 7, y: b.y + b.h / 2 }, bend = Math.max(24, (end.x - from.x) / 2);
          w.p.setAttribute("d", `M${from.x},${from.y}C${from.x + bend},${from.y} ${end.x - bend},${end.y} ${end.x},${end.y}`);
        }
      });
    });
    let above: number | undefined; // (those who look on hang on one thread, from the first to the last)
    for (const i of order) if (this.cards[i].ways.some((y) => y.p.classList.contains("watch"))) { const c = this.cards[i], from = above, to = top.get(i)!; above = to + high[i]; if (c.chain) c.chain.setAttribute("d", from === undefined || to <= from ? "" : `M${x + 26},${from + 3}L${x + 26},${to - 3}`); }
    const w = Math.max(plan.w, x + wide + 20), h_ = Math.max(plan.h, low);
    this.svg.setAttribute("width", String(w));
    this.svg.setAttribute("height", String(h_));
    return { w, h: h_ };
  }
}
