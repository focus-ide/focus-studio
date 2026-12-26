// Починка: Анна чинит, тесты гоняет программа, Вера смотрит правку, решает человек. Команду тестов поставьте свою.
export default (flow) => {
  const block = flow.block("Починка");

  const bug = block.input("Ошибка", { text: true, files: [0, 10] });
  const patch = block.parcel("Правка", { text: true, files: [1, 30], kind: "code" });
  const red = block.parcel("Тесты упали", { text: true });
  const green = block.parcel("Тесты прошли", { text: true });
  const remarks = block.parcel("Замечания", { text: true });
  const fine = block.parcel("Правка верна", { text: true });
  const more = block.parcel("Доделать", { text: true });
  const accepted = block.parcel("Принято");

  const anna = block.ai("claude", { name: "Анна", allow: ["npm test"], prompt: `
Ты чинишь ошибку из [Ошибка] в проекте вкладки. Сначала найди причину, потом исправь её самой маленькой правкой, файлы меняй на месте.
Отдай [Правка]: в чём была причина, что изменено и почему; изменённые файлы.
Когда приходят [Тесты упали], [Замечания] или [Доделать], исправь ровно то, что там названо, и снова отдай [Правка].` });

  const vera = block.ai("codex", { name: "Вера", prompt: `
Ты смотришь [Правка] глазами того, кто потом живёт с этим кодом. Сверь её с [Ошибка]: найдена ли причина, а не следствие; не сломано ли соседнее; нет ли лишнего.
Всё верно - отдай [Правка верна] одной строкой. Есть ошибка - отдай [Замечания] по пунктам: файл, строка, что не так. Дело вкуса - не повод для возврата.` });

  const fixes = anna.does("чинит", { shows: [bug, patch] });
  const tests = block.code.does("гоняет тесты", {
    command: ["npm", "test"], in: "project", timeout: 900,
    exit: (call, ran) => (ran.ok ? { parcel: green, text: ran.text.slice(-600) } : { parcel: red, text: ran.timedOut ? "Тесты не уложились в срок." : ran.text }),
  });
  const reviews = vera.does("смотрит правку", { shows: [bug, patch] });
  const decides = block.person.does("Принять правку", { shows: [patch, green] });

  block.arrow(block.start, fixes, bug);
  block.arrow(fixes, tests, patch);
  block.arrow(tests, fixes, red, { rounds: 4, then: decides });
  block.arrow(tests, reviews, green);
  block.arrow(reviews, fixes, remarks, { rounds: 3, then: decides });
  block.arrow(reviews, decides, fine);
  block.arrow(decides, block.end, accepted, { button: "Принять" });
  block.arrow(decides, fixes, more, { button: "Доделать" });
  block.arrow(decides, reviews, more, { context: true });
};
