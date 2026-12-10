// i18n guard: ru.json and en.json have the same keys; no Cyrillic in window/view sources outside app/i18n; view and skin
// names in view.json / skin.json come from the tables
// (comments are fine; a line can opt out with "i18n-ignore", e.g. self-test prompts).
const fs = require("fs");
const path = require("path");

const app = path.resolve(__dirname, "..");
const repo = path.resolve(app, "..");
let failed = false;
const fail = (msg) => { failed = true; console.log("✗ " + msg); };

const ru = JSON.parse(fs.readFileSync(path.join(app, "i18n", "ru.json"), "utf8"));
const en = JSON.parse(fs.readFileSync(path.join(app, "i18n", "en.json"), "utf8"));
for (const k of Object.keys(ru)) if (!(k in en)) fail(`en.json has no key "${k}"`);
for (const k of Object.keys(en)) if (!(k in ru)) fail(`ru.json has no key "${k}"`);
for (const k of Object.keys(ru)) {
  const vars = (s) => [...new Set([...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(",");
  if (k in en && vars(ru[k]) !== vars(en[k])) fail(`"${k}": placeholders differ (ru {${vars(ru[k])}} / en {${vars(en[k])}})`);
}

const files = [];
const walk = (dir, test) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!["node_modules", "vendor", "out"].includes(e.name)) walk(p, test); }
    else if (test(e.name)) files.push(p);
  }
};
walk(path.join(app, "src"), (n) => n.endsWith(".ts"));
walk(path.join(app, "static"), (n) => n.endsWith(".html"));
walk(path.join(app, "views"), (n) => n.endsWith(".js") || n.endsWith(".html"));
walk(path.join(repo, "views"), (n) => (n.endsWith(".js") || n.endsWith(".html")) && !/^(three|prism)/.test(n));

const CYR = /[А-Яа-яЁё]/;
for (const f of files) {
  let text = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.includes("i18n-ignore")) return;
    const code = line.replace(/(^|[\s;,(){}\]])\/\/.*$/, "$1"); // line comment (not "http://")
    if (CYR.test(code)) fail(`${path.relative(repo, f)}:${i + 1}: ${code.trim().slice(0, 100)}`);
  });
}

// Names shown in the UI that come from json: view.json ("nameKey" from the tables; a bare "name" must not be Russian)
// and skin.json ("name" is a key).
const metas = [];
const metaWalk = (dir, file) => {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of list) if (e.isDirectory() && fs.existsSync(path.join(dir, e.name, file))) metas.push(path.join(dir, e.name, file));
};
metaWalk(path.join(app, "views"), "view.json");
metaWalk(path.join(repo, "views"), "view.json");
metaWalk(path.join(app, "skins"), "skin.json");
for (const f of metas) {
  const rel = path.relative(repo, f);
  let meta;
  try { meta = JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch (e) { fail(`${rel}: ${e.message}`); continue; }
  const key = path.basename(f) === "skin.json" ? meta.name : meta.nameKey;
  // a view's own strings.json ({ "en": {...}, "ru": {...} }) counts as well as the app's tables
  let own = {};
  try { own = JSON.parse(fs.readFileSync(path.join(path.dirname(f), "strings.json"), "utf8").replace(/^﻿/, "")); } catch { }
  const has = (k) => (k in ru || k in (own.ru ?? {})) && (k in en || k in (own.en ?? {}));
  if (typeof key === "string") { if (!has(key)) fail(`${rel}: key "${key}" is not in ru.json / en.json (nor the view's strings.json)`); }
  else if (path.basename(f) === "view.json" && CYR.test(String(meta.name ?? ""))) fail(`${rel}: name "${meta.name}" is not translated - give it a "nameKey"`);
  for (const [k, v] of Object.entries(meta)) if (k !== "name" && typeof v === "string" && CYR.test(v)) fail(`${rel}: "${k}" is Russian text outside app/i18n`);
}

if (failed) { console.log("i18n-check: FAILED"); process.exit(1); }
console.log(`i18n-check: ok (${Object.keys(ru).length} keys, ${files.length} files, ${metas.length} view/skin names)`);
