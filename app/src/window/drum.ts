// A drum: one number turned like the wheel of a clock (alarmRow.ts has four). Dragged up, or the mouse wheel up: more; it goes round
// from the largest number to zero, and let go in motion it runs on by itself for a while; what was turned can be taken back (rewind). A click takes the keyboard to it: digits are typed, Backspace takes the last one off.
import { h, named } from "./helpers.js";

const two = (n: number) => String(n).padStart(2, "0");
/** Points of the next number's place; how much of the way to its number a drum goes in a frame. */
const STEP = 26, PULL = .34;
/** The wheel's turn that is one number. */
const NOTCH = 100;
/** Let go in motion, it runs on about this long (s), at first no faster than this (numbers a second). */
export const COAST = .9;
const FASTEST = 60;
/** The hand's speed at the release is that of its last moments (ms); under this (points a second) the hand stood still. */
const RECENT = 80, STILL = 40;

/** Where the hand was in its last moments, along one line. */
export class Trail {
  private readonly last: { y: number; at: number }[];
  constructor(y: number, at: number) { this.last = [{ y, at }]; }
  /** Of the earlier places stay the last moments' and one before them. */
  add(y: number, at: number) {
    while (this.last.length > 1 && at - this.last[1].at > RECENT) this.last.shift();
    this.last.push({ y, at });
  }
  /** Points a second, the way the places grow; 0: it stood still. */
  speed(): number {
    const a = this.last[0], b = this.last.at(-1)!, v = b.at > a.at ? (b.y - a.y) / (b.at - a.at) * 1000 : 0;
    return Math.abs(v) >= STILL ? v : 0;
  }
}
/** How long (ms) the way takes when it is begun with this speed and slows down to its end (as the cube of what is left). */
export const runOut = (way: number, speed: number) => Math.max(200, Math.min(1300, 3000 * way / speed));

export class Drum {
  readonly el = h("div", "alarm-drum");
  /** The number in the middle, one less and two less over it, one more and two more under it. */
  private readonly spans: HTMLElement[];
  private readonly count: number;
  /** Where it stands and where it goes, in numbers; between two of them while it turns. */
  private pos: number;
  private to: number;
  private frame = 0;
  private dragging = false;
  /** It runs on by itself: from where, since when, for how long (ms), how it slows down. */
  private coast?: { from: number; at: number; ms: number; pow: number };
  /** It goes back to a number it had, not by the hand. */
  private back = false;

  /** sign: its letter; px: how far the hand goes for one number. */
  constructor(sign: string, name: string, private readonly max: number, private readonly px: number, public value: number, private readonly turned: (back: boolean) => void) {
    this.count = max + 1;
    this.pos = this.to = value;
    const roll = h("div", "alarm-roll");
    this.spans = [-2, -1, 0, 1, 2].map(() => roll.appendChild(h("span")));
    this.el.append(roll, h("b", "", sign));
    named(this.el, name).title = "";
    this.el.tabIndex = 0;
    this.el.setAttribute("role", "spinbutton");
    this.el.setAttribute("aria-valuemin", "0");
    this.el.setAttribute("aria-valuemax", String(max));
    this.hand();
    this.el.addEventListener("keydown", (e) => { if (this.key(e)) { e.preventDefault(); e.stopPropagation(); } });
    this.draw();
  }

  private wrap(v: number) { return ((Math.round(v) % this.count) + this.count) % this.count; }

  /** The numbers around the place it stands at: the farther from the middle, the smaller and the more transparent. */
  private draw() {
    const mid = Math.round(this.pos), part = this.pos - mid;
    this.spans.forEach((s, i) => {
      const k = i - 2, x = k - part, far = Math.abs(x);
      s.textContent = two(this.wrap(mid + k));
      s.style.transform = `translateY(${x * STEP}px) scale(${1 - Math.min(far, 1.6) * .3})`;
      s.style.opacity = String(far < 1 ? 1 - far * .35 : Math.max(0, .65 - (far - 1) * .9));
    });
    this.el.setAttribute("aria-valuenow", String(this.value));
  }
  private run() {
    if (this.frame) return;
    const step = () => {
      const left = this.to - this.pos, c = this.coast;
      if (c) {
        const rest = Math.max(0, 1 - Math.max(0, performance.now() - c.at) / c.ms);
        this.pos = this.to - (this.to - c.from) * rest ** c.pow;
        if (!rest) this.coast = undefined;
        this.set(this.wrap(this.pos));
        if (!rest) this.back = false;
        this.frame = requestAnimationFrame(step);
      } else if (Math.abs(left) < .004 && !this.dragging) {
        this.pos = this.to = this.wrap(this.to);
        this.frame = 0;
      } else {
        this.pos += left * PULL;
        this.frame = requestAnimationFrame(step);
      }
      this.draw();
    };
    this.frame = requestAnimationFrame(step);
  }

