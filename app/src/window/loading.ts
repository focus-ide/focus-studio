// Loading indicator of a tab part (git panel, terminal, view) while a new or restored tab comes up: a ring in the skin's
// accent color, animated by CSS only (transform: the compositor turns it, no JS per frame), fades out when the part is ready.

const FALLBACK_MS = 60_000; // a part that never reports (no server, claude missing) does not spin forever

/** Put the indicator over `host` (positioned); returns "ready" - call it any number of times. */
export function addLoader(host: HTMLElement, label?: string): () => void {
  const box = document.createElement("div");
  box.className = "focus-loading";
  box.innerHTML = `<svg class="focus-spin" viewBox="0 0 40 40" aria-hidden="true"><circle class="track" cx="20" cy="20" r="16"/><circle class="arc" cx="20" cy="20" r="16"/></svg>`;
  if (label) {
    const s = document.createElement("span");
    s.textContent = label;
    box.appendChild(s);
  }
  host.appendChild(box);
  let done = false;
  const ready = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    box.classList.add("out");
    setTimeout(() => box.remove(), 400);
  };
  const timer = setTimeout(ready, FALLBACK_MS);
  return ready;
}
