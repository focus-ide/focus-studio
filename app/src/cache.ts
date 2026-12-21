// A small cache of each tab's last map and git panel, kept between runs: shown at once, replaced when the server answers.

// Kept under the program's former name before 0.1.80: carried over once.
try {
  for (const k of Object.keys(localStorage).filter((x) => x.startsWith("lens."))) {
    const v = localStorage.getItem(k)!;
    localStorage.removeItem(k);
    localStorage.setItem("focus." + k.slice(5), v);
  }
} catch { /* no storage: the defaults */ }

const timers = new Map<string, number>();
export function cachePut(key: string, value: unknown) {
  clearTimeout(timers.get(key));
  timers.set(key, window.setTimeout(() => {
    try {
      const s = JSON.stringify(value);
      if (s.length < 3_000_000) localStorage.setItem("focus." + key, s); else localStorage.removeItem("focus." + key);
    } catch { /* quota: skip */ }
  }, 800));
}
export function cacheGet(key: string): unknown {
  try { const s = localStorage.getItem("focus." + key); return s ? JSON.parse(s) : undefined; } catch { return undefined; }
}
