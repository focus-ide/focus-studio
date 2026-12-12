// Strip under the input panel: context of this tab, the account's 5-hour and weekly limits, voice buttons.
// Data: Claude's status line JSON (main posts it here). Voice: Claude Code's own push-to-talk (hold mode, key = space):
// while recording the strip "holds" space for Claude (a space every 30 ms, like key auto-repeat); a pause = release.
// Claude Code 2.1.x gives no machine-readable voice state and binds keys only in the global keybindings.json, and its tap
// mode always submits; so the state is read from the screen, and any missing sign is reported, never guessed through.
import { t, lang } from "./i18n.js";

/** One limit window: used percent (0-100+) and the reset moment (unix seconds). */
export interface LimitWin { pct: number; resets: number }
export interface Limits { five?: LimitWin; week?: LimitWin; at: number }
/** Model of the tab's Claude session from its status line: name, id, effort level (null: the model has none), fast mode. */
export interface ModelInfo { name: string; id: string; effort: string | null; fast: boolean }

/** /model aliases (each = the newest of its family) and the versions offered for each, newest first. */
const VERSIONS: Record<string, string[]> = {
  opus: ["5.5", "5", "4.8", "4.7", "4.6", "4.5"],
  sonnet: ["5.5", "5", "4.6", "4.5"],
  haiku: ["5.5", "4.5"],
  fable: ["5.2", "5.1", "5"],
  mythos: ["5.2", "5.1", "5"],
};
const MODELS = Object.keys(VERSIONS);
/** A version's model id: claude-opus-4-7. */
const versionId = (family: string, v: string) => `claude-${family}-${v.replace(".", "-")}`;

// A version this list does not know yet (a new release: "opus" already gives it) is learned from the status line of
// any tab and kept for later runs: the version row offers it from then on.
const SEEN_KEY = "focus.modelVersions";
const seen: Record<string, string[]> = (() => {
  try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
})();
const newestFirst = (a: string, b: string) => {
  const [a1, a2 = 0] = a.split(".").map(Number), [b1, b2 = 0] = b.split(".").map(Number);
  return b1 - a1 || b2 - a2;
};
/** The versions offered for a family: the known ones and the ones met since, newest first. */
const versionsOf = (family: string) => [...new Set([...(VERSIONS[family] ?? []), ...(seen[family] ?? [])])].sort(newestFirst);
function learnVersion(id: string) {
  // claude-opus-5-6, claude-opus-5-6[1m], claude-opus-4-20250514 (a date, not a minor version)
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id.toLowerCase());
  if (!m || !VERSIONS[m[1]]) return;
  const v = m[3] ? `${m[2]}.${m[3]}` : m[2];
  if (versionsOf(m[1]).includes(v)) return;
  (seen[m[1]] ??= []).push(v);
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* kept for this run */ }
}
const EFFORTS = ["low", "medium", "high", "xhigh", "max", "auto"]; // /effort levels ("auto" = the default)
export const CLAUDE_EFFORTS = EFFORTS;

