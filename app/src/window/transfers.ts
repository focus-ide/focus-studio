// What goes on with tabs that have no page of their own here: the export of a closed one, an import, a folder that programs still hold. One pill in the
// tab bar, before the tabs' summary; a click on it shows each of them with its progress, "Stop" and what came of it. Nothing lies over the pages.
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import { popup } from "./members.js";

/** How far a transfer is, besides its percents: what is done now (none: an import), the seconds left when that can be told, the seconds without a move when there are many. */
export interface TransferStep { step?: "list" | "compare" | "pack"; left?: number; still?: number }
/** The time left in words. */
export const leftWords = ({ left, still }: TransferStep) => (still ? t("transfer.still", { n: still }) : left === undefined ? "" : left < 60 ? t("transfer.leftLess") : t("transfer.left", { n: Math.round(left / 60) }));

/** Its end. short: on the pill; notes: what else is to be known; file: what "Show in folder" shows. */
export interface TransferEnd { text: string; short: string; notes?: string[]; file?: string; error?: boolean }
export interface Transfer {
  progress(pct: number, more?: TransferStep): void;
  end(e: TransferEnd): void;
  /** It is over and there is nothing to say about it. */
  gone(): void;
}
interface Row { el: HTMLElement; short: () => string; ended?: TransferEnd }

const rows: Row[] = [];
/** A good end without notes leaves the pill by itself. */
const SEEN_MS = 20_000;
const WIDTH = 340;
const pill = h("button") as HTMLButtonElement, words = h("span"), more = h("small");
pill.id = "transfers";
pill.append(words, more);

function draw() {
  if (!pill.isConnected) {
    pill.title = t("transfer.pillTip");
    pill.addEventListener("click", open);
    document.getElementById("tabbar")!.insertBefore(pill, document.getElementById("claude-sum") ?? document.getElementById("update"));
  }
  const now = rows.find((r) => r.ended?.error) ?? rows.find((r) => !r.ended) ?? rows[0]; // (what went wrong is said first)
  pill.hidden = !now;
  if (!now) return;
  words.textContent = now.short();
  more.textContent = rows.length > 1 ? `+${rows.length - 1}` : "";
  pill.className = now.ended ? (now.ended.error ? "bad" : "done") : "";
}
function open() {
  const r = pill.getBoundingClientRect();
  popup(r.right - WIDTH, r.bottom + 5, () => {
    const box = h("div", "transfer-rows");
    box.append(...rows.map((x) => x.el));
    return box;
  }, "transfer-menu");
}

/** what: a line that names it; short: its word on the pill, with its percents. */
export function transfer(what: string, short: (pct?: number) => string, o: { stop?: () => void; reveal?: (file: string) => void } = {}): Transfer {
  let pct: number | undefined;
  const el = h("div", "transfer-row"), label = h("div", "transfer-text", what), track = h("div", "transfer-bar wait"), fill = h("i"), left = h("div", "transfer-note"), acts = h("div", "transfer-acts");
  track.append(fill);
  el.append(label, track, acts);
  const row: Row = { el, short: () => row.ended?.short ?? short(pct) };
  const button = (text: string, fn: () => void) => { const b = h("button", "dlg-secondary small", text); b.addEventListener("click", fn); acts.append(b); };
  const gone = () => {
    const i = rows.indexOf(row);
    if (i < 0) return;
    rows.splice(i, 1);
    const menu = el.closest(".transfer-menu");
    el.remove();
    if (menu && !menu.querySelector(".transfer-row")) menu.remove();
    draw();
  };
  if (o.stop) { acts.append(left); button(t("transfer.stop"), () => { label.textContent = t("transfer.stopping"); o.stop!(); }); }
  rows.push(row);
  draw();
  return {
    progress(n, m = {}) {
      pct = n;
      track.classList.remove("wait");
      fill.style.width = `${n}%`;
      left.textContent = m.step === "compare" && !m.still ? t("transfer.comparing") : leftWords(m);
      draw();
    },
    end(e) {
      row.ended = e;
      label.textContent = e.text;
      el.classList.toggle("err", !!e.error);
      track.remove();
      for (const n of e.notes ?? []) el.insertBefore(h("div", "transfer-note", n), acts);
      acts.replaceChildren();
      if (e.file) button(t("transfer.reveal"), () => o.reveal?.(e.file!));
      button(t("common.ok"), gone);
      if (!e.error && !e.notes?.length) setTimeout(gone, SEEN_MS);
      draw();
    },
    gone,
  };
}
