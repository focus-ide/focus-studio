// One alarm in the window of a tab's alarms (alarms.ts): a line with its time, what it does and its switch; a click opens it in
// place - the drums of its time, what to do, for whom. A drag by any point of the line moves it. There is no button to start it: a time
// turned on the drums sets it, and it counts from the moment the person is done with it (settle).
import type { FocusApi } from "../bridge.js";
import type { AiPick, AlarmInfo, MemberInfo, MemberKind } from "../tabTypes.js";
import { Drum } from "./drum.js";
import { h, named } from "./helpers.js";
import { lang, t } from "./i18n.js";
import { familyName, whoEl } from "./llmIcons.js";
import { familyClass, type Members } from "./members.js";
import { aiKey, aiMark, subOf, subWord } from "./subs.js";

const svg = (path: string, w = 1.7) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
/** The alarm clock: on the button of the window, at the chat's lines of an alarm. */
export const CLOCK = svg('<circle cx="12" cy="13" r="7.2"/><path d="M12 9.2V13l2.7 1.7M6.1 3.6 3 6.5M17.9 3.6 21 6.5M7 18.4l-1.7 2M17 18.4l1.7 2"/>');
const ICON = {
  say: svg('<path d="M4 5.5h16v10.5H11l-4.2 3.4V16H4z"/>', 1.6),
  pause: svg('<path d="M8.5 5.5v13M15.5 5.5v13"/>', 2.4),
  add: svg('<circle cx="10" cy="8.2" r="3.7"/><path d="M3.5 19.5c.4-3.7 3-5.6 6.5-5.6 1.6 0 3 .4 4.1 1.2M18 13.500v6M15 16.500h6"/>'),
  wake: svg('<path d="M8 5.5v13l10.5-6.5z"/>', 1.6),
};
const ACTS: [AlarmInfo["act"], string][] = [["say", "alarm.say"], ["pause", "alarm.pause"], ["add", "alarm.add"]];

/** How far the hand goes for one number of a drum: days and hours, minutes and seconds (points). */
const SLOW = 14, FAST = 7;
/** The drums: the letter, the name, the largest number, the hand's way; and a length as their numbers. */
const DRUMS = [["D", "alarm.days", 99, SLOW], ["H", "alarm.hours", 23, SLOW], ["M", "alarm.minutes", 59, FAST], ["S", "alarm.seconds", 59, FAST]] as const;
const parts = (secs: number) => [Math.floor(secs / 86400), Math.floor(secs / 3600) % 24, Math.floor(secs / 60) % 60, secs % 60];
/** Typed words and turned drums go to the main process together, this long after the last of them (ms). */
const SOON = 300;
const FOLD_MS = 220;

const pad = (n: number) => String(n).padStart(2, "0");
export const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** Days from today to that one. */
function daysTo(d: Date): number {
  const n = new Date();
  return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) / 86400_000);
}
/** "today at 21:19", "tomorrow at 08:49", "Sat, 26 December at 08:49". */
function whenWords(d: Date): string {
  const days = daysTo(d), time = hhmm(d);
  return days === 0 ? t("alarm.today", { time }) : days === 1 ? t("alarm.tomorrow", { time })
    : t("alarm.onDay", { day: d.toLocaleDateString(lang(), { weekday: "short", day: "numeric", month: "long" }), time });
}
/** The same for the narrow place under the time left. */
function whenShort(d: Date): string {
  const days = daysTo(d), time = hhmm(d);
  return days === 0 ? t("alarm.at", { time }) : days === 1 ? t("alarm.tomorrowAt", { time })
    : `${d.toLocaleDateString(lang(), { day: "numeric", month: "short" }).replace(".", "")} ${time}`;
}
/** A length in its two largest units: "3 h 20 m", "40 min". */
function long(s: number): string {
  const d = Math.floor(s / 86400), hh = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60, n = (key: string, v: number) => t(key, { n: v });
  return d ? n("alarm.d", d) + (hh ? ` ${n("alarm.h", hh)}` : "") : hh ? n("alarm.h", hh) + (m ? ` ${n("alarm.m", m)}` : "") : m ? n("alarm.min", m) : n("alarm.s", s);
}

