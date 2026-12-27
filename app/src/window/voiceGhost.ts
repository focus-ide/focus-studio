// What is being said, shown while it is said: grey words at the cursor, among the text that is in the input. The input's own
// value stays as it was (its draft, Ctrl+Z, what Send takes); this layer lies exactly over it and shows both, with the
// cursor. It scrolls by itself: it may be longer than the input's text.
import { h } from "./helpers.js";

export class VoiceGhost {
  readonly root = h("div", "voice-ghost");
  private readonly before = h("span");
  private readonly now = h("span", "voice-now");
  private readonly after = h("span");
  private text = "";
  private shown?: AbortController;
  private readonly sized = new ResizeObserver(() => this.draw());
  /** The grey words' end stays in view, until the person scrolls away from it. */
  private follow = true;

  /** corner: what covers a corner of the input meanwhile; fit: the words as they go between the text around the cursor. */
  constructor(private readonly input: HTMLTextAreaElement, private readonly corner: HTMLElement,
    private readonly fit: (before: string, text: string, after: string) => string) {
    this.root.hidden = true;
    this.root.setAttribute("aria-hidden", "true");
    this.root.append(this.before, h("i", "voice-caret"), this.now, this.after);
    this.root.addEventListener("scroll", () => { this.follow = !this.hiddenBy(); }, { passive: true });
    this.root.addEventListener("mousedown", (e) => this.press(e));
  }

  /** The words so far; the first ones bring the layer. */
  show(text: string) {
    this.text = text;
    if (!this.shown) {
      if (!text) return;
      this.shown = new AbortController();
      const of = { signal: this.shown.signal }, moved = () => { this.follow = true; this.draw(); };
      this.input.addEventListener("input", moved, of);
      document.addEventListener("selectionchange", () => { if (document.activeElement === this.input) moved(); }, of);
      const top = this.input.scrollTop;
      this.input.classList.add("ghosted");
      this.root.hidden = false;
      this.root.scrollTop = top;
      this.follow = true;
      this.sized.observe(this.input);
    }
    this.draw();
  }
  /** The height all of it would take, with the room kept under it. */
  get full() { return this.shown ? this.root.scrollHeight : 0; }
  /** How far it is scrolled: the input goes on from there. */
  get top() { return this.shown ? this.root.scrollTop : this.input.scrollTop; }
  hide() {
    if (!this.shown) return;
    this.shown.abort();
    this.shown = undefined;
    this.sized.disconnect();
    this.root.hidden = true;
    this.input.classList.remove("ghosted");
  }

  private draw() {
    const { value, selectionStart: a, selectionEnd: b } = this.input, before = value.slice(0, a), after = value.slice(b);
    const put = (el: HTMLElement, s: string) => { if (el.textContent !== s) el.textContent = s; };
    put(this.before, before);
    put(this.now, this.text && this.fit(before, this.text, after));
    put(this.after, `${after}\u200b`); // an empty last line has its height too
    // the bar only where the input would have it: the room kept under the text (voice.css) does not count
    const room = parseFloat(getComputedStyle(this.root).paddingBottom) - parseFloat(getComputedStyle(this.input).paddingBottom);
    this.root.classList.toggle("full", this.root.scrollHeight - room > this.root.clientHeight);
    if (this.follow) this.root.scrollTop += this.hiddenBy();
  }

  /** How far the end of the grey words is below what can be seen: the input's lower edge, or the corner that covers it. */
  private hiddenBy(): number {
    const lines = this.now.getClientRects(), end = lines[lines.length - 1];
    if (!end) return 0;
    const box = this.root.getBoundingClientRect(), c = this.corner.getBoundingClientRect();
    const low = Math.min(box.bottom - 7, c.width && end.right > c.left - 6 ? c.top : Infinity), scale = box.height / this.root.offsetHeight || 1; // (a scheme is drawn smaller)
    return Math.max(0, Math.ceil((end.bottom - Math.max(low, box.top + 7 + end.height)) / scale));
  }

  /** The layer takes the clicks: the cursor goes where the text is seen, not where it lies in the input below. */
  private press(e: MouseEvent) {
    if (e.button || e.offsetX >= this.root.clientWidth) return;
    e.preventDefault();
    const p = document.caretPositionFromPoint(e.clientX, e.clientY), { value, selectionEnd: b } = this.input;
    const part = p?.offsetNode.parentElement;
    const at = part === this.before ? p!.offset : part === this.after ? Math.min(value.length, b + p!.offset) : undefined;
    this.input.focus();
    if (at !== undefined) this.input.setSelectionRange(at, at);
  }
}
