// Длинный текст: план, главы пишутся по две сразу, у каждой своя проверка; человек возвращает отдельные главы.
export default (flow) => {
  const block = flow.block("Длинный текст");

  const task = block.input("Задача", { text: true, files: [0, 30] });
  const plan = block.parcel("План", { text: true });
  const replan = block.parcel("План не тот", { text: true });
  const go = block.parcel("План принят");
  const text = block.parcel("Текст главы", { text: true, files: 1, kind: "code" });
  const wrong = block.review("Ошибки", { of: text });
  const fine = block.parcel("Верно");

  const lead = block.ai("claude", { name: "Анна", prompt: `
Ты редактор. По [Задача] составляешь план текста и отдаёшь его в [План]: одна глава в строке, в строке название и через тире - о чём она и чего в ней не должно быть. Кроме этих строк в [План] ничего.
Когда приходит [План не тот], исправь то, что в нём названо, и отдай [План] снова.` });
  const writer = block.ai("claude", { name: "Лев", copies: 2, memory: "item", prompt: `
Ты пишешь одну главу, [Глава], текста из [Задача]; [План] показывает, что скажут остальные, не повторяй их. Факты бери только из приложенных материалов, чего там нет - того не утверждай.
Отдай [Текст главы]: файл .md с главой, в тексте посылки - одно предложение о ней. Когда приходят [Ошибки] или слова человека, исправь ровно названное.` });
  const checker = block.ai("gemini", { name: "Ева", copies: 2, memory: "item", prompt: `
Ты сверяешь [Текст главы] с материалами из [Задача]: каждое имя, число, дату и утверждение. Всё подтверждается - отдай [Верно]. Нет - отдай [Ошибки], каждую отдельным замечанием: цитата, что не так и где это видно в материалах.
О стиле не говори.` });

  const plans = lead.does("составляет план");
  const agrees = block.person.does("План");
  const chapters = block.each("Главы", { of: plan, item: "Глава", atOnce: 2 }, (one) => {
    const writes = writer.does("пишет главу", { shows: [task, plan] });
    const checks = checker.does("сверяет факты", { shows: [task] });
    one.arrow(one.start, writes, one.item);
    one.arrow(writes, checks, text);
    one.arrow(checks, writes, wrong, { rounds: 3, then: one.end });
    one.arrow(checks, one.end, fine);
  });
  const joins = block.code.does("склеивает главы", {
    run: (call) => {
      const fs = require("fs"), parts = call.last(chapters.all).parts;
      return { parcel: whole, text: parts.map((p) => p.key).join(", "), files: [{ name: "text.md", text: parts.map((p) => p.files.map((f) => fs.readFileSync(f.path, "utf8")).join("\n")).join("\n\n") }] };
    },
  });
  const whole = block.parcel("Весь текст", { text: true, files: 1, kind: "code" });
  const redo = block.parcel("Переписать", { revise: chapters.all, text: true });
  const accepted = block.parcel("Принято");
  const reads = block.person.does("Прочитать и принять", { shows: [chapters.all] });

  block.arrow(block.start, plans, task);
  block.arrow(plans, agrees, plan);
  block.arrow(agrees, plans, replan, { button: "Переделать план" });
  block.arrow(agrees, chapters, go, { button: "Писать" });
  block.arrow(chapters, joins, chapters.all);
  block.arrow(joins, reads, whole);
  block.arrow(reads, chapters, redo, { button: "Переписать отмеченные" });
  block.arrow(reads, block.end, accepted, { button: "Принять" });
};
