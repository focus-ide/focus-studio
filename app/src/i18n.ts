// UI strings: app/i18n/<lang>.json (see app/i18n/README.md). Main passes the table at start.

let table: Record<string, string> = {};
let rules = new Intl.PluralRules("ru");

export function setStrings(s: Record<string, string>) {
  table = s || {};
  rules = new Intl.PluralRules(table._lang || "ru");
}

export function lang(): string { return table._lang || "ru"; }

/**
 * String by key with {name} substitutions; the key itself if it is missing.
 * Plural forms are separated by "|": ru "one|few|many", en "one|other" — picked by vars.n.
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  return format(table[key] ?? key, vars);
}

/** A string with {name} substitutions and "|" plural forms by vars.n (also for a view's own strings.json). */
export function format(s: string, vars?: Record<string, string | number>): string {
  if (s.includes("|") && vars && typeof vars.n === "number") {
    const forms = s.split("|");
    const cat = rules.select(vars.n);
    const idx = forms.length >= 3 ? ({ one: 0, few: 1, many: 2, other: 2 } as Record<string, number>)[cat] ?? 2 : cat === "one" ? 0 : 1;
    s = forms[Math.min(idx, forms.length - 1)];
  }
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Static page texts: data-i18n (text), data-i18n-title, data-i18n-ph (placeholder). */
export function translatePage(root: ParentNode = document) {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-i18n]"))) el.textContent = t(el.dataset.i18n!);
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-i18n-title]"))) el.title = t(el.dataset.i18nTitle!);
  for (const el of Array.from(root.querySelectorAll<HTMLInputElement>("[data-i18n-ph]"))) el.placeholder = t(el.dataset.i18nPh!);
}
