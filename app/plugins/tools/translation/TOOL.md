# translation: verify localization files objectively

**When.** You localized UI strings, docs, or resource tables (`.json`, `.po`, `.resx`, `.csv`, `.md`) and want to catch missing keys, broken placeholders, changed numbers or units, missing plural forms, untranslated strings, altered product/code names, glossary drift, and excessive UI text growth. Do not use it to judge literary quality or meaning.

**What to give.** `source` and `target` files in `.json`, `.po`, `.pot`, `.resx`, `.csv`, or `.md`. For GNU Gettext `.po`, a single `source` file is enough because it carries both `msgid` and `msgstr` (or pair `.pot` + `.po`). Optionally pass a `glossary` file (`.json` object or `.csv`/`.tsv`) or inline `set.terms`.

**What to turn.**
- Target language for plural rules: `targetLang: "ru"` (auto-detected from PO `Language:` / `Plural-Forms:` header or filename like `ru.json` / `messages.de.po` when omitted).
- Brand / proper names that must stay intact: `keep: ["Focus", "WebGL"]`.
- UI localization with tight layout budget: `preset: "ui"` (1.35x length ceiling, untranslated = fault).
- Long documentation / Markdown: `preset: "docs"` (disables length ratio check).
- Glossary enforcement: pass `glossary=...` or `terms: { "branch": ["ветка", "ветки", "ветку", "ветке"] }`.

**The answer.** Lists every issue by key with source vs target details. Equivalent physical units (`1.5 m` and `150 cm`, `2 h` and `120 min`, `1,500` and `1 500`) are recognized as equal and produce zero false alarms. Extra keys present only in target are reported as a fact.

**Not checked.** Semantic accuracy, grammar/style, idiomatic phrasing, or custom ICU extensions beyond standard `plural` categories.
