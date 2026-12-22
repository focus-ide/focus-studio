# Interface texts

Any new text of the interface (a label, a tooltip, a button, a message, a window) goes at once as a key into `ru.json` and `en.json`; in code it is `t("key")` (window), `tr("key")` (main), `studio.t("key")` (views).
Substitutions are `{name}`, number forms are separated by `|` (ru: "one|few|many", en: "one|other") and picked by `{n}`.
Before a commit run `npm run i18n-check` (the ru and en keys match, no Cyrillic outside `i18n/`; words the program needs in Russian are marked `i18n-ignore`).
