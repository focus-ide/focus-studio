// A small cache of each tab's last map and git panel, kept between runs: shown at once, replaced when the server answers.

const timers = new Map<string, number>();
export function cachePut(key: string, value: unknown) {
  clearTimeout(timers.get(key));
  timers.set(key, window.setTimeout(() => {
    try {
      const s = JSON.stringify(value);
      if (s.length < 3_000_000) localStorage.setItem("lens." + key, s); else localStorage.removeItem("lens." + key);
    } catch { /* quota: skip */ }
  }, 800));
}
export function cacheGet(key: string): unknown {
  try { const s = localStorage.getItem("lens." + key); return s ? JSON.parse(s) : undefined; } catch { return undefined; }
}
