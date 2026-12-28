// Those who wait for a place at the tools (a Blender, a window), in the order they came. One that is stopped leaves the line at once: else a place that is free would be offered to it, and those behind would never hear of it.
export class Line {
  private readonly waits: (() => void)[] = [];
  /** Until it is called; throws when it is stopped before that. */
  wait(stop: AbortSignal): Promise<void> {
    return new Promise((ok, no) => {
      const off = () => { this.waits.splice(this.waits.indexOf(go), 1); no(new Error("stopped")); }, go = () => { stop.removeEventListener("abort", off); ok(); };
      if (stop.aborted) { no(new Error("stopped")); return; }
      this.waits.push(go);
      stop.addEventListener("abort", off, { once: true });
    });
  }
  /** A place is free. */
  next() { this.waits.shift()?.(); }
}
