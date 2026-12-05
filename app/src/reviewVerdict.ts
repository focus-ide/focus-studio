import { t } from "./i18n.js";

// Review verdict card (review tab, top of the git column): Claude's review_verdict - can the branch be merged, impact
// rows the project's review instructions ask for, and problem + fix pairs for the PR author, each copyable.

export type Effect = "worse" | "better" | "none";
export interface Impact { name: string; effect: Effect; confidence: number }
export interface Recommendation { problem: string; fix: string }
export interface Verdict {
  merge: boolean;
  confidence: number;
  impacts: Impact[];
  recommendations: Recommendation[];
  /** The reviewed ref the verdict is about: a verdict of another branch is not shown. */
  ref?: string;
}

const pct = (v: unknown) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** A verdict from the server or from the saved window state; undefined if it is not one. */
export function toVerdict(raw: unknown, ref?: string): Verdict | undefined {
  const o = raw as any;
  if (!o || typeof o !== "object" || typeof o.merge !== "boolean") return undefined;
  const impacts: Impact[] = (Array.isArray(o.impacts) ? o.impacts : [])
    .map((i: any) => ({
      name: str(i?.name),
      effect: (i?.effect === "worse" || i?.effect === "better" ? i.effect : "none") as Effect,
      confidence: pct(i?.confidence),
    }))
    .filter((i: Impact) => i.name);
  const recommendations: Recommendation[] = (Array.isArray(o.recommendations) ? o.recommendations : [])
    .map((r: any) => ({ problem: str(r?.problem), fix: str(r?.fix) }))
    .filter((r: Recommendation) => r.problem || r.fix);
  return { merge: o.merge, confidence: pct(o.confidence), impacts, recommendations, ref: str(o.ref) || ref || undefined };
}

/** One recommendation as compact text: "problem — fix". */
export function recText(r: Recommendation): string {
  return r.problem && r.fix ? `${r.problem} — ${r.fix}` : r.problem || r.fix;
}

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const ICON = (body: string) =>
  `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const COPY = ICON('<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V3.8a1.3 1.3 0 0 0-1.3-1.3H3.8a1.3 1.3 0 0 0-1.3 1.3v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7"/>');
const DONE = ICON('<path d="M3 8.5 6.5 12 13 4.5"/>');

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no focus or no permission: the old way */ }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.cssText = "position:fixed;left:-9999px;top:0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* ignore */ }
  ta.remove();
  return ok;
}

/** Copy icon: copies what text() gives; a check mark for a moment says it is done. */
function copyButton(tip: string, text: () => string): HTMLElement {
  const b = h("button", "rv-copy");
  b.innerHTML = COPY;
  b.title = tip;
  b.setAttribute("aria-label", tip);
  let timer = 0;
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!(await copyText(text()))) return;
    b.innerHTML = DONE;
    b.classList.add("done");
    b.title = t("verdict.copied");
    clearTimeout(timer);
    timer = window.setTimeout(() => { b.innerHTML = COPY; b.classList.remove("done"); b.title = tip; }, 1200);
  });
  return b;
}

/** One line of the card: name (cut with "…", full text in the tooltip), a short colored word, the confidence. */
function line(name: string, word: string, cls: string, confidence: number, extra = ""): HTMLElement {
  const row = h("div", "rv-row" + (extra ? " " + extra : ""));
  const n = h("span", "rv-name", name);
  n.title = name;
  const p = h("span", "rv-pct", `${confidence}%`);
  p.title = t("verdict.confTip");
  row.append(n, h("span", "rv-word " + cls, word), p);
  return row;
}

export class VerdictCard {
  readonly root = h("div", "rv-card");
  verdict?: Verdict;

  /** Show a verdict; undefined hides the card. */
  set(v?: Verdict) {
    this.verdict = v;
    this.root.replaceChildren();
    this.root.classList.toggle("on", !!v);
    if (!v) return;
    this.root.classList.toggle("yes", v.merge);
    this.root.classList.toggle("no", !v.merge);
    const top = line(t("verdict.merge"), t(v.merge ? "verdict.yes" : "verdict.no"), v.merge ? "better" : "worse", v.confidence, "merge");
    top.title = t("verdict.tip");
    this.root.appendChild(top);
    if (v.impacts.length) {
      const rows = h("div", "rv-rows");
      for (const i of v.impacts) rows.appendChild(line(i.name, t("verdict." + i.effect), i.effect, i.confidence));
      this.root.appendChild(rows);
    }
    if (v.recommendations.length) {
      const recs = h("div", "rv-recs");
      const head = h("div", "rv-recs-head");
      head.append(h("span", "", t("verdict.recs")),
        copyButton(t("verdict.copyAll"), () => v.recommendations.map(recText).join("\n")));
      const list = h("ol", "rv-list");
      for (const r of v.recommendations) {
        const li = h("li");
        const body = h("div", "rv-rec");
        if (r.problem) body.appendChild(h("span", "rv-problem", r.problem));
        if (r.fix) body.appendChild(h("span", "rv-fix", r.fix));
        li.append(body, copyButton(t("verdict.copy"), () => recText(r)));
        list.appendChild(li);
      }
      recs.append(head, list);
      this.root.appendChild(recs);
    }
  }
}
