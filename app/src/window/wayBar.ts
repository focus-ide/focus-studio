// A branch on its way to another folder, said where the person looks: over the top of the chat and in the head of the git panel.
import type { BranchWay } from "../bridge.js";
import { h } from "./helpers.js";
import { t } from "./i18n.js";

const DONE_MS = 2200; // "there" stays that long
/** From one folder to the other; at the end a tick. */
const ICON = `<svg class="way-ic" viewBox="0 0 34 16" aria-hidden="true"><path class="way-line" d="M7 8h20"/><circle class="way-from" cx="4.5" cy="8" r="2.7"/>
  <circle class="way-to" cx="29.5" cy="8" r="2.7"/><circle class="way-dot" cx="4.5" cy="8" r="2.9"/><path class="way-ok" d="M11 8.2l4 3.8 8-8.6"/></svg>`;

const STEPS = {
  "": "way.look", last: "way.last", lock: "way.lock", net: "way.net", fetch: "way.fetch", copy: "way.copy", files: "way.files", held: "way.held", back: "way.back", subs: "way.subs",
} as const;

export class WayBar {
  readonly root = h("div", "way");
  private readonly text = h("span", "way-text");
  private readonly more = h("span", "way-more");
  private way?: BranchWay;
  private tick = 0;
  private hide = 0;

  /** note: a line below for the tabs whose AIs wait for the end of it. */
  constructor(private readonly tabId: string, note = false) {
    this.root.setAttribute("role", "status");
    const words = h("div", "way-words"), line = h("div", "way-first");
    line.append(this.text, this.more);
    words.append(line);
    if (note) words.append(h("div", "way-note", t("way.note")));
    this.root.innerHTML = ICON;
    this.root.append(words);
  }

  get on() { return !!this.way; }

  set(way: BranchWay) {
    window.clearTimeout(this.hide);
    window.clearInterval(this.tick);
    this.way = way;
    this.draw();
    this.root.classList.remove("done");
    this.root.style.minWidth = this.root.style.minHeight = "";
    this.root.classList.toggle("all", way.main); // the project's AIs wait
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

  /** A long name of a branch is cut: whole in the tooltip. */
  private say(s: string) { this.text.textContent = this.text.title = s; }

  private draw() {
    const w = this.way!, s = Math.round((Date.now() - w.at) / 1000);
    this.say(!w.main ? t("way.opens", { branch: w.branch }) : w.tab === this.tabId ? t("way.goes", { branch: w.branch }) : t("way.goesOther", { branch: w.branch, title: w.title }));
    const step = t(STEPS[w.step]);
    this.more.textContent = s >= 3 ? `${step} · ${t("way.sec", { n: String(s) })}` : step;
  }
}
