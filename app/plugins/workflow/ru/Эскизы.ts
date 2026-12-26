// Эскизы: Elsa рисует, Wanda проверяет, решает человек.
export default (flow) => {
  const block = flow.block("Эскизы");

  const input = block.input("Входные данные", { text: true, files: [0, 20] });
  const sketches = block.parcel("Эскизы", { files: 2, kind: "image" });
  const why = block.parcel("Причина отказа", { text: true });
  const ok = block.parcel("Добро");
  const chosen = block.parcel("Выбранный эскиз", { pick: 1, of: sketches });

  const elsa = block.ai("codex", { name: "Elsa", effort: "high", prompt: `
Ты художник. По [Входные данные] рисуешь два разных эскиза одной вещи: разные по форме и идее, а не две копии с мелкими отличиями.
Сначала посмотри все приложенные картинки: это образцы, стиль, материалы и цвета бери из них.
Каждый эскиз - отдельный рисунок и отдельный файл: вещь целиком, на простом светлом фоне, без надписей и рамок.
Готовые два файла отдай в [Эскизы].
Если пришла [Причина отказа], исправь ровно то, что в ней названо, остальное удачное сохрани, и снова отдай два файла в [Эскизы].` });

  const wanda = block.ai("gemini", { name: "Wanda", prompt: `
Ты критик. Сравниваешь [Эскизы] с тем, что просили в [Входные данные]: открой и образцы, и каждый эскиз.
Проверь по порядку: та ли это вещь; те ли материалы, цвета и стиль, что на образцах; нет ли явных ошибок рисунка; правда ли эскизы разные.
Нарушений нет - отдай [Добро] сразу, хоть на первом круге. Дело вкуса - не повод для отказа.
Есть нарушение - отдай [Причина отказа]: номер эскиза, что не так и с чем это расходится, что сделать. Коротко, по пунктам.
Со второго круга проверяй, исправлено ли названное раньше и не появилось ли грубых ошибок. Новых придирок не ищи.
Если отказал человек, его слово важнее образцов.` });

  const draws = elsa.does("рисует эскизы", { shows: [input, sketches] });
  const checks = wanda.does("проверяет эскизы", { shows: [input] });
  const decides = block.person.does("Контроль качества", { shows: [sketches] });

  block.arrow(block.start, draws, input);
  block.arrow(block.start, checks, input, { context: true });
  block.arrow(draws, checks, sketches);
  block.arrow(checks, draws, why, { rounds: 2, then: decides });
  block.arrow(checks, decides, ok);
  block.arrow(decides, block.end, chosen, { button: "Принять" });
  block.arrow(decides, draws, why, { button: "Отказать" });
  block.arrow(decides, checks, why, { context: true });
};
