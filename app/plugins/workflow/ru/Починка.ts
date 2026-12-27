// Починка: Анна чинит, программа гоняет тесты и упавшие возвращает сразу ей, Вера смотрит правку, решает человек. Команду тестов поставьте свою.
export default (flow) => {
  const block = flow.block("Починка");

  const bug = block.input("Ошибка", { text: true, files: [0, 10] });
  const patch = block.parcel("Правка", { text: true, files: [1, 30], kind: "code" });
  const red = block.review("Тесты упали", { of: patch });
  const green = block.review("Отчёт тестов", { of: patch });
  const remarks = block.review("Замечания", { of: patch });
  const fine = block.parcel("Правка верна", { text: true });
  const more = block.parcel("Доделать", { text: true });
  const accepted = block.parcel("Принято");

  const anna = block.ai("claude", { name: "Анна", allow: ["npm test"], prompt: `
Ты чинишь ошибку из [Ошибка] в проекте вкладки. Сначала найди причину, потом исправь её самой маленькой правкой, файлы меняй на месте.
Отдай [Правка]: в чём была причина, что изменено и почему; изменённые файлы.
Когда приходят [Тесты упали], [Замечания] или [Доделать], исправь ровно то, что там названо, и снова отдай [Правка]. Если неверен или устарел сам тест, не подгоняй под него код: оспорь это замечание и скажи почему.` });

  const vera = block.ai("codex", { name: "Вера", prompt: `
Ты смотришь [Правка] глазами того, кто потом живёт с этим кодом. Сверь её с [Ошибка]: найдена ли причина, а не следствие; не сломано ли соседнее; нет ли лишнего.
Всё верно - отдай [Правка верна] одной строкой. Есть ошибка - отдай [Замечания], каждую отдельным замечанием: что не так, в каком файле и строке. Дело вкуса - не повод для возврата.
Если Анна спорит с упавшим тестом, посмотри сам тест: она не права - скажи это в [Замечания]; права - отдай [Правка верна] и напиши человеку, какой тест падает и почему это правильно.
Пришли [Тесты упали] - попытки Анны кончились, а тесты падают. Найди, в чём помеха, и отдай [Замечания]; [Правка верна] годится, только если неправ сам тест.` });

  const fixes = anna.does("чинит", { shows: [bug, patch] });
  const tests = block.code.gate("гоняет тесты", { command: ["npm", "test"], in: "project", timeout: 900, back: red, on: green });
  const reviews = vera.does("смотрит правку", { shows: [bug, patch] });
  const decides = block.person.does("Принять правку", { shows: [patch, green, red] });

  block.arrow(block.start, fixes, bug);
  block.arrow(fixes, tests, patch);
  block.arrow(tests, fixes, red, { rounds: 4, then: reviews });
  block.arrow(tests, reviews, green);
  block.arrow(reviews, fixes, remarks, { rounds: 3, then: decides });
  block.arrow(reviews, decides, fine);
  block.arrow(decides, block.end, accepted, { button: "Принять" });
  block.arrow(decides, fixes, more, { button: "Доделать" });
};