/** The picture behind the drums for the hour the alarm rings at; one that is not there leaves the window's own ground. */
const skyOf = (hour: number): string => `url("sky/${pad(hour)}.webp")`;
/** All of them, loaded when the first drums are shown: one that comes from the disk in the middle of its rise would jump in. */
const skies: HTMLImageElement[] = [];
function loadSkies() {
  if (skies.length) return;
  for (let hour = 0; hour < 24; hour++) { const img = new Image(); img.src = `sky/${pad(hour)}.webp`; void img.decode().catch(() => undefined); skies.push(img); }
}
/** The hour's picture comes up through transparency over the one before it, which goes away only once it is quite covered (so
 *  each fills the box, and the soft edges are the box's: two half-clear edges together would be brighter than one). */
function showSky(box: HTMLElement, hour: number) {
  if (box.dataset.hour === String(hour)) return;
  const first = box.dataset.hour === undefined, i = h("i");
  box.dataset.hour = String(hour);
  i.style.backgroundImage = skyOf(hour);
  const last = Array.from(box.querySelectorAll("i")).pop();
  if (last) last.after(i); else box.prepend(i);
  if (first) i.style.animation = "none";
  i.addEventListener("animationend", () => { while (i.previousElementSibling) i.previousElementSibling.remove(); });
}

/** What an alarm does, in a few words; the person's own words when there are some. */
export function alarmWords(a: AlarmInfo, members: Members): string {
  const text = a.text.trim();
  if (a.act === "pause") return a.who.length ? t("alarm.pauseOf", { names: a.who.map((mid) => members.get(mid)?.name ?? "").filter(Boolean).join(", ") }) : t("alarm.pauseAll");
  if (a.act === "add") return text || t("alarm.addOf", { name: a.name ?? "" });
  return text || t(a.wake ? "alarm.wakeAll" : "alarm.empty");
}

/** What the person sets in one besides its time. */
const FIELDS = ["act", "text", "wake", "warn", "who", "ai"] as const;

/** What a line needs of the window it stands in. */
export interface AlarmHost {
  readonly id: string;
  readonly api: FocusApi;
  readonly members: Members;
  /** The AIs that can be added now. */
  picks(): AiPick[];
  /** This one opens, the others close; again: it closes. */
  toggle(row: AlarmRow): void;
  /** The lines stand in another order now. */
  moved(): void;
}

export class AlarmRow {
  readonly el = h("div", "alarm-row");
  opened = false;
  dragging = false;
  /** Made just now, not folded yet: "Cancel" takes it away. In any other it takes back what was changed since it was opened. */
  made = false;
  /** Its drums were turned: it will count once the person is done with it. */
  private armed = false;
  /** As it was when it was opened. */
  private was?: AlarmInfo;
  /** What the person changed in it since then. */
  private readonly touched = new Set<(typeof FIELDS)[number]>();
  /** Its drums were turned since then: it does not ring at its moment any more. */
  private turned = false;
  /** The drums go back by themselves to the time it had. */
  private back = false;
  private readonly head = h("div", "alarm-head");
  private readonly time = h("time");
  private readonly icon = h("span", "alarm-ic");
  private readonly what = h("p");
  private readonly by = h("div", "alarm-by");
  private readonly sw = named(h("button", "alarm-sw"), t("alarm.switch"));
  private readonly body = h("div");
  /** The parts of an open one. */
  private inside?: { sky: HTMLElement; drums: HTMLElement; wheels: Drum[]; acts: HTMLElement[]; more: HTMLElement; when: HTMLElement; cancel: HTMLButtonElement; key: string };
  /** What the main process has not been told yet. */
  private wait: Partial<AlarmInfo> = {};
  private timer = 0;

