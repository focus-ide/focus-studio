// The names the AIs get, the same in every language of the interface.
import { randomInt } from "node:crypto";

/** Each with its Russian spellings: a message in Russian names them so. A name anywhere in a message wakes only its owner, so
 *  none of them may read as another word in either language, in any of its Russian cases (Mark is a stamp there, Tom a
 *  volume), nor as a word of programming (Ruby, Julia, Max) or the name of a model. Short and easy to type in both: the user
 *  calls them by hand. The first twenty are the old list: what
 *  the tabs of earlier versions have. */
export const NAMES: Record<string, string> = {
  John: "Джон", Colin: "Коллин|Колин", Mary: "Мэри|Мери", Steve: "Стив", Kate: "Кэти|Кейт", Henry: "Генри", // i18n-ignore: names
  Sophie: "Софи", Arthur: "Артур", Emily: "Эмили", Oscar: "Оскар", Lucy: "Люси", Adam: "Адам", Chloe: "Хлоя", // i18n-ignore: names
  Victor: "Виктор", Jane: "Джейн", Robert: "Роберт", Annie: "Энни", Philip: "Филипп|Филип", Laura: "Лора|Лаура", // i18n-ignore: names
  Edward: "Эдвард", Alan: "Алан|Аллан", Andrew: "Эндрю", Angus: "Ангус", Archie: "Арчи", Barney: "Барни", // i18n-ignore: names
  Barry: "Барри", Brian: "Брайан", Bruce: "Брюс", Bruno: "Бруно", Byron: "Байрон", Casper: "Каспер", Cedric: "Седрик", // i18n-ignore: names
  Charlie: "Чарли", Chester: "Честер", Conrad: "Конрад", Derek: "Дерек", Dorian: "Дориан", Duncan: "Дункан", // i18n-ignore: names
  Dylan: "Дилан", Edgar: "Эдгар", Elton: "Элтон", Elvis: "Элвис", Eric: "Эрик", Ethan: "Итан", Felix: "Феликс", // i18n-ignore: names
  Floyd: "Флойд", Gareth: "Гарет", George: "Джордж", Gordon: "Гордон", Gustav: "Густав", Harry: "Гарри|Харри", // i18n-ignore: names
  Harvey: "Харви", Hector: "Гектор", Howard: "Говард", Isaac: "Айзек", James: "Джеймс", Jerry: "Джерри", // i18n-ignore: names
  Jesse: "Джесси", Kevin: "Кевин", Leroy: "Лерой", Leslie: "Лесли", Lester: "Лестер", Logan: "Логан", Lucas: "Лукас", // i18n-ignore: names
  Luther: "Лютер", Marcus: "Маркус", Martin: "Мартин", Marvin: "Марвин", Maurice: "Морис", Michael: "Майкл", // i18n-ignore: names
  Milton: "Милтон", Nolan: "Нолан", Norman: "Норман", Oliver: "Оливер", Orson: "Орсон", Otis: "Отис", Otto: "Отто", // i18n-ignore: names
  Patrick: "Патрик", Percy: "Перси", Ralph: "Ральф", Richard: "Ричард", Rodney: "Родни", Roger: "Роджер", // i18n-ignore: names
  Roland: "Роланд", Rupert: "Руперт", Russell: "Рассел", Samson: "Самсон", Scott: "Скотт", Sheldon: "Шелдон", // i18n-ignore: names
  Simon: "Саймон", Thomas: "Томас", Trevor: "Тревор", Vernon: "Вернон", Adele: "Адель", Agatha: "Агата", // i18n-ignore: names
  Agnes: "Агнес", Amanda: "Аманда", Amelia: "Амелия", Audrey: "Одри", Bertha: "Берта", Bonnie: "Бонни", // i18n-ignore: names
  Carmen: "Кармен", Clara: "Клара", Doris: "Дорис", Elsa: "Эльза|Эльса", Emma: "Эмма", Esther: "Эстер", // i18n-ignore: names
  Fiona: "Фиона", Gloria: "Глория", Greta: "Грета", Gwen: "Гвен", Hannah: "Ханна", Helen: "Хелен", Linda: "Линда", // i18n-ignore: names
  Louise: "Луиза", Maggie: "Мэгги", Megan: "Меган", Molly: "Молли", Monica: "Моника", Nancy: "Нэнси", Naomi: "Наоми", // i18n-ignore: names
  Natalie: "Натали", Olivia: "Оливия", Pamela: "Памела", Paula: "Паула", Phoebe: "Фиби", Ramona: "Рамона", // i18n-ignore: names
  Sarah: "Сара", Sheila: "Шейла", Shirley: "Ширли", Stella: "Стелла", Theresa: "Тереза", Wanda: "Ванда", // i18n-ignore: names
  Wendy: "Венди", // i18n-ignore: names
  Albie: "Алби", Alfie: "Алфи", Brad: "Брэд", Donnie: "Донни", Eddie: "Эдди", Ernie: "Эрни", Fletch: "Флетч", // i18n-ignore: names
  Frankie: "Фрэнки", Greg: "Грег", Jake: "Джейк", Joe: "Джо", Josh: "Джош", Kenny: "Кенни", Larry: "Ларри", // i18n-ignore: names
  Louie: "Луи", Leo: "Лео", Matt: "Мэтт", Nate: "Нейт", Nico: "Нико", Ozzy: "Оззи", Quinn: "Квинн|Квин", // i18n-ignore: names
  Ronnie: "Ронни", Rudy: "Руди", Sam: "Сэм", Spence: "Спенс", Stan: "Стэн", Stu: "Стю", Ted: "Тед|Тэд", // i18n-ignore: names
  Timmy: "Тимми", Toby: "Тоби", Tris: "Трис", Vince: "Винс", Wally: "Уолли", Walt: "Уолт", Billy: "Билли", // i18n-ignore: names
  Liam: "Лиам", Winnie: "Винни", Zack: "Зак", Abby: "Эбби", Angie: "Энджи", Bella: "Белла", Trixie: "Трикси", // i18n-ignore: names
  Bev: "Бев", Cami: "Ками", Delia: "Делия", Cindy: "Синди", Debby: "Дебби", Lola: "Лола", Dora: "Дора", Ellie: "Элли", // i18n-ignore: names
  Eva: "Ева", Flo: "Фло", Trudy: "Труди", Hattie: "Хэтти", Inga: "Инга", Izzy: "Иззи", Jenny: "Дженни", Judy: "Джуди", // i18n-ignore: names
  Julie: "Джули", Kim: "Ким", Margo: "Марго", Peggy: "Пегги", Tilly: "Тилли", Missy: "Мисси", Mindy: "Минди", // i18n-ignore: names
  Mimi: "Мими", Nikki: "Никки", Trisha: "Триша", Becky: "Бекки", Rosie: "Рози", Susie: "Сьюзи|Сюзи", Nessa: "Несса", // i18n-ignore: names
  Viv: "Вив", // i18n-ignore: names
  Fred: "Фред", Ben: "Бен", Danny: "Дэнни", Dave: "Дэйв|Дейв", Fergus: "Фергус", Hank: "Хэнк", Jimmy: "Джимми", // i18n-ignore: names
  Lenny: "Ленни", Mickey: "Микки", Monty: "Монти", Ross: "Росс", Terry: "Терри", Willy: "Вилли", Ziggy: "Зигги", // i18n-ignore: names
  Elmer: "Элмер", Amos: "Амос", Cyrus: "Сайрус", Bobby: "Бобби", Tommy: "Томми", Rocky: "Рокки", Robin: "Робин", // i18n-ignore: names
  Enzo: "Энцо", Carlo: "Карло", Mario: "Марио", Hans: "Ганс", Lars: "Ларс", Sven: "Свен", Nils: "Нильс", Olaf: "Олаф", // i18n-ignore: names
  Pablo: "Пабло", Pedro: "Педро", Diego: "Диего", Marco: "Марко", Klaus: "Клаус", Fritz: "Фриц", Magnus: "Магнус", // i18n-ignore: names
  Joan: "Джоан", Tess: "Тесс", Mona: "Мона", Betty: "Бетти", Sally: "Салли", Kitty: "Китти", Cleo: "Клео", // i18n-ignore: names
  Irma: "Ирма", Josie: "Джози", Kelly: "Келли", Leila: "Лейла", Lexi: "Лекси", Lulu: "Лулу", Mandy: "Мэнди", // i18n-ignore: names
  Nelly: "Нелли", Pippa: "Пиппа", Roxy: "Рокси", Sadie: "Сэди", Thelma: "Тельма", Tracy: "Трейси", Velma: "Велма", // i18n-ignore: names
  Zelda: "Зельда", Gabby: "Габби", Heidi: "Хайди", Astrid: "Астрид", // i18n-ignore: names
};

