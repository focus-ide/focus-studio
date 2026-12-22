// The names the AIs get, the same in every language of the interface.
import { randomInt } from "node:crypto";

/** Each with its Russian spellings: a message in Russian names them so. A name anywhere in a message wakes only its owner, so
 *  none of them may read as another word in either language, in any of its Russian cases (Mark is a stamp there, Tom a
 *  volume), nor as a word of programming (Ruby, Julia, Max) or the name of a model. The first twenty are the old list: what
 *  the tabs of earlier versions have. */
export const NAMES: Record<string, string> = {
  John: "Джон", Colin: "Коллин|Колин", Mary: "Мэри|Мери", Steve: "Стив", Kate: "Кэти|Кейт", Henry: "Генри", // i18n-ignore: names
  Sophie: "Софи", Arthur: "Артур", Emily: "Эмили", Oscar: "Оскар", Lucy: "Люси", Adam: "Адам", Chloe: "Хлоя", // i18n-ignore: names
  Victor: "Виктор", Jane: "Джейн", Robert: "Роберт", Annie: "Энни", Philip: "Филипп|Филип", Laura: "Лора|Лаура", // i18n-ignore: names
  Edward: "Эдвард", // i18n-ignore: names
  Aaron: "Аарон", Alan: "Алан|Аллан", Albert: "Альберт", Alfred: "Альфред", Andrew: "Эндрю", Angus: "Ангус", // i18n-ignore: names
  Anthony: "Энтони", Archie: "Арчи", Barney: "Барни", Barry: "Барри", Bradley: "Брэдли", // i18n-ignore: names
  Brian: "Брайан", Bruce: "Брюс", Bruno: "Бруно", Byron: "Байрон", Calvin: "Кэлвин|Калвин", Casper: "Каспер", // i18n-ignore: names
  Cedric: "Седрик", Charlie: "Чарли", Chester: "Честер", Clarence: "Кларенс", Connor: "Коннор|Конор", // i18n-ignore: names
  Conrad: "Конрад", Derek: "Дерек", Desmond: "Десмонд", Dominic: "Доминик", Donald: "Дональд", Dorian: "Дориан", // i18n-ignore: names
  Douglas: "Дуглас", Duncan: "Дункан", Dustin: "Дастин", Dylan: "Дилан", Edgar: "Эдгар", Edmund: "Эдмунд", // i18n-ignore: names
  Elliot: "Эллиот|Элиот|Эллиотт", Elton: "Элтон", Elvis: "Элвис", Eric: "Эрик", Ernest: "Эрнест", Ethan: "Итан", // i18n-ignore: names
  Felix: "Феликс", Fletcher: "Флетчер", Floyd: "Флойд", Francis: "Фрэнсис", Gareth: "Гарет", George: "Джордж", // i18n-ignore: names
  Gerald: "Джеральд", Gilbert: "Гилберт", Gordon: "Гордон", Graham: "Грэм|Грэхем", Gregory: "Грегори", // i18n-ignore: names
  Gustav: "Густав", Harold: "Гарольд", Harry: "Гарри|Харри", Harvey: "Харви", Hector: "Гектор", // i18n-ignore: names
  Herbert: "Герберт", Homer: "Гомер|Хомер", Howard: "Говард", Isaac: "Айзек", Jacob: "Джейкоб", James: "Джеймс", // i18n-ignore: names
  Jared: "Джаред", Jeremy: "Джереми", Jerome: "Джером", Jerry: "Джерри", Jesse: "Джесси", Joseph: "Джозеф", // i18n-ignore: names
  Joshua: "Джошуа", Julian: "Джулиан", Justin: "Джастин", Kenneth: "Кеннет", Kevin: "Кевин", // i18n-ignore: names
  Lawrence: "Лоуренс", Leroy: "Лерой", Leslie: "Лесли", Lester: "Лестер", Lewis: "Льюис", // i18n-ignore: names
  Lionel: "Лайонел", Logan: "Логан", Lucas: "Лукас", Luther: "Лютер", Malcolm: "Малкольм", Marcus: "Маркус", // i18n-ignore: names
  Martin: "Мартин", Marvin: "Марвин", Matthew: "Мэттью", Maurice: "Морис", Michael: "Майкл", Milton: "Милтон", // i18n-ignore: names
  Nathan: "Нейтан|Натан", Nelson: "Нельсон", Neville: "Невилл", Nicholas: "Николас", // i18n-ignore: names
  Nigel: "Найджел", Nolan: "Нолан", Norman: "Норман", Oliver: "Оливер", Orson: "Орсон", Oswald: "Освальд", // i18n-ignore: names
  Otis: "Отис", Otto: "Отто", Owen: "Оуэн", Patrick: "Патрик", Percy: "Перси", Preston: "Престон", // i18n-ignore: names
  Quentin: "Квентин", Ralph: "Ральф", Raymond: "Рэймонд|Раймонд", Richard: "Ричард", Rodney: "Родни", // i18n-ignore: names
  Roger: "Роджер", Roland: "Роланд", Ronald: "Рональд", Rudolph: "Рудольф", Rupert: "Руперт", Russell: "Рассел", // i18n-ignore: names
  Samson: "Самсон", Samuel: "Сэмюэл|Самуэль", Scott: "Скотт", Seymour: "Сеймур", Sheldon: "Шелдон", // i18n-ignore: names
  Silas: "Сайлас", Simon: "Саймон", Spencer: "Спенсер", Stanley: "Стэнли", Stuart: "Стюарт", Theodore: "Теодор", // i18n-ignore: names
  Thomas: "Томас", Timothy: "Тимоти", Tobias: "Тобиас", Trevor: "Тревор", Tristan: "Тристан", Tyler: "Тайлер", // i18n-ignore: names
  Vernon: "Вернон", Vincent: "Винсент", Wallace: "Уоллес", Walter: "Уолтер", Warren: "Уоррен", Wesley: "Уэсли", // i18n-ignore: names
  William: "Уильям|Вильям", Winston: "Уинстон", Zachary: "Закари", // i18n-ignore: names
  Abigail: "Эбигейл", Adele: "Адель", Agatha: "Агата", Agnes: "Агнес", Amanda: "Аманда", Amelia: "Амелия", // i18n-ignore: names
  Angela: "Анджела", Arabella: "Арабелла", Audrey: "Одри", Beatrice: "Беатрис", Belinda: "Белинда", // i18n-ignore: names
  Bertha: "Берта", Beverly: "Беверли", Bonnie: "Бонни", Camilla: "Камилла", Carmen: "Кармен", // i18n-ignore: names
  Cecilia: "Сесилия", Clara: "Клара", Cordelia: "Корделия", Cynthia: "Синтия", Daphne: "Дафна|Дафни", // i18n-ignore: names
  Deborah: "Дебора", Dolores: "Долорес", Doris: "Дорис", Dorothy: "Дороти", Eleanor: "Элеонора|Элинор", // i18n-ignore: names
  Elsa: "Эльза|Эльса", Emma: "Эмма", Esther: "Эстер", Evelyn: "Эвелин|Эвелина", Fiona: "Фиона", // i18n-ignore: names
  Florence: "Флоренс", Gertrude: "Гертруда", Gloria: "Глория", Greta: "Грета", Gwen: "Гвен", Hannah: "Ханна", // i18n-ignore: names
  Harriet: "Харриет|Гарриет", Helen: "Хелен", Hilda: "Хильда", Ingrid: "Ингрид", Isabel: "Изабель|Изабелла", // i18n-ignore: names
  Jennifer: "Дженнифер", Jessica: "Джессика", Judith: "Джудит", Juliet: "Джульетта", Kimberly: "Кимберли", // i18n-ignore: names
  Lillian: "Лилиан", Linda: "Линда", Loretta: "Лоретта", Louise: "Луиза", Mabel: "Мейбл", Maggie: "Мэгги", // i18n-ignore: names
  Margaret: "Маргарет", Marilyn: "Мэрилин", Matilda: "Матильда", Megan: "Меган", Melanie: "Мелани", // i18n-ignore: names
  Melissa: "Мелисса", Meredith: "Мередит", Miranda: "Миранда", Miriam: "Мириам", Molly: "Молли", // i18n-ignore: names
  Monica: "Моника", Nancy: "Нэнси", Naomi: "Наоми", Natalie: "Натали", Nicole: "Николь", Olivia: "Оливия", // i18n-ignore: names
  Ophelia: "Офелия", Pamela: "Памела", Patricia: "Патрисия", Paula: "Паула", Phoebe: "Фиби", Rachel: "Рейчел", // i18n-ignore: names
  Ramona: "Рамона", Rebecca: "Ребекка", Rosalind: "Розалинда|Розалинд", Sabrina: "Сабрина", Samantha: "Саманта", // i18n-ignore: names
  Sarah: "Сара", Scarlett: "Скарлетт|Скарлет", Selena: "Селена|Селина", Sharon: "Шэрон|Шарон", Sheila: "Шейла", // i18n-ignore: names
  Shirley: "Ширли", Stella: "Стелла", Susan: "Сьюзан", Sylvia: "Сильвия", Tabitha: "Табита", Theresa: "Тереза", // i18n-ignore: names
  Tiffany: "Тиффани", Ursula: "Урсула", Vanessa: "Ванесса", Vivian: "Вивиан|Вивьен", Wanda: "Ванда", // i18n-ignore: names
  Wendy: "Венди", Yvonne: "Ивонна", // i18n-ignore: names
};

/** "John 2" -> "John", " 2": numbers come once every name is taken. */
export const nameParts = (name: string): [string, string] => { const m = /^(.*?)( \d+)?$/.exec(name)!; return [m[1], m[2] ?? ""]; };

/** A name at random. here: who is or was in the tab (never again there); near: the other tabs' AIs and the names given
 *  last (only when nothing else is left). One with a first letter new to the tab is taken before the others. */
export function pickName(here: string[], near: string[]): string {
  const all = Object.keys(NAMES), any = (list: string[]) => (list.length ? list[randomInt(list.length)] : undefined);
  const free = all.filter((n) => !here.includes(n)), apart = free.filter((n) => !near.includes(n));
  const letters = new Set(here.map((n) => n[0]));
  const name = any(apart.filter((n) => !letters.has(n[0]))) ?? any(apart) ?? any(free);
  if (name) return name;
  for (let i = 2; ; i++) { const v = any(all.map((n) => `${n} ${i}`).filter((n) => !here.includes(n))); if (v) return v; }
}
