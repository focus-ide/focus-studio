// A small cache of each tab's last map and git panel, kept between runs: shown at once, replaced when the server answers.
// The unsent message of a closed tab is here too, under the tab's folder, until the tab is opened again.

// Kept under the program's former name before 0.1.80: carried over once.
try {
  for (const k of Object.keys(localStorage).filter((x) => x.startsWith("lens."))) {
    const v = localStorage.getItem(k)!;
    localStorage.removeItem(k);
    localStorage.setItem("focus." + k.slice(5), v);
  }
} catch { /* no storage: the defaults */ }

const timers = new Map<string, number>();
export function cachePut(key: string, value: unknown, ms = 800) {
  clearTimeout(timers.get(key));
  timers.set(key, window.setTimeout(() => {
    timers.delete(key);
    try {
      const s = JSON.stringify(value);
      if (s.length < 3_000_000) localStorage.setItem("focus." + key, s); else localStorage.removeItem("focus." + key);
    } catch { /* quota: skip */ }
  }, ms));
}
/** Read once: the entry goes. */
export function cacheTake(key: string): unknown {
  const v = cacheGet(key);
  try { localStorage.removeItem("focus." + key); } catch { /* no storage */ }
  return v;
}
/** The maps and git panels of these tabs stay, all others go (a closed tab opens again under a new id). */
export function cacheKeep(ids: Set<string>) {
  const gone = (key: string) => { const m = /^(?:map|files)\.(.+)$/.exec(key); return !!m && !ids.has(m[1]); };
  for (const [key, timer] of timers) if (gone(key)) { clearTimeout(timer); timers.delete(key); }
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("focus.") && gone(k.slice(6))) localStorage.removeItem(k); } catch { /* no storage */ }
}
export function cacheGet(key: string): unknown {
  try { const s = localStorage.getItem("focus." + key); return s ? JSON.parse(s) : undefined; } catch { return undefined; }
}