/** Every Claude model with its version as a full name ("Opus 5.5") and its id (claude-opus-5-5), newest first per family. */
export function claudeModels(): { id: string; name: string; family: string }[] {
  return MODELS.flatMap((f) => versionsOf(f).map((v) => ({ id: versionId(f, v), name: `${f[0].toUpperCase()}${f.slice(1)} ${v}`, family: f })));
}
/** The full name of a Claude model id (claude-opus-5-5[1m] -> "Opus 5.5"); undefined for an id of no known family. */
export function claudeModelName(id: string): string | undefined {
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id.toLowerCase());
  if (!m || !VERSIONS[m[1]]) return undefined;
  learnVersion(id);
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[3] ? `${m[2]}.${m[3]}` : m[2]}`;
}

const FIVE_H = 5 * 3600, WEEK = 7 * 24 * 3600;
const REPEAT_MS = 30;      // space "auto-repeat"; Claude sees a release after 120 ms without one
const START_WAIT_MS = 1500; // Claude must show "keep holding / listening" by then, otherwise voice is not working
const SETTLE_MS = 400;      // "Stop and send": Enter this long after "Transcribing…" stops being redrawn
const TRANSCRIBE_WAIT_MS = 3000; // after release Claude must show "Transcribing…" (or "No speech") by then
const TRANSCRIBE_MAX_MS = 60_000; // "Transcribing…" longer than this: Claude is stuck

const MIC = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="5.5" y="1.8" width="5" height="8" rx="2.5"/><path d="M3.2 7.6a4.8 4.8 0 0 0 9.6 0M8 12.4v2"/></svg>';
const STOP = '<svg viewBox="0 0 16 16"><rect x="4" y="4" width="8" height="8" rx="1.6" fill="currentColor"/></svg>';
const UP = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V3.5M4 7.5 8 3.5l4 4"/></svg>';

const ANSI = /\x1b\[[0-9;?<>=]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;
const LEVELS = "▁▂▃▄▅▆▇█";

let limits: Limits | undefined;
const strips = new Set<StatusStrip>();
let ticker: number | undefined;

/** The app's one limits snapshot (account-wide): every tab's strip shows it. */
export function setLimits(l: Limits | null | undefined) {
  if (!l) return;
  limits = l;
  for (const s of strips) s.drawLimits();
}

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function h(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Label, bar (fill + optional time tick), value, optional "until …". */
class Meter {
  readonly root: HTMLElement;
  private fill = h("i");
  private tick = h("u");
  private val = h("span", "val", "—");
  private until = h("span", "lbl until");
  /** Tooltip; a narrow strip hides "until …", so the tooltip carries it too. */
  tip = "";
  constructor(cls: string, label: string, withTime: boolean) {
    this.root = h("span", "b " + cls);
    const bar = h("span", "bar");
    bar.append(this.fill);
    if (withTime) bar.append(this.tick);
    this.root.append(h("span", "lbl", label), bar, this.val);
    if (withTime) this.root.append(this.until);
    this.set(null);
  }
  /** used, time: 0..100 (time = share of the window gone); null = no data. */
  set(used: number | null, time?: number, until?: string) {
    this.root.classList.toggle("empty", used === null);
    this.fill.style.width = used === null ? "0" : Math.min(100, Math.max(0, used)) + "%";
    this.val.textContent = used === null ? "—" : `${Math.round(used)}%`;
    this.tick.hidden = used === null || time === undefined;
    if (time !== undefined) this.tick.style.left = `calc(${time}% - 1px)`;
    this.root.classList.toggle("over", used !== null && time !== undefined && used > time);
    this.until.textContent = until ?? "";
    this.root.title = until ? `${until}\n${this.tip}` : this.tip;
  }
}

export class StatusStrip {
  readonly root = h("div", "strip");
  private ctx = new Meter("ctx", t("strip.context"), false);
  private five = new Meter("lim", t("strip.five"), true);
  private week = new Meter("lim", t("strip.week"), true);
  private voice = h("span", "voice");
  private mdl = h("button", "mdl");
  private model?: ModelInfo;
  private menu?: HTMLElement;
  private menuOff = (e: Event) => {
    if (e instanceof KeyboardEvent ? e.key === "Escape" : !this.menu?.contains(e.target as Node) && e.target !== this.mdl) this.closeMenu();
  };
  // voice
  private rec = false;
  private repeat?: number;
  private clock?: number;
  private started = 0;
  private spaces = 0;
  private heard = false;      // Claude showed its recording state
  private startTimer?: number;
  // After release: waiting for Claude to transcribe; submit = press Enter once the transcript is in.
  private after?: { submit: boolean; seen: boolean; settle?: number; give?: number; cap?: number };
  private waveEl = h("span", "wave");
  private timeEl = h("span", "rec-time", "0:00");
  private tail = "";
  private levels: string[] = [];

  constructor(private write: (data: string) => void) {
    this.ctx.tip = this.ctx.root.title = t("strip.contextTip");
    this.five.tip = this.five.root.title = t("strip.fiveTip");
    this.week.tip = this.week.root.title = t("strip.weekTip");
    this.mdl.hidden = true;
    this.mdl.title = t("strip.modelTip");
    this.mdl.addEventListener("click", () => (this.menu ? this.closeMenu() : this.openMenu()));
    this.root.append(this.mdl, this.ctx.root, this.five.root, this.week.root, this.voice);
    for (let i = 0; i < 6; i++) this.waveEl.append(h("s"));
    this.drawVoice();
    this.drawLimits();
    strips.add(this);
    // One timer for the whole app: the time tick moves and "until …" stays right.
    ticker ??= window.setInterval(() => { for (const s of strips) s.drawLimits(); }, 30_000);
  }

  /** Context share of this tab (null: no messages yet). */
  setContext(pct: number | null) { this.ctx.set(pct); }

  /** Model and effort of the tab's session (status line; null: not known yet). */
  setModel(m: ModelInfo | null | undefined) {
    if (!m) return;
    const text = m.name + (m.effort ? ` · ${m.effort}` : "") + (m.fast ? " ⚡" : "");
    this.model = m;
    learnVersion(m.id);
    this.mdl.hidden = false;
    if (this.mdl.textContent !== text) this.mdl.textContent = text;
    if (this.menu) this.fillMenu();
  }

  /** Menu over the model chip: models and effort levels; a pick types /model or /effort into Claude. */
  private openMenu() {
    this.menu = h("div", "mdl-menu");
    document.body.appendChild(this.menu);
    this.fillMenu();
    const r = this.mdl.getBoundingClientRect(), mh = this.menu.offsetHeight;
    this.menu.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - this.menu.offsetWidth - 6))}px`;
    this.menu.style.top = `${Math.max(6, r.top - mh - 6)}px`;
    document.addEventListener("pointerdown", this.menuOff, true);
    document.addEventListener("keydown", this.menuOff, true);
  }
  private fillMenu() {
    const menu = this.menu!, m = this.model, id = (m?.id ?? "").toLowerCase();
    menu.replaceChildren();
    const row = (title: string, items: string[], on: (v: string) => boolean, cmd: (v: string) => string) => {
      menu.append(h("div", "hd", title));
      const r = h("div", "row");
      for (const v of items) {
        const b = h("button", on(v) ? "on" : "", v);
        b.addEventListener("click", () => { this.closeMenu(); this.send(cmd(v)); });
        r.append(b);
      }
      menu.append(r);
    };
    const family = MODELS.find((f) => id.includes(f));
    row(t("strip.model"), MODELS, (v) => v === family, (v) => `/model ${v}`);
    // Versions of the current model's family; the id may carry a date or a context mark ("[1m]").
    if (family) {
      const base = id.replace(/\[.*$/, "").replace(/-\d{8}$/, "");
      row(t("strip.version"), versionsOf(family), (v) => base === versionId(family, v), (v) => `/model ${versionId(family, v)}`);
    }
    row(t("strip.effort"), EFFORTS, (v) => m?.effort === v, (v) => `/effort ${v}`);
  }
  private closeMenu() {
    this.menu?.remove();
    this.menu = undefined;
    document.removeEventListener("pointerdown", this.menuOff, true);
    document.removeEventListener("keydown", this.menuOff, true);
  }
  /** A slash command into Claude's prompt, as the input panel sends text: pasted, then Enter. */
  private send(cmd: string) {
    this.write(`\x1b[200~${cmd}\x1b[201~`);
    window.setTimeout(() => this.write("\r"), 150);
  }

  drawLimits() {
    const now = Date.now() / 1000;
    const one = (m: Meter, w: LimitWin | undefined, len: number, withDay: boolean) => {
      if (!w || w.resets <= now) { m.set(null); return; } // no data yet, or the window has reset since
      const time = Math.min(100, Math.max(0, ((now - (w.resets - len)) / len) * 100));
      const d = new Date(w.resets * 1000);
      const at = withDay ? `${d.toLocaleDateString(lang(), { weekday: "short" })} ${hhmm(d)}` : hhmm(d);
      m.set(w.pct, time, t("strip.until", { time: at }));
    };
    // Claude sends the week window but no 5-hour one: the plan has no 5-hour limit, no meter for it
    this.five.root.hidden = !!limits?.week && !limits.five;
    one(this.five, limits?.five, FIVE_H, false);
    one(this.week, limits?.week, WEEK, true);
  }

  /** Claude's raw terminal output of this tab: recording state, level bars, the end of transcription. */
  feed(data: string) {
    if (!this.rec && !this.after) return;
    const text = data.replace(ANSI, "");
    if (this.rec) {
      this.tail = (this.tail + text).slice(-400);
      // Claude redraws by cells, so a word may come with letters missing ("listning…"): match loosely.
      if (!this.heard && /keep holding|list\w*ing|[▁▂▃▄▅▆▇█]/i.test(this.tail)) this.heard = true;
      const runs = text.match(/[▁▂▃▄▅▆▇█]+/g);
      if (runs) this.drawWave(runs[runs.length - 1]);
      return;
    }
    const s = this.after!;
    if (/no speech|speech detected/i.test(text)) { this.endAfter(); return; } // Claude says it itself
    if (/scrib/i.test(text)) { // "Transcribing…", redrawn every ~50 ms while Claude transcribes
      s.seen = true;
      if (s.settle) { clearTimeout(s.settle); s.settle = undefined; }
    } else if (s.seen && text.trim()) {
      if (!s.submit) { this.endAfter(); return; }
      if (s.settle) clearTimeout(s.settle);
      s.settle = window.setTimeout(() => { this.endAfter(); this.write("\r"); }, SETTLE_MS);
    }
  }

  dispose() {
    this.closeMenu();
    if (this.rec) this.stop(false);
    this.endAfter();
    strips.delete(this);
  }

  private start() {
    if (this.rec) return;
    this.endAfter();
    this.rec = true;
    this.heard = false;
    this.tail = "";
    this.levels = [];
    this.spaces = 0;
    this.started = Date.now();
    const press = () => { this.write(" "); this.spaces++; };
    press();
    this.repeat = window.setInterval(press, REPEAT_MS);
    this.clock = window.setInterval(() => this.drawTime(), 250);
    this.startTimer = window.setTimeout(() => {
      if (!this.rec || this.heard) return;
      // Claude did not start recording (voice off for this account, a dialog is open…): the spaces went into its input.
      const n = this.spaces;
      this.stop(false);
      this.write("\x7f".repeat(n));
      this.flash(t("voice.failed"));
    }, START_WAIT_MS);
    this.drawVoice();
  }

  /** Stop holding the key: Claude transcribes into its input; with send, Enter once the text is there. */
  private stop(send: boolean) {
    if (!this.rec) return;
    this.rec = false;
    clearInterval(this.repeat);
    clearInterval(this.clock);
    clearTimeout(this.startTimer);
    if (this.heard) {
      const s: NonNullable<StatusStrip["after"]> = { submit: send, seen: false };
      this.after = s;
      // Claude did not react to the release, or got stuck: say so, press nothing.
      const silent = () => { if (this.after !== s) return; this.endAfter(); this.flash(t("voice.noAnswer")); };
      s.give = window.setTimeout(() => { if (!s.seen) silent(); }, TRANSCRIBE_WAIT_MS);
      s.cap = window.setTimeout(silent, TRANSCRIBE_MAX_MS);
    }
    this.drawVoice();
  }

  private endAfter() {
    if (!this.after) return;
    clearTimeout(this.after.settle);
    clearTimeout(this.after.give);
    clearTimeout(this.after.cap);
    this.after = undefined;
  }

  private drawTime() {
    const s = Math.floor((Date.now() - this.started) / 1000);
    this.timeEl.textContent = `${Math.floor(s / 60)}:${pad(s % 60)}`;
  }

  /** Claude draws its level one character per frame: the strip shows the last six as a moving wave. */
  private drawWave(run: string) {
    const bars = Array.from(this.waveEl.children) as HTMLElement[];
    this.levels = [...this.levels, ...Array.from(run)].slice(-bars.length);
    this.waveEl.classList.add("live");
    bars.forEach((b, i) => {
      const c = this.levels[i - (bars.length - this.levels.length)];
      b.style.height = c ? `${3 + (LEVELS.indexOf(c) / (LEVELS.length - 1)) * 11}px` : "3px";
    });
  }

  private flash(msg: string) {
    const n = h("span", "voice-note", msg);
    this.voice.prepend(n);
    window.setTimeout(() => n.remove(), 4000);
  }

  private button(cls: string, svg: string, tip: string, on: () => void) {
    const b = h("button", "ib " + cls);
    b.innerHTML = svg;
    b.title = tip;
    b.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus where it was
    b.addEventListener("click", on);
    return b;
  }

  private drawVoice() {
    this.voice.textContent = "";
    if (!this.rec) {
      this.voice.append(this.button("", MIC, t("voice.talk"), () => this.start()));
      return;
    }
    this.waveEl.classList.remove("live");
    for (const b of Array.from(this.waveEl.children) as HTMLElement[]) b.style.height = "";
    this.timeEl.textContent = "0:00";
    const rec = h("span", "rec");
    rec.append(h("span", "dot"), this.timeEl);
    this.voice.append(rec, this.waveEl,
      this.button("stop", STOP, t("voice.stop"), () => this.stop(false)),
      this.button("pri", UP, t("voice.send"), () => this.stop(true)));
  }
}
