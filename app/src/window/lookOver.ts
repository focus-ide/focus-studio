// A model, a sound, a text or a table large over the tab's page, as the pictures are (pictureDrum.ts): a model is turned and lit there, and the rounds it
// was given in stand over it - from one to another the view and the light stay as they are, so that they can be compared.
import { cachePut } from "./cache.js";
import { h, named } from "./helpers.js";
import { t } from "./i18n.js";
import { markTools } from "./marking.js";
import { restBoxes } from "./modelBox.js";
import { LOOK_KEY, type Look, lookNow, lookPage, modelShot, seenOf, type ShotApi, type Told } from "./modelShots.js";
import { sameThing, type Thing } from "./things.js";

/** What was given in a round: the models of it. */
export interface LookRound { no: number; things: Thing[] }
export interface LookPack { title: string; rounds: LookRound[]; round?: number; given?: true }

/** Opens it at a thing; none: it cannot be shown so. */
export async function lookOver(page: HTMLElement, id: string, api: ShotApi, pack: LookPack, x: Thing, none: () => void) {
  const rounds = !x.model ? [] : pack.rounds.map((r) => ({ no: r.no, things: r.things.filter((y) => y.model) })).filter((r) => r.things.length);
  const from = rounds.findIndex((r) => r.no === pack.round && r.things.some((y) => y.main.path === x.main.path)), at = from >= 0 ? from : rounds.findIndex((r) => r.things.some((y) => y.main.path === x.main.path));
  const all = at < 0 ? [{ no: 1, things: [x] }] : rounds, url = await api.resultLook(id, all.flatMap((r) => r.things.map((y) => seenOf(y)))).catch(() => "");
  if (!url) none(); else if (page.isConnected) new LookWindow(page, id, api, pack, all, Math.max(0, at), x, url);
}

class LookWindow {
  private readonly el = h("div", "chat-view look");
  private readonly win = h("div", "look-win");
  private readonly name = h("span", "look-name");
  private readonly why = h("div", "look-why");
  private readonly dots = h("div", "look-dots");
  private readonly rounds: HTMLButtonElement[];
  private readonly page_: ReturnType<typeof lookPage>;
  private readonly tools: ReturnType<typeof markTools>;
  private readonly before = document.activeElement as HTMLElement | null;
  private readonly goOn = restBoxes();
  private thing: Thing;

  constructor(private readonly page: HTMLElement, id: string, api: ShotApi, { title, given }: LookPack, private readonly all: LookRound[], private round: number, x: Thing, url: string) {
    this.thing = all[round].things.find((y) => y.main.path === x.main.path) ?? x;
    const top = h("div", "pics-top"), rounds = h("div", "pics-rounds"), close = named(h("button", "pics-x", "×"), t("chat.closeImage"));
    this.rounds = all.length < 2 ? [] : all.map((r, i) => { const b = named(h("button", "", String(r.no)), t("flow.round", { no: r.no })) as HTMLButtonElement; b.addEventListener("click", () => this.turnTo(i)); return b; });
    top.append(h("b", "", title), this.name);
    if (this.rounds.length) { rounds.append(h("span", "", t("pics.rounds")), ...this.rounds); top.append(rounds); }
    this.tools = markTools(page, { box: this.win, over: true, // without the head and the settings
      rect: () => { const r = this.win.getBoundingClientRect(), low = x.model ? 70 : 0; return new DOMRect(r.left, r.top + 56, r.width, Math.max(80, r.height - 56 - low)); },
      about: () => ({ what: [this.things.length > 1 || !given ? `${title} ${this.thing.name === title ? "" : this.thing.name}`.trim() : title, ...(given ? [t("flow.round", { no: this.all[this.round].no })] : [])].join(", "), paths: [this.thing.main.path] }) });
    top.append(this.dots, ...this.tools.els, close);
    close.addEventListener("click", () => this.close());
    this.page_ = lookPage(url, { as: "pop", at: this.no(), ...(x.model ? { set: lookNow(page, true) } : {}) }, (m) => this.hear(m));
    this.page_.el.title = x.main.name;
    this.page_.el.addEventListener("load", () => this.page_.el.focus());
    this.win.classList.toggle("model", !!x.model);
    if (x.model) { // its picture until it stands there itself
      const img = document.createElement("img");
      img.draggable = false;
      img.hidden = true;
      this.win.append(img);
      this.ground(lookNow(page, true));
      void modelShot(id, api, seenOf(this.thing)).then((p) => { if (p) { img.src = p.src; img.hidden = false; } });
    }
    this.why.hidden = true;
    this.win.append(this.page_.el, this.why, top);
    this.el.append(this.win);
    this.el.tabIndex = -1;
    this.el.setAttribute("role", "dialog");
    this.el.setAttribute("aria-label", title);
    this.el.addEventListener("click", (e) => { if (e.target === this.el) this.close(); });
    document.addEventListener("keydown", this.key, true);
    page.append(this.el);
    this.marks();
    this.el.focus({ preventScroll: true });
  }

