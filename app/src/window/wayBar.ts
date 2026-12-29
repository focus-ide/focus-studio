// A branch on its way to another folder, said where the person looks: over the top of the chat and in the head of the git panel.
import type { BranchWay, WayWait } from "../bridge.js";
import { h } from "./helpers.js";
import { t } from "./i18n.js";

const DONE_MS = 2200; // "there" stays that long
/** From one folder to the other; at the end a tick. */
const ICON = `<svg class="way-ic" viewBox="0 0 34 16" aria-hidden="true"><path class="way-line" d="M7 8h20"/><circle class="way-from" cx="4.5" cy="8" r="2.7"/>
  <circle class="way-to" cx="29.5" cy="8" r="2.7"/><circle class="way-dot" cx="4.5" cy="8" r="2.9"/><path class="way-ok" d="M11 8.2l4 3.8 8-8.6"/></svg>`;

const STEPS = {
  wait: "way.waits", "": "way.look", last: "way.last", lock: "way.lock", net: "way.net", fetch: "way.fetch", copy: "way.copy", files: "way.files", held: "way.held", back: "way.back", subs: "way.subs",
} as const;

export class WayBar {
  readonly root = h("div", "way");
  private readonly text = h("span", "way-text");
  private readonly more = h("span", "way-more");
  private readonly stopBtn = h("button", "gp-btn") as HTMLButtonElement;
  private way?: BranchWay;
  private tick = 0;
  private hide = 0;

  /** wide: over the chat. A line below for the tabs whose AIs wait for the end of it; when the move itself waits: for what, and what the
   *  person can do. */
  constructor(private readonly tabId: string, private readonly wide?: { stop(key: string): void; cancel(): void }) {
    this.root.setAttribute("role", "status");
    const words = h("div", "way-words"), line = h("div", "way-first");
    line.append(this.text, this.more);
    words.append(line);
    this.root.innerHTML = ICON;
    this.root.append(words);
    if (!wide) return;
    words.append(h("div", "way-note", t("way.note")));
    const buttons = h("div", "way-btns"), cancel = h("button", "gp-btn", t("way.cancel"));
    this.stopBtn.addEventListener("click", () => { if (this.way?.wait) wide.stop(this.way.wait.key); });
    cancel.addEventListener("click", () => wide.cancel());
    buttons.append(this.stopBtn, cancel);
    this.root.append(buttons);
  }

  get on() { return !!this.way; }

  set(way: BranchWay) {
    window.clearTimeout(this.hide);
    window.clearInterval(this.tick);
    this.way = way;
    this.draw();
    this.root.classList.remove("done");
    this.root.style.minWidth = this.root.style.minHeight = "";
    this.root.classList.toggle("waits", way.step === "wait"); // nothing changes yet
    this.root.classList.toggle("all", way.main && way.step !== "wait"); // the project's AIs wait
    this.root.classList.add("on");
    this.tick = window.setInterval(() => this.draw(), 1000);
  }
  /** there: the branch is where it was to be. */
  over(there: boolean) {
    const w = this.way;
    if (!w) return;
    this.way = undefined;
    window.clearInterval(this.tick);
    if (!there) { this.root.classList.remove("on"); return; }
    // the size stays: only the words change
    this.root.style.minWidth = `${this.root.offsetWidth}px`;
    this.root.style.minHeight = `${this.root.offsetHeight}px`;
    this.say(t(w.main ? "way.inMain" : "way.open", { branch: w.branch }));
    this.more.textContent = "";
    this.root.classList.add("done");
    this.hide = window.setTimeout(() => this.root.classList.remove("on"), DONE_MS);
  }

  /** What it waits for is said over the chat; the head of the git panel has no room for it. */
  private drawWait(w: BranchWay) {
    const { wait } = w;
    this.say(t("way.waits", { branch: w.branch }) + (this.wide && wait ? ":" : ""));
    this.more.textContent = this.wide && wait ? why(wait) : "";
    this.stopBtn.hidden = !wait?.stops;
    this.stopBtn.disabled = !!w.stopping;
    this.stopBtn.textContent = t(w.stopping ? "way.stopping" : "way.stop");
  }

  /** A long name of a branch is cut: whole in the tooltip. */
  private say(s: string) { this.text.textContent = this.text.title = s; }

  private draw() {
    const w = this.way!, s = Math.round((Date.now() - w.at) / 1000);
    if (w.step === "wait") { this.drawWait(w); return; }
    this.say(!w.main ? t("way.opens", { branch: w.branch }) : w.tab === this.tabId ? t("way.goes", { branch: w.branch }) : t("way.goesOther", { branch: w.branch, title: w.title }));
    const step = t(STEPS[w.step]);
    this.more.textContent = s >= 3 ? `${step} · ${t("way.sec", { n: String(s) })}` : step;
  }
}

const WHY = { build: "way.why.build", test: "way.why.test", edit: "way.why.edit", run: "way.why.run", turn: "way.why.turn", asks: "way.why.asks", step: "way.why.step" } as const;
/** "in the tab “A” a build is running (bash build.sh, 2 min)" */
function why(w: WayWait): string {
  const s = w.at ? Math.round((Date.now() - w.at) / 1000) : 0;
  const more = [w.cmd, s >= 60 ? t("way.min", { n: String(Math.floor(s / 60)) }) : s >= 3 ? t("way.sec", { n: String(s) }) : ""].filter(Boolean).join(", ");
  return t(WHY[w.what], { where: w.here ? t("way.here") : t("way.there", { title: w.title }), ai: w.ai }) + (more ? ` (${more})` : "");
}
