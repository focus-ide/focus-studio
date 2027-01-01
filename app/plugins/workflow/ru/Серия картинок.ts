// Серия картинок: Elsa рисует все сразу, человек возвращает только неудачные, остальные остаются принятыми.
export default (flow) => {
  const block = flow.block("Серия картинок");

  const task = block.input("Задача", { text: true, files: [0, 20] });
  const series = block.parcel("Серия", { series: true, text: true, files: [2, 24], kind: "image" });
  const redo = block.parcel("Перерисовать", { revise: series, text: true });
  const accepted = block.parcel("Принято");

  const elsa = block.ai("codex", { name: "Elsa", effort: "high", prompt: `
Ты художник. По [Задача] рисуешь серию: столько вещей, сколько там названо, все в одном стиле, с одного угла, в одном масштабе и на одинаковом простом фоне.
Образцы смотри первыми: стиль, материалы и цвета бери из них. Каждая вещь - отдельный рисунок и отдельный файл, имя файла - короткое название вещи.
Отдай всё в [Серия], в тексте - одна строка о том, что держит серию вместе.
Когда приходит [Перерисовать], сделай заново только отмеченное, под теми же именами, и смотри на остальные: новые должны встать в ряд с ними.` });

  const draws = elsa.does("рисует серию", { shows: [task, series] });
  const looks = block.person.does("Принять серию", { shows: [series] });

  block.arrow(block.start, draws, task);
  block.arrow(draws, looks, series);
  block.arrow(looks, block.end, accepted, { button: "Принять все" });
  block.arrow(looks, draws, redo, { button: "Перерисовать отмеченные" });
};