  constructor(private readonly host: AlarmHost, private a: AlarmInfo) {
    const words = h("div", "alarm-words"), x = named(h("button", "alarm-x", "×"), t("alarm.delete")), fold = h("div", "alarm-fold");
    words.append(this.what, this.by);
    this.head.append(h("i", "alarm-grip"), this.time, this.icon, words, this.sw, x);
    fold.append(this.body);
    this.el.append(this.head, fold);
    this.sw.setAttribute("role", "switch");
    this.sw.addEventListener("click", () => { if (this.on) this.run(false); else if (this.rings()) this.run(true); else if (!this.opened) host.toggle(this); });
    x.addEventListener("click", () => this.remove());
    this.head.tabIndex = 0;
    this.head.addEventListener("keydown", (e) => { if (e.target === this.head && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); host.toggle(this); } });
    this.hand();
    this.paint();
  }

  get id() { return this.a.id; }
  /** Made and left as it was. */
  get blank() { const a = this.a; return !a.secs && !a.by && !a.missed && a.act === "say" && a.wake && !a.text.trim(); }
  /** There is a time and something to do. */
  private rings() { const a = this.a; return a.secs > 0 && (a.act !== "say" || a.wake || !!a.text.trim()); }

  /** It counts, or will once the person is done with it. */
  private get on() { return !!this.a.at || (this.armed && this.rings()); }

  /** The alarm as the main process has it now; what was changed here meanwhile stays. */
  set(a: AlarmInfo) {
    const was = this.a, mine = this.wait;
    if (!this.opened) this.a = { ...a, ...mine };
    else {
      // the words and the drums under the hand are the newer ones; an alarm that added its AI has taken another name, in its words too
      this.a = { ...a, ...mine, secs: was.secs, text: a.name !== was.name && mine.text === undefined ? a.text : was.text };
      if (mine.secs !== undefined) this.a.at = undefined;
      this.follow(was);
      this.more();
    }
    this.paint();
  }
  /** What changed not by the hand (it rang, an AI left, its AI has another name) changes what "Cancel" brings back, too. */
  private follow(before: AlarmInfo) {
    const a = this.a, w = this.was;
    if (!w) return;
    if (before.name && a.name !== before.name) w.text = w.text.replaceAll(before.name, a.name ?? "");
    for (const k of FIELDS) if (!this.touched.has(k)) Object.assign(w, { [k]: a[k] });
    if (!this.turned) w.at = a.at;
  }
  /** Something is not as it was when it was opened. */
  private get edited() {
    const w = this.was;
    return !!w && !this.back && (this.turned || [...this.touched].some((k) => w[k] !== undefined && JSON.stringify(w[k]) !== JSON.stringify(this.a[k])));
  }
  /** Everything as it was: the main process has it at once, the drums go back before the person's eyes. One that ran rings at
   *  its old moment, unless that has passed. */
  private undo() {
    const w = this.was!, { secs, at } = w, p: Partial<AlarmInfo> = Object.fromEntries([...this.touched].filter((k) => w[k] !== undefined).map((k) => [k, w[k]])), runs = !!at && at > Date.now();
    clearTimeout(this.timer);
    this.wait = {};
    this.touched.clear();
    this.armed = false;
    Object.assign(this.a, p);
    void this.host.api.alarmSet(this.host.id, this.a.id, this.turned ? { ...p, secs } : p);
    if (this.turned) {
      this.turned = false;
      this.a.at = runs ? at : undefined;
      void this.host.api.alarmRun(this.host.id, this.a.id, runs ? at : false);
      this.back = this.a.secs !== secs;
      parts(secs).forEach((v, i) => this.inside!.wheels[i].rewind(v));
    }
    this.more(true);
    this.paint();
  }
  /** Somebody came or left. */
  redraw() { if (this.opened) this.more(this.a.act === "pause"); this.paint(); }

  private change(p: Partial<AlarmInfo>, soon = false) {
    for (const k of FIELDS) if (k in p) this.touched.add(k);
    Object.assign(this.a, p);
    Object.assign(this.wait, p);
    clearTimeout(this.timer);
    if (soon) this.timer = window.setTimeout(() => this.flush(), SOON); else this.flush();
    this.paint();
  }
  /** Everything changed here goes to the main process. */
  flush() {
    clearTimeout(this.timer);
    if (Object.keys(this.wait).length) void this.host.api.alarmSet(this.host.id, this.a.id, this.wait);
    this.wait = {};
  }
  /** The person is done with it for now (folded it, closed the window, left Focus): one with a new time counts from here. */
  settle() {
    this.land();
    if (this.armed && this.rings()) this.run(true); else this.flush();
    this.armed = false;
  }
  /** The drums stop where they are. */
  private land() { for (const d of this.inside?.wheels ?? []) d.land(); }
  private remove() {
    clearTimeout(this.timer);
    this.wait = {};
    this.armed = false;
    void this.host.api.alarmDel(this.host.id, this.a.id);
  }
  private run(on: boolean) {
    this.armed = false;
    this.flush();
    this.a.at = on ? Date.now() + this.a.secs * 1000 : undefined;
    void this.host.api.alarmRun(this.host.id, this.a.id, on);
    this.paint();
  }

  // ---- the line ----

  /** Draws what may have changed; also once a second while the window is open. */
  paint() {
    const a = this.a, on = this.on, moment = this.back ? undefined : a.at, at = new Date(moment ?? Date.now() + a.secs * 1000);
    this.el.classList.toggle("off", !on && !this.opened);
    this.sw.classList.toggle("on", on);
    this.sw.setAttribute("aria-checked", String(on));
    this.time.textContent = moment ? long(Math.max(0, Math.ceil((moment - Date.now()) / 1000))) : a.secs ? long(a.secs) : "—";
    if (on) this.time.append(h("small", "", whenShort(at)));
    const words = a.text.trim(), wakes = a.act === "say" && !words && a.wake, icon = wakes ? "wake" : a.act;
    this.what.textContent = alarmWords(a, this.host.members);
    this.what.classList.toggle("none", a.act === "say" && !words && !a.wake);
    if (this.icon.dataset.k !== icon) { this.icon.dataset.k = icon; this.icon.innerHTML = ICON[icon]; }
    this.author(wakes);
    if (!this.inside) return;
    const p = this.inside;
    p.when.textContent = !a.secs ? t("alarm.setTime") : !this.rings() ? t("alarm.setText") : !on ? t("alarm.isOff") : t(moment ? "alarm.rings" : "alarm.will", { when: whenWords(at) });
    p.cancel.disabled = !this.made && !this.edited;
    p.drums.classList.toggle("zero", !a.secs);
    showSky(p.sky, at.getHours());
    for (const b of Array.from(p.more.querySelectorAll<HTMLElement>("[data-mid]"))) b.classList.toggle("no", b.dataset.mid ? !a.who.includes(b.dataset.mid) : !!a.who.length);
  }
  /** Who set it and what else it does. */
  private author(wakes: boolean) {
    const a = this.a, by = a.by ? this.host.members.get(a.by) : undefined;
    this.by.replaceChildren(by ? whoEl(by, familyClass(by)) : h("b", "alarm-you", t("chat.you")));
    if (a.act === "pause" ? a.warn : a.act === "say" && a.wake && !wakes && !a.by) this.by.append(h("span", "", `· ${t(a.act === "pause" ? "alarm.andWarn" : "alarm.andWake")}`));
    if (a.act === "add" && a.ai) this.by.append(h("span", "", `· ${t("alarm.andAdd")}`), this.born(a.ai, a.name ?? ""));
  }
  /** The AI it adds, in the colour it will have in the chat. */
  private born(ai: AiPick, name: string): HTMLElement {
    const el = h("span", `who ${this.colour(ai.kind)}`);
    el.append(aiMark(ai), h("b", "", name));
    return el;
  }
  private colour(kind: MemberKind): string {
    const taken = this.host.members.here().filter((m) => m.kind === kind).map((m) => m.tint);
    let tint = 0;
    while (taken.includes(tint)) tint++;
    return familyClass({ kind, tint });
  }

  // ---- opened ----

  open() {
    this.opened = true;
    this.was = { ...this.a };
    this.turned = this.back = false;
    this.touched.clear();
    this.body.replaceChildren(this.build());
    this.paint();
    requestAnimationFrame(() => this.el.classList.toggle("open", this.opened));
  }
  /** Folded by the person: what was set goes to the main process, and the chat is drawn anew, once it is folded (it would stutter). */
  close() {
    this.land();
    clearTimeout(this.timer);
    this.opened = this.made = false;
    this.el.classList.remove("open");
    this.paint();
    window.setTimeout(() => {
      if (this.opened) return;
      this.settle();
      this.inside = this.was = undefined;
      this.body.replaceChildren();
    }, FOLD_MS);
  }

  private build(): HTMLElement {
    const a = this.a, box = h("div", "alarm-in"), sky = h("div", "alarm-sky"), pics = h("div", "alarm-pics"), drums = h("div", "alarm-drums"), more = h("div"), foot = h("div", "alarm-foot"),
      when = h("span"), cancel = h("button", "", t("alarm.cancel")) as HTMLButtonElement, acts: HTMLElement[] = [], now = parts(a.secs);
    const all = DRUMS.map(([sign, name, max, px], i) => new Drum(sign, t(name), max, px, now[i], (back) => {
      const [d, hh, m, s] = all.map((x) => x.value), secs = ((d * 24 + hh) * 60 + m) * 60 + s;
      if (back && this.back) { // nobody turns it: the main process has that time already
        this.a.secs = secs;
        this.back = secs !== this.was?.secs;
        this.paint();
        return;
      }
      this.back = false;
      this.turned = true;
      if (this.a.at) this.run(false); // a running one counts anew, from the same moment as any other
      this.armed = true;
      this.change({ secs }, true);
    }));
    drums.append(...all.map((d) => d.el));
    loadSkies();
    sky.append(pics, drums);
    box.append(sky);
    if (!a.by) { // an AI's own only writes
      const row = h("div", "alarm-acts");
      for (const [act, word] of ACTS) {
        const b = h("button");
        b.innerHTML = ICON[act];
        b.append(t(word));
        b.dataset.act = act;
        b.addEventListener("click", () => { this.change({ act }); this.more(); });
        acts.push(b);
        row.append(b);
      }
      box.append(row);
    }
    cancel.addEventListener("click", () => { if (this.made) this.remove(); else if (this.edited) this.undo(); });
    foot.append(when, cancel);
    box.append(more, foot);
    this.inside = { sky: pics, drums, wheels: all, acts, more, when, cancel, key: "" };
    this.more();
    return box;
  }

  /** What the chosen act needs to know. Made anew only when it asks something else: a word being typed stays. */
  more(anew = false) {
    const p = this.inside, a = this.a;
    if (!p) return;
    const key = JSON.stringify([a.act, a.name, a.ai, this.host.picks().map(aiKey)]);
    if (key === p.key && !anew) return;
    p.key = key;
    for (const b of p.acts) b.classList.toggle("on", b.dataset.act === a.act);
    p.more.replaceChildren(...(a.by ? [this.text(t("alarm.words"))] : a.act === "pause" ? this.pauseParts() : a.act === "add" ? this.addParts() : this.sayParts()));
  }
  private sayParts() { return [this.text(t("alarm.words")), this.check("wake", t("alarm.wake")), h("div", "alarm-note in", t("alarm.wakeNote"))]; }
  private pauseParts() {
    const row = h("div", "alarm-who"), every = h("button", "every", t("alarm.everyone"));
    every.dataset.mid = "";
    every.addEventListener("click", () => this.change({ who: [] }));
    row.append(every, ...this.host.members.here().map((m) => {
      const b = h("button", familyClass(m));
      b.dataset.mid = m.id;
      b.append(aiMark(m), m.name);
      b.addEventListener("click", () => this.pick(m));
      return b;
    }));
    return [row, this.check("warn", t("alarm.warn"))];
  }
  /** One more or one less of them; all together are "everyone". */
  private pick(m: MemberInfo) {
    const all = this.host.members.here().map((x) => x.id), who = all.filter((x) => this.a.who.includes(x) !== (x === m.id));
    this.change({ who: who.length === all.length ? [] : who });
  }
  private addParts() {
    const a = this.a, ai = a.ai, row = h("div", "alarm-who"), list = this.host.picks();
    if (ai && !list.some((x) => aiKey(x) === aiKey(ai))) list.push(ai);
    row.append(...list.map((x) => {
      const b = h("button", this.colour(x.kind) + (ai && aiKey(x) === aiKey(ai) ? "" : " no other"));
      b.append(aiMark(x), familyName(x.kind) + (subOf(x)?.icon ? "" : subWord(x)));
      b.addEventListener("click", () => { this.change({ ai: x }); this.more(); });
      return b;
    }));
    if (!ai || !a.name) return [row];
    const [before, after] = t("alarm.willJoin", { name: "\n" }).split("\n"), born = h("div", "alarm-born"); // its name stands out of the words
    born.append(before, this.born(ai, a.name), after ?? "");
    return [row, born, this.text(t("alarm.wordsFor", { name: a.name })), h("div", "alarm-note", t("alarm.addNote"))];
  }
  private text(hint: string): HTMLElement {
    const el = h("textarea") as HTMLTextAreaElement;
    el.placeholder = hint;
    el.value = this.a.text;
    el.addEventListener("input", () => this.change({ text: el.value }, true));
    return el;
  }
  private check(k: "wake" | "warn", words: string): HTMLElement {
    const el = h("label", "alarm-check"), box = h("input") as HTMLInputElement;
    box.type = "checkbox";
    box.checked = this.a[k];
    box.addEventListener("change", () => this.change({ [k]: box.checked }));
    el.append(box, words);
    return el;
  }

  // ---- moved by hand ----

  /** A press and a release open it, a press and a move carry it past its neighbours, which slide out of its way. */
  private hand() {
    const e = this.el, head = this.head;
    let y0 = 0, held = false;
    head.addEventListener("pointerdown", (v) => {
      if (v.button || (v.target as Element).closest("button")) return;
      y0 = v.clientY; held = true; this.dragging = false;
      head.setPointerCapture(v.pointerId);
    });
    head.addEventListener("pointermove", (v) => {
      if (!held) return;
      let dy = v.clientY - y0;
      if (!this.dragging) {
        if (Math.abs(dy) < 5) return;
        this.dragging = true;
        e.classList.add("drag");
      }
      for (;;) {
        const a = e.previousElementSibling as HTMLElement | null, b = e.nextElementSibling as HTMLElement | null, top = e.offsetTop;
        if (a?.classList.contains("alarm-row") && top + dy < a.offsetTop + a.offsetHeight / 2) slide(a, () => a.before(e));
        else if (b?.classList.contains("alarm-row") && top + dy + e.offsetHeight > b.offsetTop + b.offsetHeight / 2) slide(b, () => b.after(e));
        else break;
        y0 += e.offsetTop - top; // its own place moved: the hand is where it was
        dy -= e.offsetTop - top;
      }
      e.style.transform = `translateY(${dy}px)`;
    });
    const done = () => {
      if (!held) return;
      held = false;
      if (!this.dragging) { this.host.toggle(this); return; }
      this.dragging = false;
      e.style.transition = "transform .15s";
      e.style.transform = "";
      window.setTimeout(() => { e.style.transition = ""; e.classList.remove("drag"); }, 160);
      this.host.moved();
    };
    head.addEventListener("pointerup", done);
    head.addEventListener("pointercancel", () => { if (this.dragging) done(); held = false; });
  }
}

/** A neighbour goes from its old place to the new one. */
function slide(o: HTMLElement, move: () => void) {
  const was = o.offsetTop;
  move();
  o.animate([{ transform: `translateY(${was - o.offsetTop}px)` }, { transform: "none" }], { duration: 140, easing: "ease-out" });
}