  private set(v: number) {
    if (v === this.value) return;
    this.value = v;
    this.turned(this.back);
  }
  /** Let go in motion (numbers a second): it slows down to a whole number, always farther the way it turned, never back. */
  private letGo(speed: number) {
    const v = Math.max(-FASTEST, Math.min(FASTEST, speed));
    this.to = v > 0 ? Math.ceil(Math.max(this.to, this.pos) + v * COAST / 3) : Math.floor(Math.min(this.to, this.pos) + v * COAST / 3);
    this.coast = { from: this.pos, at: performance.now(), ms: runOut(this.to - this.pos, v), pow: 3 };
    this.run();
  }
  /** One that still runs on stands at once where it was going. */
  land() {
    if (!this.coast) return;
    this.type(this.wrap(this.to));
    this.back = false;
  }
  /** Back to the number it had, through all those between them, the farther the longer. */
  rewind(v: number) {
    this.pos += this.wrap(this.pos) - Math.round(this.pos); // as the numbers go, not round
    this.to = v;
    this.back = true;
    this.coast = { from: this.pos, at: performance.now(), ms: 400 + 20 * Math.abs(v - this.pos), pow: 2 };
    this.run();
  }
  private by(n: number) { this.coast = undefined; this.back = false; this.to = Math.round(this.to) + n; this.set(this.wrap(this.to)); this.run(); }
  /** A typed number stands at once. */
  private type(v: number) { this.coast = undefined; this.to = this.pos = v; this.set(v); this.draw(); }

  private hand() {
    const e = this.el;
    let y0 = 0, from = 0, moved = false, wheel = 0, trail = new Trail(0, 0);
    e.addEventListener("pointerdown", (v) => {
      if (v.button) return;
      v.preventDefault();
      e.setPointerCapture(v.pointerId);
      if (this.coast) { // caught: it stops at the next number of its way
        this.to = this.to > this.pos ? Math.ceil(this.pos) : Math.floor(this.pos);
        this.coast = undefined;
        const was = this.back;
        this.back = false;
        this.set(this.wrap(this.to));
        if (was) this.turned(false); // it is the hand's from now on, whatever number it stands at
      }
      y0 = v.clientY; from = this.to; moved = false; this.dragging = true;
      trail = new Trail(y0, v.timeStamp);
    });
    const at = (v: PointerEvent) => from + (y0 - v.clientY) / this.px;
    e.addEventListener("pointermove", (v) => {
      if (!this.dragging) return;
      if (!v.buttons) { done(v); return; }
      if (!moved && Math.abs(y0 - v.clientY) < 3) return;
      moved = true;
      trail.add(v.clientY, v.timeStamp);
      this.to = at(v);
      this.set(this.wrap(this.to));
      this.run();
    });
    const done = (v: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      if (!moved) { e.focus(); return; }
      if (v.type === "pointerup") this.to = at(v);
      trail.add(v.clientY, v.timeStamp);
      const speed = -trail.speed();
      if (speed) { this.letGo(speed / this.px); return; }
      this.to = Math.round(this.to);
      this.set(this.wrap(this.to));
      this.run();
    };
    e.addEventListener("pointerup", done);
    e.addEventListener("pointercancel", done);
    e.addEventListener("wheel", (v) => {
      v.preventDefault();
      wheel -= v.deltaMode ? v.deltaY * 33 : v.deltaY;
      const n = Math.trunc(wheel / NOTCH);
      if (n) { wheel -= n * NOTCH; this.by(n); }
    }, { passive: false });
  }

  /** true: the key was for it. */
  private key(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.altKey || e.metaKey) return false;
    if (/^\d$|^Backspace$/.test(e.key)) this.back = false;
    const now = this.wrap(this.to);
    if (/^\d$/.test(e.key)) { // the digit comes from the right; one that does not fit begins the number anew
      const d = Number(e.key), next = (now * 10 + d) % 100;
      this.type(next > this.max ? d : next);
    } else if (e.key === "Backspace") this.type(Math.floor(now / 10));
    else if (e.key === "ArrowUp") this.by(1);
    else if (e.key === "ArrowDown") this.by(-1);
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      ((e.key === "ArrowRight" ? this.el.nextElementSibling : this.el.previousElementSibling) as HTMLElement | null)?.focus();
    } else if (e.key === "Enter" || e.key === "Escape") this.el.blur();
    else return false;
    return true;
  }
}