/** Long or tricky to type: no longer given, still heard in the tabs that have them. */
const EARLIER: Record<string, string> = {
  Aaron: "Аарон", Albert: "Альберт", Alfred: "Альфред", Anthony: "Энтони", Bradley: "Брэдли", Calvin: "Кэлвин|Калвин", // i18n-ignore: names
  Clarence: "Кларенс", Connor: "Коннор|Конор", Desmond: "Десмонд", Dominic: "Доминик", Donald: "Дональд", // i18n-ignore: names
  Douglas: "Дуглас", Dustin: "Дастин", Edmund: "Эдмунд", Elliot: "Эллиот|Элиот|Эллиотт", Ernest: "Эрнест", // i18n-ignore: names
  Fletcher: "Флетчер", Francis: "Фрэнсис", Gerald: "Джеральд", Gilbert: "Гилберт", Graham: "Грэм|Грэхем", // i18n-ignore: names
  Gregory: "Грегори", Harold: "Гарольд", Herbert: "Герберт", Homer: "Гомер|Хомер", Jacob: "Джейкоб", Jared: "Джаред", // i18n-ignore: names
  Jeremy: "Джереми", Jerome: "Джером", Joseph: "Джозеф", Joshua: "Джошуа", Julian: "Джулиан", Justin: "Джастин", // i18n-ignore: names
  Kenneth: "Кеннет", Lawrence: "Лоуренс", Lewis: "Льюис", Lionel: "Лайонел", Malcolm: "Малкольм|Малькольм", // i18n-ignore: names
  Matthew: "Мэттью", Nathan: "Нейтан|Натан", Nelson: "Нельсон", Neville: "Невилл", Nicholas: "Николас", // i18n-ignore: names
  Nigel: "Найджел", Oswald: "Освальд", Owen: "Оуэн", Preston: "Престон", Quentin: "Квентин", // i18n-ignore: names
  Raymond: "Рэймонд|Раймонд", Ronald: "Рональд", Rudolph: "Рудольф", Samuel: "Сэмюэл|Самуэль", Seymour: "Сеймур", // i18n-ignore: names
  Silas: "Сайлас", Spencer: "Спенсер", Stanley: "Стэнли", Stuart: "Стюарт", Theodore: "Теодор", Timothy: "Тимоти", // i18n-ignore: names
  Tobias: "Тобиас", Tristan: "Тристан", Tyler: "Тайлер", Vincent: "Винсент", Wallace: "Уоллес", Walter: "Уолтер", // i18n-ignore: names
  Warren: "Уоррен", Wesley: "Уэсли", William: "Уильям|Вильям", Winston: "Уинстон", Zachary: "Закари", // i18n-ignore: names
  Abigail: "Эбигейл", Angela: "Анджела", Arabella: "Арабелла", Beatrice: "Беатрис", Belinda: "Белинда", // i18n-ignore: names
  Beverly: "Беверли", Camilla: "Камилла", Cecilia: "Сесилия", Cordelia: "Корделия", Cynthia: "Синтия", // i18n-ignore: names
  Daphne: "Дафна|Дафни", Deborah: "Дебора", Dolores: "Долорес", Dorothy: "Дороти", Eleanor: "Элеонора|Элинор", // i18n-ignore: names
  Evelyn: "Эвелин|Эвелина", Florence: "Флоренс", Gertrude: "Гертруда", Harriet: "Харриет|Гарриет", Hilda: "Хильда", // i18n-ignore: names
  Ingrid: "Ингрид", Isabel: "Изабель|Изабелла", Jennifer: "Дженнифер", Jessica: "Джессика", Judith: "Джудит", // i18n-ignore: names
  Juliet: "Джульетта", Kimberly: "Кимберли", Lillian: "Лилиан", Loretta: "Лоретта", Mabel: "Мейбл", // i18n-ignore: names
  Margaret: "Маргарет", Marilyn: "Мэрилин", Matilda: "Матильда", Melanie: "Мелани", Melissa: "Мелисса", // i18n-ignore: names
  Meredith: "Мередит", Miranda: "Миранда", Miriam: "Мириам", Nicole: "Николь", Ophelia: "Офелия", // i18n-ignore: names
  Patricia: "Патрисия", Rachel: "Рейчел", Rebecca: "Ребекка", Rosalind: "Розалинда|Розалинд", Sabrina: "Сабрина", // i18n-ignore: names
  Samantha: "Саманта", Scarlett: "Скарлетт|Скарлет", Selena: "Селена|Селина", Sharon: "Шэрон|Шарон", Susan: "Сьюзан", // i18n-ignore: names
  Sylvia: "Сильвия", Tabitha: "Табита", Tiffany: "Тиффани", Ursula: "Урсула", Vanessa: "Ванесса", // i18n-ignore: names
  Vivian: "Вивиан|Вивьен", Yvonne: "Ивонна", // i18n-ignore: names
};

const ALL = { ...NAMES, ...EARLIER };
/** The Russian spellings of a name, the usual one first. */
export const spellings = (name: string): string[] => ALL[name]?.split("|") ?? [];
/** A name by its usual Russian spelling. */
export const byRussian = (ru: string) => Object.keys(ALL).find((n) => spellings(n)[0] === ru);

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
