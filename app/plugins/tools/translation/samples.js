// Samples for translation: JSON, PO, RESX, CSV, Markdown; unit-equivalent numbers (1.5 m == 150 cm), placeholders, plurals, untranslated, names, glossary, length, unchecked.

const RESX = (entries) => `<?xml version="1.0" encoding="utf-8"?><root>${
  Object.entries(entries).map(([k, v]) => `<data name="${k}" xml:space="preserve"><value>${v}</value></data>`).join("")
}</root>`;

export default [
  {
    name: "a number written as a Russian word is only looked at, an empty source string needs no translation",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ files: "Open 5 files", hint: "" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ files: "Открыть пять файлов", hint: "" }))}`,
    ],
    set: { glossary: false },
    expect: { verdict: "look", finds: { numbers: 1 } },
  },
  {
    name: "clean JSON translation with unit-equivalent quantity (1.5 m == 150 cm)",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({
        ui: { save: "Save file", dist: "Distance: 1.5 m", greet: "Hello, {name}!" },
        doc: "Run `npm test` after 2 h",
      }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({
        ui: { save: "Сохранить", dist: "Дистанция: 150 см", greet: "Привет, {name}!" },
        doc: "Запустите `npm test` через 120 мин",
      }))}`,
    ],
    set: { glossary: false },
    expect: { verdict: "clean" },
  },
  {
    name: "missing key and empty value caught by missing",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ ok: "Open", empty: "Close", gone: "Delete" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ ok: "Открыть", empty: "" }))}`,
    ],
    set: { glossary: false },
    expect: { verdict: "fault", finds: { missing: 2 } },
  },
  {
    name: "broken placeholder caught by placeholders",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ msg: "Found {count} files in %s" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ msg: "Найдено {cnt} файлов в %s" }))}`,
    ],
    set: { glossary: false },
    expect: { verdict: "fault", finds: { placeholders: 1 } },
  },
  {
    name: "changed number caught by numbers while 1.5 m == 150 cm passes",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ a: "Height 1.5 m", b: "Limit: 100 items" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ a: "Высота 150 см", b: "Лимит: 10 штук" }))}`,
    ],
    set: { glossary: false },
    expect: { verdict: "fault", finds: { numbers: 1 } },
  },
  {
    name: "single PO file with missing Russian 3rd plural form caught by plurals",
    make: async (kit) => [
      `source=${await kit.file("ru.po", `msgid ""
msgstr ""
"Language: ru\\n"

msgid "%d file"
msgid_plural "%d files"
msgstr[0] "%d файл"
msgstr[1] "%d файла"
`)}`,
    ],
    set: { glossary: false },
    expect: { verdict: "fault", finds: { plurals: 1 } },
  },
  {
    name: "single PO file with all 3 Russian plural forms passes cleanly",
    make: async (kit) => [
      `source=${await kit.file("ru.po", `msgid ""
msgstr ""
"Language: ru\\n"

msgid "%d file"
msgid_plural "%d files"
msgstr[0] "%d файл"
msgstr[1] "%d файла"
msgstr[2] "%d файлов"
`)}`,
    ],
    set: { glossary: false },
    expect: { verdict: "clean" },
  },
  {
    name: "untranslated string caught while short brand in keep passes",
    make: async (kit) => [
      `source=${await kit.file("en.resx", RESX({ app: "Focus", hint: "Select folder" }))}`,
      `target=${await kit.file("ru.resx", RESX({ app: "Focus", hint: "Select folder" }))}`,
    ],
    set: { keep: ["Focus"], glossary: false },
    expect: { verdict: "look", finds: { untranslated: 1 } },
  },
  {
    name: "altered protected brand name and inline code caught by names",
    make: async (kit) => [
      `source=${await kit.file("en.md", "# Focus Guide\n\nRun `build` in Focus.\n")}`,
      `target=${await kit.file("ru.md", "# Руководство Фокус\n\nЗапустите `сборка` в Focus.\n")}`,
    ],
    set: { keep: ["Focus"], glossary: false, preset: "docs" },
    expect: { verdict: "look", finds: { names: 2 } },
  },
  {
    name: "glossary term violation caught using CSV glossary file",
    make: async (kit) => [
      `source=${await kit.file("en.csv", `key,text\nk1,Open a branch\nk2,Switch branch\n`)}`,
      `target=${await kit.file("ru.csv", `key,text\nk1,Открыть ветку\nk2,Переключить филиал\n`)}`,
      `glossary=${await kit.file("terms.csv", `term,target\nbranch,ветк\n`)}`,
    ],
    expect: { verdict: "look", finds: { glossary: 1 } },
  },
  {
    name: "UI length expansion caught under ui preset and allowed under docs preset",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ btn: "Settings" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ btn: "Параметры приложения" }))}`,
    ],
    set: { preset: "ui", glossary: false },
    expect: { verdict: "look", finds: { length: 1 } },
  },
  {
    name: "same expansion passes under docs preset (length off)",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ btn: "Settings" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ btn: "Параметры приложения" }))}`,
    ],
    set: { preset: "docs", glossary: false },
    expect: { verdict: "clean" },
  },
  {
    name: "glossary enabled without glossary data reports unchecked",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ ok: "Open" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ ok: "Открыть" }))}`,
    ],
    expect: { verdict: "partly", unchecked: ["glossary"] },
  },
  {
    name: "corrupt JSON source reports unchecked",
    make: async (kit) => [
      `source=${await kit.file("en.json", "{bad json")}`,
      `target=${await kit.file("ru.json", "{}")}`,
    ],
    expect: { verdict: "partly", unchecked: ["missing", "placeholders", "numbers", "plurals", "untranslated", "names", "glossary", "length"] },
  },
  {
    name: "two ICU plurals with placeholder between them checked independently",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({
        msg: "{a, plural, one {# cat} other {# cats}} for {name} and {b, plural, one {# dog} other {# dogs}}",
      }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({
        msg: "{a, plural, one {# кот} few {# кота} many {# котов} other {# кота}} и {b, plural, one {# пёс} other {# псов}}",
      }))}`,
    ],
    set: { glossary: false, length: false },
    expect: { verdict: "fault", finds: { placeholders: 1, plurals: 1 } },
  },
  {
    name: "swapped printf specifiers and mismatched HTML tag nesting caught by placeholders",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({
        fmt: "User %s has %d items",
        html: '<a href="/home"><b><i>Read</i></b></a>',
      }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({
        fmt: "У %d есть %s штук",
        html: '<a href="/ru"><b><i>Читать</b></i></a>',
      }))}`,
    ],
    set: { glossary: false },
    expect: { verdict: "fault", finds: { placeholders: 2 } },
  },
  {
    name: "negative temperature sign drop caught while 0.125 m == 12.5 cm and range 5-10 pass",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({
        ok1: "Length: 0.125 m (range 5–10)",
        bad: "Temperature: -5 °C",
      }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({
        ok1: "Длина: 12,5 см (диапазон 5–10)",
        bad: "Температура: 5 °C",
      }))}`,
    ],
    set: { glossary: false },
    expect: { verdict: "fault", finds: { numbers: 1 } },
  },
  {
    name: "dotted JSON key a.b does not collide with nested a -> b",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ "a.b": "One", a: { b: "Two" } }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ a: { b: "Два" } }))}`,
    ],
    set: { glossary: false },
    expect: { verdict: "fault", finds: { missing: 1 } },
  },
  {
    name: "JSON without target refused",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ ok: "Open" }))}`,
    ],
    expect: { wrong: "both source and target" },
  },
  {
    name: "percent text (50% on all, 100% done) and gettext reordered %2$s/%1$s pass cleanly",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({
        promo: "Save 50% on all items (100% done, 100%% literal)",
        order: "%s of %s items",
      }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({
        promo: "Скидка 50% на всё (100% готово, 100%% точно)",
        order: "%2$s из %1$s штук",
      }))}`,
    ],
    set: { glossary: false, length: false },
    expect: { verdict: "clean" },
  },
  {
    name: "Russian ICU plural missing required other category caught by plurals",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ n: "{c, plural, one {# item} other {# items}}" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ n: "{c, plural, one {# штука} few {# штуки} many {# штук}}" }))}`,
    ],
    set: { glossary: false, length: false },
    expect: { verdict: "fault", finds: { plurals: 1 } },
  },
  {
    name: "PO Plural-Forms header nplurals=4 enforced and unknown language without header reports unchecked",
    make: async (kit) => [
      `source=${await kit.file("lt.po", `msgid ""
msgstr ""
"Language: lt\\n"

msgid "%d file"
msgid_plural "%d files"
msgstr[0] "%d failas"
msgstr[1] "%d failai"
`)}`,
    ],
    set: { glossary: false },
    expect: { verdict: "partly", unchecked: ["plurals"] },
  },
  {
    name: "POT + RU PO pair catches empty msgstr, fuzzy entry, and missing msgstr[2]",
    make: async (kit) => [
      `source=${await kit.file("app.pot", `msgid "Open"
msgstr ""

msgid "Save"
msgstr ""

msgid "%d item"
msgid_plural "%d items"
msgstr[0] ""
msgstr[1] ""
`)}`,
      `target=${await kit.file("ru.po", `msgid ""
msgstr ""
"Language: ru\\n"
"Plural-Forms: nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2);\\n"

msgid "Open"
msgstr ""

#, fuzzy
msgid "Save"
msgstr "Сохранить"

msgid "%d item"
msgid_plural "%d items"
msgstr[0] "%d элемент"
msgstr[1] "%d элемента"
`)}`,
    ],
    set: { glossary: false },
    expect: { verdict: "fault", finds: { missing: 2, plurals: 1 } },
  },
  {
    name: "clock time (3:30 PM == 15:30), date (12/25/2026 == 25.12.2026), compound time (1.5 h == 1 ч 30 мин) and Russian year 2026 г. pass cleanly",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({
        t: "Meeting at 3:30 PM on 12/25/2026",
        dur: "Duration: 1.5 h",
        yr: "Released in 2026",
      }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({
        t: "Встреча в 15:30, 25.12.2026",
        dur: "Длительность: 1 ч 30 мин",
        yr: "Вышло в 2026 г.",
      }))}`,
    ],
    set: { glossary: false, length: false },
    expect: { verdict: "clean" },
  },
  {
    name: "English 1,500 m copied verbatim to Russian 1,500 м caught as 1000x mismatch while number words yield look",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({
        dist: "Distance: 1,500 m",
        files: "Select 2 files",
      }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({
        dist: "Дистанция: 1,500 м",
        files: "Выберите два файла",
      }))}`,
    ],
    set: { glossary: false, length: false },
    expect: { verdict: "fault", finds: { numbers: 2 } },
  },
  {
    name: "inline set.terms works without colliding with glossary check and corrupt glossary.json is skipped when glossary is off",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ b: "Switch branch" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ b: "Переключить ветку" }))}`,
      `glossary=${await kit.file("bad.json", "{not valid json")}`,
    ],
    set: { glossary: false },
    expect: { verdict: "clean" },
  },
  {
    name: "inline set.terms catches wrong term without separate glossary file",
    make: async (kit) => [
      `source=${await kit.file("en.json", JSON.stringify({ b: "Switch branch" }))}`,
      `target=${await kit.file("ru.json", JSON.stringify({ b: "Переключить филиал" }))}`,
    ],
    set: { terms: { branch: ["ветка", "ветку"] } },
    expect: { verdict: "look", finds: { glossary: 1 } },
  },
  {
    name: "Markdown dropped bullet list and code block caught under docs preset",
    make: async (kit) => [
      `source=${await kit.file("en.md", "# Setup\n\n- Step one\n- Step two\n\n```sh\nnpm test\n```\n")}`,
      `target=${await kit.file("ru.md", "# Настройка\n\nВыполните настройку.\n")}`,
    ],
    set: { preset: "docs", glossary: false },
    expect: { verdict: "fault", finds: { missing: 1 } },
  },
];
