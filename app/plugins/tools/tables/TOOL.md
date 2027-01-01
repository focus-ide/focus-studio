# tables: compare two data tables without guessing

**When.** You merged, filtered, migrated, or exported a table (CSV, TSV, JSON array of objects, or XLSX) and want to verify that no rows vanished, duplicated, shifted across keys, or changed column totals — including spotting keys that only match after formatting normalization (`001,50` vs `1.50`). Do not use it to recalculate complex Excel formulas (save cached values first).

**What to give.** Two tables: `before` (baseline) and `after` (updated), in `.csv`, `.tsv`, `.json`, or `.xlsx`. Both files do not need to share the same file format (e.g. comparing a `.csv` export against an `.xlsx` sheet works directly).

**What to turn.**
- Explicit row key (recommended whenever a table has more than one unique column): `key: ["id"]` or composite `key: ["store", "sku"]`. If omitted, the tool picks a key only when a single unambiguous column qualifies; otherwise it reports `unchecked` rather than guessing.
- Specific workbook tab: `sheet: "Prices"` or `sheet: "2"`.
- Append-only updates where new rows are expected: `preset: "append"`.
- Exact audit where any added row, format drift in keys, or rounding diff is an error: `preset: "strict"`.
- Sum verification without row keys: `preset: "totalsOnly"`, optionally with `sums: ["amount", "qty"]`.
- Ignore volatile columns (like timestamps): `ignoreColumns: ["updated_at"]`.

**The answer.** Reports missing and extra rows with keys and line numbers, duplicate or colliding keys inside either table, cell-level value changes on matched rows, numeric column total deltas, and any keys that matched only after normalization (or were left unmatched because multiple candidates collided). Full structured diff details are saved to `diff.json`.

**Not checked.** Evaluating live spreadsheet formulas without cached values (reported as `unchecked`), formatting/styles/colours, or nested non-tabular JSON trees.
