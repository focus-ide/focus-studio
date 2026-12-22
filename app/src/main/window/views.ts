// The views of the map frame (views/<id>/view.json): which there are and what each is called.
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import { viewRoots } from "../core/paths";
import { loadStrings, tr } from "../core/strings";

interface ViewInfo {
  id: string; name: string; data: string[]; url: string; strings?: Record<string, string>;
  variants?: { id: string; name: string }[];
}

export function listViews(): ViewInfo[] {
  const out: ViewInfo[] = [];
  for (const root of viewRoots()) {
    let dirs: string[] = [];
    try { dirs = fs.readdirSync(root); } catch { continue; }
    for (const d of dirs) {
      const dir = path.join(root, d);
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, "view.json"), "utf8").replace(/^﻿/, ""));
        if (meta.hidden) continue; // retired views stay on disk but are not offered
        if (!fs.existsSync(path.join(dir, "view.js")) || out.some((v) => v.id === d)) continue;
        // A view brings its own UI strings: strings.json { "en": { key: text }, "ru": { ... } } (English fills gaps).
        const lang = loadStrings()._lang;
        let strings: Record<string, string> | undefined;
        try {
          const all = JSON.parse(fs.readFileSync(path.join(dir, "strings.json"), "utf8").replace(/^﻿/, ""));
          strings = { ...(all.en ?? {}), ...(all[lang] ?? {}) };
        } catch { /* no strings of its own */ }
        // Name: "nameKey" from the view's strings or app/i18n, else "name" - a string or { "en": ..., "ru": ... }.
        const label = (m: { name?: unknown; nameKey?: unknown }, fallback: string): string => {
          const key = typeof m.nameKey === "string" ? m.nameKey : "";
          const own = typeof m.name === "object" && m.name ? ((m.name as Record<string, string>)[lang] ?? (m.name as Record<string, string>).en) : m.name;
          return key && strings?.[key] ? strings[key] : key && key in loadStrings() ? tr(key) : typeof own === "string" ? own : fallback;
        };
        const name = label(meta, d);
        // Variations of one view (right click on the view switches them): [{ id, name | nameKey }], the first is the default.
        const variants = Array.isArray(meta.variants)
          ? meta.variants.filter((x: { id?: unknown }) => typeof x?.id === "string").map((x: { id: string; name?: unknown; nameKey?: unknown }) => ({ id: x.id, name: label(x, x.id) }))
          : undefined;
        out.push({ id: d, name, data: meta.data ?? ["graph"], url: pathToFileURL(path.join(dir, "view.js")).href, strings,
          variants: variants?.length ? variants : undefined });
      } catch { /* not a view */ }
    }
  }
  // Change map first (the main view and the default), then the other "changes" views, then the rest; by name inside.
  const rank = (v: ViewInfo) => (v.id === "change-map-3d" ? 0 : v.data.includes("changes") ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