  private close() {
    document.removeEventListener("keydown", this.key, true);
    this.page_.close();
    this.tools.off();
    this.el.remove();
    this.goOn();
    if (this.before?.isConnected) this.before.focus({ preventScroll: true });
  }
  private get things() { return this.all[this.round].things; }
  /** The number of the one that is looked at among all of them, as the page has them. */
  private no() { return this.all.slice(0, this.round).reduce((n, r) => n + r.things.length, 0) + Math.max(0, this.things.indexOf(this.thing)); }

  private hear(m: Told) {
    if (m.ready) this.win.classList.add("ready");
    if (m.stands === this.no() || m.ready) { this.win.classList.remove("waits"); this.why.hidden = true; }
    if (m.failed && (m.at ?? 0) === this.no()) { this.win.classList.remove("waits"); this.win.classList.add("ready"); this.why.hidden = false; this.why.textContent = `${this.thing.main.name}: ${t("windows.cannot")}`; this.why.title = m.failed; }
    if (m.set) { this.ground(m.set); cachePut(LOOK_KEY, m.set, 0); }
    if (m.key) this.does(m.key);
  }
  private ground({ ground = 1 }: Look) { for (const k of [0, 1, 2, 3]) this.win.classList.toggle(`ground-${k}`, ground === k); }

  private marks() {
    const several = this.things.length > 1;
    this.tools.now();
    this.name.textContent = several ? this.thing.name : "";
    this.rounds.forEach((b, i) => { b.classList.toggle("on", i === this.round); b.setAttribute("aria-pressed", String(i === this.round)); });
    this.dots.replaceChildren(...(!several ? [] : this.things.map((x) => { const b = named(h("button", x === this.thing ? "on" : ""), x.name); b.addEventListener("click", () => this.go(this.round, x)); return b; })));
  }
  private go(round: number, x: Thing) {
    if (x === this.thing) return;
    this.round = round;
    this.thing = x;
    this.marks();
    this.win.classList.add("waits");
    this.page_.say({ go: this.no() });
  }
  private turnTo(i: number) { const r = this.all[i], x = r && i !== this.round ? sameThing(this.thing, this.things, r.things) : undefined; if (x) this.go(i, x); }

  private does(key: string): boolean {
    const step = (n: number) => { const x = this.things[this.things.indexOf(this.thing) + n]; if (x) this.go(this.round, x); };
    if (key === "Escape") this.close(); else if (key === "ArrowLeft") step(-1); else if (key === "ArrowRight") step(1); else if (key === "ArrowUp") this.turnTo(this.round - 1); else if (key === "ArrowDown") this.turnTo(this.round + 1); else return false;
    return true;
  }
  private readonly key = (e: KeyboardEvent) => {
    if (!this.el.isConnected) { this.close(); return; } // its tab is closed
    if (getComputedStyle(this.el).visibility === "hidden" || this.page.querySelector(".mark-window") || e.ctrlKey || e.altKey || e.metaKey) return;
    const at = document.activeElement, mine = !at || at === document.body || this.el.contains(at);
    if ((mine || e.key === "Escape") && this.does(e.key)) { e.preventDefault(); e.stopPropagation(); }
  };
}
