// Samples for quotes: verbatim quotes, misquoted text with closest passage, unit-equivalent & wrong numbers, valid/broken file/line/anchor links, offline external URLs.

const SOURCE_MD = `# Architecture Overview

## Performance Targets

The renderer must keep frame time below 16.6 ms on integrated graphics.
Maximum supported cable length is 1.5 m per segment.
We measured 48000 samples per second across 12 channels.

## Error Handling

"Every temporary file goes into the scratch folder and is cleaned up on exit."
`;

export default [
  {
    name: "clean report with verbatim quote, unit-equivalent number (150 cm == 1.5 m) and valid links",
    make: async (kit) => [
      `document=${await kit.file("report.md", `# Summary

See [Performance Targets](spec.md#performance-targets) and spec.md:5.
Cable limit is 150 cm, and frame budget is 16.6 ms.

> Every temporary file goes into the scratch folder and is cleaned up on exit.
`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "altered quote caught with nearest similar passage",
    make: async (kit) => [
      `document=${await kit.file("report.md", `As stated in the spec: "Every temporary file stays in the scratch folder forever."\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "fault", finds: { quote: 1 } },
  },
  {
    name: "fabricated number caught while real numbers pass",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Frame budget is 16.6 ms, and we reached 99.4% utilization.\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "look", finds: { number: 1 } },
  },
  {
    name: "same fabricated number ignored when number check is off",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Frame budget is 16.6 ms, and we reached 99.4% utilization.\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    set: { number: false },
    expect: { verdict: "clean" },
  },
  {
    name: "missing local file link caught by link",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Read [the guide](missing.md) first.\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "fault", finds: { link: 1 } },
  },
  {
    name: "out-of-range line number reference caught by link",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Check [line 99](spec.md#L99) and spec.md:500.\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "fault", finds: { link: 2 } },
  },
  {
    name: "broken heading anchor caught with closest heading suggestion",
    make: async (kit) => [
      `document=${await kit.file("report.md", `See [targets](spec.md#performance-target).\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "fault", finds: { link: 1 } },
  },
  {
    name: "external URL reports unchecked offline rather than clean or broken",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Official docs: [site](https://example.invalid/docs).\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "partly", unchecked: ["link"] },
  },
  {
    name: "quoted text with no source files reports unchecked",
    make: async (kit) => [
      `document=${await kit.file("report.md", `> Every temporary file goes into the scratch folder and is cleaned up on exit.\n`)}`,
    ],
    expect: { verdict: "partly", unchecked: ["quote"] },
  },
  {
    name: "strict preset enforces exact quote casing",
    make: async (kit) => [
      `document=${await kit.file("report.md", `> every temporary file goes into the scratch folder and is cleaned up on exit.\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    set: { preset: "strict" },
    expect: { verdict: "fault", finds: { quote: 1 } },
  },
  {
    name: "ignored number in set.ignoreNumbers does not trigger false alarm",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Updated in 2026: frame time below 16.6 ms.\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    set: { ignoreNumbers: ["2026"] },
    expect: { verdict: "clean" },
  },
  {
    name: "multi-line 5-line quote and exact line localization pass cleanly",
    make: async (kit) => [
      `document=${await kit.file("report.md", `> Alpha one\n> beta two\n> gamma three\n> delta four\n> epsilon five\n`)}`,
      `sources=${await kit.file("long.md", `\n\n\n\n\n\n\n\n\nAlpha one\nbeta two\ngamma three\ndelta four\nepsilon five\n`)}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "wrong subfolder link old/guide.md does not falsely match new/guide.md",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Read [the guide](old/guide.md) first.\n`)}`,
      `sources=${await kit.file("new/guide.md", `# Guide\n\nContent here.\n`)}`,
    ],
    expect: { verdict: "fault", finds: { link: 1 } },
  },
  {
    name: "file:// URL preserves #L99 line check, percent-encoded path resolves, and malformed % anchor does not crash",
    make: async (kit) => {
      const f = await kit.file("my guide.md", `# Intro\n\nLine three.\n`);
      const fileUrl = `file:///${f.replace(/\\/g, "/").replace(/ /g, "%20")}`;
      return [
        `document=${await kit.file("report.md", `Good: [guide](my%20guide.md#intro). Bad line: [bad](${fileUrl}#L99). Bad pct: [broken](my%20guide.md#bad%ZZ).\n`)}`,
        `sources=${f}`,
      ];
    },
    expect: { verdict: "fault", finds: { link: 2 } },
  },
  {
    name: "negative sign drop (-50 vs 50) and off-by-one integer (10001 vs 10000) caught by number",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Minimum temp is -50 and row count is 10001.\n`)}`,
      `sources=${await kit.file("spec.md", `Normal temp is 50 and row count is 10000.\n`)}`,
    ],
    set: { preset: "strict" },
    expect: { verdict: "fault", finds: { number: 2 } },
  },
  {
    name: "quote attributed to file A when text only exists in file B is caught by quote",
    make: async (kit) => [
      `document=${await kit.file("report.md", `According to [a.md](a.md): "Every temporary file goes into the scratch folder and is cleaned up on exit."\n`)}`,
      `sources=${await kit.file("a.md", `# File A\n\nCompletely unrelated documentation text here.\n`)}`,
      `sources=${await kit.file("b.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "fault", finds: { quote: 1 } },
  },
  {
    name: "exact path guide.md wins over a/guide.md regardless of source array order",
    make: async (kit) => [
      `document=${await kit.file("report.md", `See [root](guide.md#L2).\n`)}`,
      `sources=${await kit.file("a/guide.md", `Only one line\n`)}`,
      `sources=${await kit.file("guide.md", `Line 1\nLine 2\n`)}`,
    ],
    set: { preset: "linksOnly" },
    expect: { verdict: "clean" },
  },
  {
    name: "unknown cited source fails quote even with link check off",
    make: async (kit) => [
      `document=${await kit.file("report.md", `According to [ghost.md](ghost.md): "Every temporary file goes into the scratch folder and is cleaned up on exit."\n`)}`,
      `sources=${await kit.file("b.md", SOURCE_MD)}`,
    ],
    set: { link: false },
    expect: { verdict: "fault", finds: { quote: 1 } },
  },
  {
    name: "sentence-final '150 м.' keeps unit (matches 15000 см) while 10001 мм != 10000 мм is caught",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Длина 150 м. Зазор 10001 мм.\n`)}`,
      `sources=${await kit.file("spec.md", `Длина 15000 см. Зазор 10000 мм.\n`)}`,
    ],
    set: { preset: "strict" },
    expect: { verdict: "fault", finds: { number: 1 } },
  },
  {
    name: "13-digit integers 1234567890123 vs 1234567890124 are not rounded equal",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Transaction id 1234567890123.\n`)}`,
      `sources=${await kit.file("spec.md", `Transaction id 1234567890124.\n`)}`,
    ],
    set: { preset: "strict" },
    expect: { verdict: "fault", finds: { number: 1 } },
  },
  {
    name: "HTML attributes, raw <a href> in md, JSON values, GitHub [!NOTE] callouts and quote attributions cause zero false alarms",
    make: async (kit) => [
      `document=${await kit.file("report.md", `# Notes\n\n<a href="https://example.invalid/getting-started" class="btn btn-primary btn-lg">Link</a>\n\n> [!NOTE]\n> Run the build script before packaging your release.\n\n> Every temporary file goes into the scratch folder and is cleaned up on exit.\n> — Engineering Spec\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    set: { link: false },
    expect: { verdict: "clean" },
  },
  {
    name: "Markdown bold/links, multi-line code comments, ё/е, soft hyphens, and [...] omissions match cleanly",
    make: async (kit) => [
      `document=${await kit.file("report.md", `> Всё работает [...] без ошибок на сервере.\n\n> Alpha beta gamma delta.\n`)}`,
      `sources=${await kit.file("src.md", `**Все** ра\u00ADбо-\nтает [быстро](https://example.invalid) и без ошибок на сервере.\n\n// Alpha beta\n// gamma delta.\n`)}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "word-boundary enforcement catches 'able' vs 'unable' and '0 errors' vs '10 errors'",
    make: async (kit) => [
      `document=${await kit.file("report.md", `It says: "system is able to boot" and "found 0 errors today".\n`)}`,
      `sources=${await kit.file("log.txt", `The system is unable to boot; found 10 errors today.\n`)}`,
    ],
    set: { number: false },
    expect: { verdict: "fault", finds: { quote: 2 } },
  },
  {
    name: "disjoint metric label (Errors 4500 vs Timeouts 4500), unit mismatch (500 MHz vs 500 kHz), and currency ($500 vs 500 €) caught",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Errors: 4500. Clock: 500 MHz. Price: $500.\n`)}`,
      `sources=${await kit.file("spec.md", `Timeouts: 4500. Clock: 500 kHz. Price: 500 €.\n`)}`,
    ],
    expect: { verdict: "look", finds: { number: 3 } },
  },
  {
    name: "dates (27.12.2026), versions (Node 22.4.1), headings (## 2.1), Russian '2024 г.' / 'с 2024', and CSV fields pass cleanly",
    make: async (kit) => [
      `document=${await kit.file("report.md", `## 2.1 Release 27.12.2026\n\nBuilt on Node 22.4.1 in 2024 г. (с 2024 по 2026). Cells: 101 and 250.\n`)}`,
      `sources=${await kit.file("data.csv", `a,b,c\n101,250,300\n2024,2026,0\n`)}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "GitHub slugs (#max_retries, #install--run), setext === heading, <a name>, and exact trailing-newline line count",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Valid: [r](src.md#max_retries), [i](src.md#install--run), [s](src.md#top-title), [a](src.md#old-anchor), [ok](src.md#L7).\nBad: [too-far](src.md#L8).\n`)}`,
      `sources=${await kit.file("src.md", `Top Title\n=========\n\n## max_retries\n\n## Install & run\n<a name="old-anchor"></a>\n`)}`,
    ],
    expect: { verdict: "fault", finds: { link: 1 } },
  },
  {
    name: "inline code & link inside quote and prose Node.js/package.json pass without false citation or stripping",
    make: async (kit) => [
      `document=${await kit.file("report.md", `In Node.js with package.json: "call \`init()\` before the [setup script](setup.md) runs".\n`)}`,
      `sources=${await kit.file("guide.md", `Always call \`init()\` before the [setup script](setup.md) runs.\n`)}`,
    ],
    set: { link: false },
    expect: { verdict: "clean" },
  },
  {
    name: "numeric word boundaries reject 'limit is set to 10' inside '10,000' and '5% of users' inside '0.5% of users'",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Claim: "limit is set to 10" and "5% of users affected".\n`)}`,
      `sources=${await kit.file("spec.md", `The limit is set to 10,000 rows, with 0.5% of users affected.\n`)}`,
    ],
    set: { number: false },
    expect: { verdict: "fault", finds: { quote: 2 } },
  },
  {
    name: "exact decimal string catches $20,000,000.01 vs $20,000,000.02 and Cyrillic metric mismatch Ошибок vs Таймаутов; 500 г. == 0.5 кг passes",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Масса 500 г. Бюджет $20,000,000.01. Ошибок 4500.\n`)}`,
      `sources=${await kit.file("spec.md", `Масса 0,5 кг. Бюджет $20,000,000.02. Таймаутов 4500.\n`)}`,
    ],
    expect: { verdict: "look", finds: { number: 2 } },
  },
  {
    name: "negation omitted inside [...] caught by quote; >5 ms vs <5 ms and C# List<int> vs List<string> caught",
    make: async (kit) => [
      `document=${await kit.file("report.md", `> Тест [...] пройден успешно.\n\nCode: "List<int> items = null" and ">5 ms delay measured".\n`)}`,
      `sources=${await kit.file("code.cs", `// Тест не пройден успешно.\nList<string> items = null;\n// <5 ms delay measured\n`)}`,
    ],
    set: { number: false },
    expect: { verdict: "fault", finds: { quote: 3 } },
  },
  {
    name: "JSON document reports unchecked on quote instead of silent clean",
    make: async (kit) => [
      `document=${await kit.file("data.json", JSON.stringify({ description: "Checks the build cleanly" }))}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    set: { only: ["quote"] },
    expect: { verdict: "partly", unchecked: ["quote"] },
  },
  {
    name: "100 m above max source value 10 cm is caught by number (no negative-delta false match)",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Tower height is 100 m.\n`)}`,
      `sources=${await kit.file("spec.md", `Bracket width is 10 cm.\n`)}`,
    ],
    expect: { verdict: "look", finds: { number: 1 } },
  },
  {
    name: "compact minified JSON verifies numbers cleanly and distinguishes 10000000000000000.1 vs .2",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Count is 4500 with items 101, 250, 300, and big 10000000000000000.1.\n`)}`,
      `sources=${await kit.file("compact.json", `{"count":4500,"vals":[101,250,300],"big":10000000000000000.2}`)}`,
    ],
    set: { preset: "strict" },
    expect: { verdict: "fault", finds: { number: 1 } },
  },
  {
    name: "pretty-printed JSON verifies all numbers cleanly",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Count is 4500 with items 101, 250, and 300.\n`)}`,
      `sources=${await kit.file("pretty.json", JSON.stringify({ count: 4500, vals: [101, 250, 300] }, null, 2))}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "ambiguous 1,250 kg source reports unchecked for 1250 kg",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Load: 1250 kg.\n`)}`,
      `sources=${await kit.file("spec.txt", `1,250 kg\n`)}`,
    ],
    expect: { verdict: "partly", unchecked: ["number"] },
  },
  {
    name: "ambiguous 1,250 kg source reports unchecked for 1.25 kg",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Load: 1.25 kg.\n`)}`,
      `sources=${await kit.file("spec.txt", `1,250 kg\n`)}`,
    ],
    expect: { verdict: "partly", unchecked: ["number"] },
  },
  {
    name: "conflicting ambiguous separators 1,250 kg vs 1.250 kg without context report unchecked",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Load: 1,250 kg.\n`)}`,
      `sources=${await kit.file("spec.txt", `1.250 kg\n`)}`,
    ],
    expect: { verdict: "partly", unchecked: ["number"] },
  },
  {
    name: "honest differences: the comma of the sentence around it, dots, [t]his, words in brackets, other marks inside, a line end within",
    make: async (kit) => [
      `document=${await kit.file("report.md", `It says "every temporary file goes into the scratch folder," and "Every temporary file ... is cleaned up on exit".
It wants that "[e]very temporary file goes into the scratch folder" and that "[it] is cleaned up on exit...".
It names „the renderer must keep frame time“, and "Every temporary file goes
into the scratch folder and is cleaned up on exit".

He writes: “the 'scratch folder' is the only place”.
`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD + '\nThe "scratch folder" is the only place for them.\n')}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "a made-up quote that goes over the end of a line, in Markdown and in HTML",
    make: async (kit) => [
      `document=${await kit.file("report.html", `<p>It says "every temporary file stays\nin the scratch folder forever" there.</p>\n<p>And "every temporary file goes\ninto the scratch folder" too.</p>`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "fault", finds: { quote: 1 } },
  },
  {
    name: "a made-up quote over the end of a line of Markdown",
    make: async (kit) => [
      `document=${await kit.file("report.md", `It says "every temporary file stays\nin the scratch folder forever" there.\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    expect: { verdict: "fault", finds: { quote: 1 } },
  },
  {
    name: "what stands between two short words in quotes is no quote",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Set "on" for all of the other machines here, "off" for this one. A 5" pipe goes into every hole of the 6" plate.\n`)}`,
      `sources=${await kit.file("spec.md", SOURCE_MD)}`,
    ],
    set: { number: false },
    expect: { verdict: "clean" },
  },
  {
    name: "links to a folder, a picture, a telephone and in code are not broken; a named one to nowhere is",
    make: async (kit) => {
      await kit.file("docs/a.md", "# A\n"); await kit.file("pic.png", new Uint8Array([137, 80, 78, 71, 255, 254]));
      return [
        `document=${await kit.file("report.md", `[docs](docs/), ![p](pic.png), [call](tel:+100), \`[x](nowhere.md)\`, [spec][s], [gone][g].\n\n[s]: spec.md#error-handling\n[g]: gone.md\n`)}`,
        `sources=${await kit.file("spec.md", SOURCE_MD)}`,
      ];
    },
    expect: { verdict: "fault", finds: { link: 1 } },
  },
  {
    name: "a link from the root of a site cannot be looked up",
    make: async (kit) => [`document=${await kit.file("report.md", `See [start](/guide/start).\n`)}`, `sources=${await kit.file("spec.md", SOURCE_MD)}`],
    expect: { verdict: "partly", unchecked: ["link"] },
  },
  {
    name: "a source in another encoding",
    make: async (kit) => [`document=${await kit.file("report.md", `> Every temporary file goes into the scratch folder.\n`)}`, `sources=${await kit.file("old.txt", new Uint8Array([207, 240, 232, 226, 229, 242]))}`],
    expect: { verdict: "partly", unchecked: ["quote", "number", "link"] },
  },
  {
    name: "space-grouped '1 500 000' and '1,5 млн' match 1500000 and each other, while '1,6 млн' is caught",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Охват составил 1,5 млн, бюджет — 1 500 000 ₽ ($2.5 million). Заявлено 1,6 млн.\n`)}`,
      `sources=${await kit.file("spec.md", `Охват: 1 500 000. Бюджет: 1,5 млн руб. ($2,500,000).\n`)}`,
    ],
    expect: { verdict: "look", finds: { number: 1 } },
  },
  {
    name: "written-out dates ('27 декабря 2026', 'Published December 27, 2026.', 'декабрь 2026 г.') and refs ('рис. 12', 'табл. 14', 'Fig. 15') pass, while 'в мае 2000 обращений' and 'Объём таблицы 1,5 млн' are checked",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Published December 27, 2026. On December 27, see рис. 12, табл. 14, п. 16, Fig. 15, Section 2.3 (декабрь 2026 г.). Объём таблицы 1,5 млн строк. В мае 2000 обращений.\n`)}`,
      `sources=${await kit.file("spec.md", `Объём: 1 500 000 строк.\n`)}`,
    ],
    expect: { verdict: "look", finds: { number: 1 } },
  },
  {
    name: "money in words and short thousands: '2,4 миллиарда рублей', '1.25M', '$3B', '10K' are what the source says; '1.5M' and 'M' for metres are not mixed up",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Выручка 2,4 миллиарда рублей, то есть 2400 млн руб. There are 1.25M users, $3B in sales, 10K rows and a pipe of 12 m. A video in 4K. Not 1.5M users.\n`)}`,
      `sources=${await kit.file("spec.md", `Выручка 2,4 млрд ₽. Users: 1,250,000. Sales: 3 billion dollars. Rows: 10 000. Pipe: 12 m.\n`)}`,
    ],
    expect: { verdict: "look", finds: { number: 1 } },
  },
  {
    name: "space-separated pair '640 480' passes when 640 and 480 are in source, while '640 999' is caught",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Поддерживается 640 480, но не 640 999.\n`)}`,
      `sources=${await kit.file("spec.md", `Resolution: 640x480.\n`)}`,
    ],
    expect: { verdict: "look", finds: { number: 1 } },
  },
  {
    name: "space-grouped '1 500' and '500' do not falsely match '2 500' in source",
    make: async (kit) => [
      `document=${await kit.file("report.md", `Продано 1 500 и ещё 500.\n`)}`,
      `sources=${await kit.file("spec.md", `Продано 2 500.\n`)}`,
    ],
    expect: { verdict: "look", finds: { number: 2 } },
  },
];
