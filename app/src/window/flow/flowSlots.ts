// How many AIs work at once in the tab: small signs in the head of the Workflow frame, "at work / at most" of each sort; a click opens the numbers to be
// changed. How few there can be main tells, with who needs them (main/flow/slots.ts).
import type { FlowPlaces, FlowSlot, FlowWait } from "../../flowTypes.js";
import { h, named } from "../helpers.js";
import { lang, t } from "../i18n.js";
import { familyName, llmIcon } from "../llmIcons.js";

const MOST = 12;
const COG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.500" y="5" width="17" height="14" rx="2.500"/><path d="M7.500 9.500l3 2.500-3 2.500M12.500 15h4"/></svg>';
/** Why a square or a copy does not go on: all of the sort it needs are at work, or too little memory is left beside them (free: bytes). */
export const waitsFor = (k: FlowWait, free?: number) => (k === "memory" ? (free === undefined ? t("flow.waitsMemory") : t("flow.waitsMemoryFree", { free: (free / 1024 ** 3).toLocaleString(lang(), { maximumFractionDigits: 1 }) })) : k === "program" ? t("flow.waitsProgram") : t("flow.waitsAi", { who: familyName(k) }));
const markOf = (k: FlowSlot) => { if (k !== "program") return llmIcon(k); const el = h("span", "flow-cog"); el.innerHTML = COG; return el; };
const called = (k: FlowSlot) => (k === "program" ? t("flow.programs") : familyName(k));

interface Row { el: HTMLElement; now: HTMLElement; no: HTMLElement; less: HTMLButtonElement; more: HTMLButtonElement; why: HTMLElement }

export class Places {
  readonly root = h("div", "flow-places");
  private readonly signs = named(h("button", "flow-pbtn"), t("flow.places")) as HTMLButtonElement;
  private card?: HTMLElement;
  private readonly rows = new Map<FlowSlot, Row>();
  private all: FlowPlaces[] = [];

  /** put: so many of this sort from now on. */
  constructor(private readonly put: (k: FlowSlot, n: number) => void) {
    this.root.hidden = true;
    this.root.append(this.signs);
    this.signs.addEventListener("click", () => (this.card ? this.close() : this.open()));
  }

  set(all: FlowPlaces[]) {
    this.all = all;
    this.root.hidden = !all.length;
    if (!all.length) this.close();
    this.signs.replaceChildren(...all.map((p) => {
      const el = h("span", `flow-place${p.waits ? " full" : ""}`);
      el.append(markOf(p.kind), `${p.busy}/${p.most}`);
      return el;
    }));
    if (this.card) this.fill();
  }

  private readonly outside = (e: Event) => { if (!this.root.contains(e.target as Node)) this.close(); };
  private readonly key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); this.close(); } };
  private open() {
    this.card = h("div", "flow-pcard");
    this.card.append(h("b", "", t("flow.places")), h("p", "", t("flow.placesNote")));
    this.root.append(this.card);
    this.fill();
    document.addEventListener("pointerdown", this.outside, true);
    document.addEventListener("keydown", this.key, true);
  }
  close() {
    this.card?.remove();
    this.card = undefined;
    this.rows.clear();
    document.removeEventListener("pointerdown", this.outside, true);
    document.removeEventListener("keydown", this.key, true);
  }
  /** The rows stay the same elements: a button keeps under the cursor what it did. */
  private fill() {
    for (const [k, r] of [...this.rows]) if (!this.all.some((p) => p.kind === k)) { r.el.remove(); this.rows.delete(k); }
    for (const p of this.all) {
      const r = this.rows.get(p.kind) ?? this.row(p.kind), least = Math.max(1, p.least);
      r.no.textContent = String(p.most);
      r.now.textContent = [t("flow.placeNow", { n: p.busy }), ...(p.waits ? [t("flow.placeWaits", { n: p.waits })] : [])].join(", ");
      r.less.disabled = p.most <= least;
      r.more.disabled = p.most >= MOST;
      r.why.textContent = p.least > 1 ? t(p.block ? "flow.placeLeastIn" : "flow.placeLeast", { n: p.least, block: p.block, names: p.names.join(", ") }) : "";
    }
  }
  private row(k: FlowSlot): Row {
    const el = h("div", "flow-prow"), who = h("span", "flow-pwho"), now = h("small", ""), no = h("b", "flow-pno"), why = h("p", "flow-pwhy");
    const step = (sign: string, name: string, by: number) => {
      const b = named(h("button", "flow-pstep", sign), t(name, { who: called(k) })) as HTMLButtonElement;
      b.addEventListener("click", () => { const p = this.all.find((x) => x.kind === k); if (p) this.put(k, p.most + by); });
      return b;
    };
    const less = step("−", "flow.placeFewer", -1), more = step("+", "flow.placeMore", 1);
    who.append(h("span", "", called(k)), now);
    el.append(markOf(k), who, less, no, more, why);
    this.card!.append(el);
    const r: Row = { el, now, no, less, more, why };
    this.rows.set(k, r);
    return r;
  }
}
