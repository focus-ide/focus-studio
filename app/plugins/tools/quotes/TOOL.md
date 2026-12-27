# quotes: verify verbatim quotes, cited numbers and references

**When.** You wrote a summary, review, report, or article referencing local documents or source code and want to verify that every direct quote appears verbatim, every cited figure matches the source, and every file/line/heading link is alive. Do not use it to judge paraphrased meaning or check live web pages (there is no network).

**What to give.** `document`: the file being checked (`.md`, `.txt`, `.html`, `.json`). `sources`: one or more local source files to verify against.

**What to turn.**
- Exact casing and every single integer verified: `preset: "strict"`.
- Check links only without checking prose numbers/quotes: `preset: "linksOnly"`.
- Check quotes only: `preset: "quotesOnly"`.
- Ignore known non-source numbers (like a report year): `ignoreNumbers: ["2026"]`.

**The answer.** Reports unverified quotes with the closest matching passage and line number from the sources right beside them, unverified numbers with the nearest numeric value in the sources (recognizing equivalent units like `1.5 m` and `150 cm`), and broken local file, line-range (`file.js:42`, `file.js#L10-L20`), or heading anchor (`guide.md#setup`) references with the closest existing heading. Links to the web, and those from the root of a site (`/guide/`), are always `unchecked`: the tool runs offline. Full trace details go to `evidence.json`.

**What passes as word for word.** Case, the kind of quotation marks and dashes, line breaks and markup do not count. A quote may end sooner than its source, leave something out with `...` or `[...]` inside one paragraph, have words of its own in `[brackets]`. A "not" that is left out so is a fault.

**Not checked.** Paraphrased claims without quotation marks, live external web URLs (`unchecked`), PDF/DOCX binary files unless exported to text/Markdown first, word-boundary segmentation in spaceless CJK scripts, compound hyphenated words broken across lines (like `north-\nwest`), or nearest-passage suggestions beyond the first 2000 lines per frequent word in very large sources.
