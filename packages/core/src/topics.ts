import { wordBases } from './catchers';
import { countries, COUNTRY_PLACES } from './countries';
import { eventMentions } from './events';
import { extractLocations, placeById } from './locations';
import { plainText } from './text';

// Про що допис: подія, сфера діяльності, організації й компанії, країни, місця та іменники, — щоб підписати ребро
// між персонами, яких у ньому згадано. Без NER (етап 2): довідники, іменники за суфіксом і назви в лапках.

export type TopicKind = 'event' | 'activity' | 'org' | 'country' | 'place' | 'noun';
export interface Topic { id: string; name: string; kind: TopicKind }

/** caps — абревіатури, які збігаються зі словами («WHO», «US»): шукаємо лише великими літерами */
type Row = [id: string, name: string, stems: string, caps?: string];
interface Entry extends Topic { re: RegExp | null; caps: RegExp | null }
const entries = (kind: TopicKind, rows: Row[]): Entry[] => rows.map(([id, name, stems, caps]) => ({
  id: `${kind}:${id}`, name, kind,
  re: stems ? new RegExp(` (?:${stems})`, 'u') : null,
  caps: caps ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${caps})(?![\\p{L}\\p{N}])`, 'u') : null,
}));

const ACTIVITIES = entries('activity', [
  ['football', 'Футбол', 'футбол|голкіпер|апл |упл |уєфа |football|soccer|premier league|la liga|bundesliga|champions league|uefa ', 'АПЛ|УПЛ'],
  ['basketball', 'Баскетбол', 'баскетбол|нба |nba |basketball'],
  ['tennis', 'Теніс', 'теніс|tennis|wimbledon|вімблдон|ролан гаррос'],
  ['boxing', 'Бокс і єдиноборства', 'бокс(?:у|ер|і|ом|ерськ)?|нокаут|єдиноборств|boxing|boxer|heavyweight|ufc |mma '],
  ['hockey', 'Хокей', 'хокей|хокеї|нхл |nhl |hockey'],
  ['chess', 'Шахи', 'шахів|шахи |шахіст|шахов|гросмейстер|chess'],
  ['olympics', 'Олімпійські ігри', 'олімпі|паралімпі|olympic|paralympic'],
  ['sport', 'Спорт', 'спорт|чемпіонат|тренер|athlete|world cup|championship'],
  ['phone-call', 'Телефонна розмова', 'телефонн\\S* розмов|розмов\\S* по телефону|зателефонува|дзвін(?:ок|к)|phone call|phoned |(?:spoke|talked) by phone'],
  ['meeting', 'Зустріч', 'зустріч|зустріл(?:ися|ась|ася|ись)|зустрівся|зустрінеться|зустрінуться|аудієнці|meeting |meets? |met with'],
  ['visit', 'Візит', 'візит|відвіда(?:в|ла|ли|є|ють)|прибу(?:в|ла|ли) (?:до|в|у) |visit(?!or)'],
  ['peace-plan', 'Мирна угода', 'мирн\\S* (?:угод|план|процес|врегулюв)|завершен\\S* війни|закінчен\\S* війни|завершити війну|peace (?:deal|plan|agreement|process)|end(?:ing)? the war'],
  ['diplomacy', 'Дипломатія', 'дипломат|посол |посла |посольств|закордонних справ|мзс |diploma|ambassador|embassy|foreign minister|secretary of state'],
  ['eu-accession', 'Вступ до ЄС', 'євроінтеграц|вступ\\S* (?:україни )?до єс |членств\\S* в єс |eu (?:accession|membership)|join(?:ing)? the eu '],
  ['military-aid', 'Військова допомога', 'військов\\S* допомог|постачан\\S* (?:зброї|озброєн|ракет)|military (?:aid|assistance|support)'],
  ['air-defence', 'Протиповітряна оборона', 'ппо |протиповітрян|перехоплювач|patriot |антибалістич|air defen[cs]e|interceptor'],
  ['mobilisation', 'Мобілізація', 'мобілізац|тцк |призовник|ухилянт|mobili[sz]ation|conscript'],
  ['defence-industry', 'Оборонна промисловість', 'оборонн\\S* (?:промислов|підприємств|комплекс|компані)|опк |впк |defen[cs]e (?:industry|contractor|company)'],
  ['intelligence', 'Розвідка', 'розвідк|розвідник|розвідувальн|шпигун|intelligence(?! \\(ai)|spy |spies |espionage'],
  ['occupation', 'Окупація', 'окупац|окупован|окупант|occupied|occupation'],
  ['war-crimes', 'Воєнні злочини', 'воєнн\\S* злочин|геноцид|катуван|war crime|genocide|torture'],
  ['nuclear', 'Ядерна програма', 'ядерн|уран(?:у|ом)? |nuclear|uranium'],
  ['energy', 'Енергетика', 'енергет|енергосистем|електроенерг|електростанц|електропостачан|аес |тец |power (?:plant|grid|supply)|energy|electricity'],
  ['oil-gas', 'Нафта і газ', 'нафт|газопров|природн\\S* газ|газ(?:у|ом)? (?!«)|нпз |бензин|пальн(?:е|ого|им) |oil |natural gas|pipeline|refiner|opec |lng '],
  ['economy', 'Економіка', 'економі|ввп |інфляці|економічн|econom|inflation|gdp '],
  ['finance', 'Фінанси', 'фінанс|кредит|позик|боргов|облігаці|інвестиц|інвестор|фондов\\S* (?:ринок|ринку|біржі)|financ|loan |investor|investment|stocks? |shares |wall street'],
  ['crypto', 'Криптовалюта', 'крипто|біткоїн|bitcoin|crypto'],
  ['budget', 'Бюджет і податки', 'бюджет|податк|податок|оподатк|budget|tax(?:es|ation|payer)? '],
  ['tariffs', 'Мита і тарифи', 'мит(?:а|о|ом|ами|ний|на|ні|них) |тариф|tariff'],
  ['trade', 'Торгівля', 'торг(?:івл|овельн)|експорт|імпорт|trade |export|import(?:s|ed)? '],
  ['agriculture', 'Сільське господарство', 'агро|аграр|фермер|зерн|врожа|farm(?:er|ing)|agricultur|grain '],
  ['transport', 'Транспорт', 'транспорт|залізни|потяг|поїзд|аеропорт|авіакомпан|авіарейс|railway|airline|airport|train(?:s)? '],
  ['shipping', 'Судноплавство', 'судноплав|танкер|тіньов\\S* флот|судн(?:о|а|у|ом) (?!с)|кораб|tanker|shipping|vessel|warship'],
  ['construction', 'Будівництво і відбудова', 'будівництв|відбудов|забудов|reconstruction|construction'],
  ['justice', 'Правосуддя', 'суд(?:у|і|ом|д(?:я|і|ю|ею|ів|ям))? |прокур|адвокат|court |judge |lawsuit|prosecutor|attorney'],
  ['investigation', 'Розслідування', 'розслідуван|обшук|слідч|детектив(?:и|ів|ам)? |investigat|probe |fbi raid'],
  ['police', 'Поліція і злочинність', 'поліці|поліцейськ|правоохорон|police|crime |criminal'],
  ['migration', 'Міграція', 'мігра(?:нт|ці)|біжен|депорт|migra(?:nt|tion)|immigra|refugee|deport|asylum'],
  ['human-rights', 'Права людини', 'прав(?:а|ам|ами)? людини|правозахис|human rights'],
  ['prisoners', 'Полонені', 'полон(?:ен|у |і |ом )|військовополон|prisoners? of war|pows? '],
  ['children', 'Діти і родина', 'діт(?:и|ей|ям|ьми) |дитин|донь?к|син(?:а|у|ом|ові|и|ів)? |дружин(?:а|и|і|у|ою) |чоловік(?:ом|а)? (?:та|і|й) |вагітн|одружи|весілл|розлучен|children|daughter|wedding|divorce|pregnan'],
  ['health', 'Здоров’я і медицина', 'медиц|медик|лікар|хвороб|захворю|вакцин|пацієнт|moз |health|hospital|disease|vaccine|doctor|cancer'],
  ['education', 'Освіта', 'освіт|шкіл|школ|університет|студент|education|school|universit|student'],
  ['science', 'Наука', 'науков|науці|вчен(?:і|их|ий|им) |дослідник|scien(?:ce|tist)|researcher'],
  ['space', 'Космос', 'космі|космос|астронавт|супутник|nasa |spacex|astronaut|satellite|rocket launch'],
  ['ai', 'Штучний інтелект', 'штучн\\S* інтелект|нейромереж|чатбот|chatgpt|artificial intelligence|chatbot', 'ШІ|AI'],
  ['tech', 'Технології', 'технолог|смартфон|кібер|хакер|соцмереж|соціальн\\S* мереж|technolog|smartphone|cyber|hacker|social media'],
  ['climate', 'Клімат і довкілля', 'клімат|екологі|довкілл|climate|environmental|emissions'],
  ['religion', 'Релігія', 'церкв|церков|релігі|патріарх|митрополит|єпископ|ватикан|church|religio|bishop|vatican|pope |patriarch'],
  ['history', 'Історія і пам’ять', 'історич|історик|пам\'ят(?:і|ь|н)|річниц|histor(?:y|ic|ian)|anniversary|memorial'],
  ['cinema', 'Кіно і серіали', 'кіно|фільм|серіал|актор|актрис|режисер|film|movie|actor|actress|hollywood|netflix'],
  ['music', 'Музика', 'музик|музич|співа(?:к|чк)|пісн|концерт|альбом|євробачен|music|singer|song |album|concert|eurovision'],
  ['culture', 'Культура', 'культур|мистецтв|театр|музе(?:й|ї|ю)|книг|книж|письменни|поет|культурн|culture|museum|theat(?:re|er)|novel |author '],
  ['showbiz', 'Шоубіз', 'шоубіз|шоу |телеведуч|блогер|інфлюенсер|зірк(?:а|и|у|ою) |celebrit|influencer|reality show|tv host'],
  ['media', 'Медіа', 'журналіст|телеканал|цензур|пропаганд|journalist|broadcaster|propaganda|press freedom'],
]);

/** Загальні сфери: «Спорт» поруч із «Футбол» зайвий */
const SPORTS = new Set(['football', 'basketball', 'tennis', 'boxing', 'hockey', 'chess', 'olympics'].map(x => `activity:${x}`));

const ORGS = entries('org', [
  ['nato', 'НАТО', 'нато |nato |північноатлантичн|альянс(?:у|ом|і)? '], ['eu', 'ЄС', 'єс |євросоюз|європейськ\\S* союз|european union|єврокомісі|європейськ\\S* комісі|european commission|європарламент|european parliament', 'EU'],
  ['un', 'ООН', 'оон |united nations|радбез|рад\\S* безпеки оон|security council', 'UN'], ['iaea', 'МАГАТЕ', 'магате |iaea '], ['imf', 'МВФ', 'мвф |imf |international monetary'],
  ['world-bank', 'Світовий банк', 'світов\\S* банк|world bank'], ['osce', 'ОБСЄ', 'обсє |osce '], ['coe', 'Рада Європи', 'рад(?:а|и|і|у|ою) європи |council of europe'],
  ['icc', 'Міжнародний кримінальний суд', 'міжнародн\\S* кримінальн\\S* суд|international criminal court', 'ICC'], ['who', 'ВООЗ', 'вооз |world health organi', 'WHO'],
  ['red-cross', 'Червоний Хрест', 'червон\\S* хрест|red cross'], ['g7', 'G7', 'g7 '], ['g20', 'G20', 'g20 '], ['brics', 'БРІКС', 'брікс |brics '], ['opec', 'ОПЕК', 'опек |opec '],
  ['ebrd', 'ЄБРР', 'єбрр |ebrd '], ['ecb', 'ЄЦБ', 'єцб |european central bank', 'ECB'],
  ['rada', 'Верховна Рада', 'верховн\\S* рад|верховна рада|нардеп|народн\\S* депутат|verkhovna rada'], ['cabmin', 'Кабінет Міністрів', 'кабмін|кабінет\\S* міністрів'],
  ['op', 'Офіс президента', 'офіс\\S* президента|банков(?:а|ій|ою|у) ', 'ОП'], ['rnbo', 'РНБО', 'рнбо '], ['zsu', 'ЗСУ', 'зсу |збройн\\S* сил\\S* україн|генштаб|ukraine s armed forces|ukrainian armed forces'],
  ['sbu', 'СБУ', 'сбу |служб\\S* безпеки україн', 'SBU'], ['gur', 'ГУР', 'гур |головн\\S* управлін\\S* розвідки', 'HUR'], ['nabu', 'НАБУ', 'набу |nabu '], ['sap', 'САП', '', 'САП|SAPO'],
  ['dbr', 'ДБР', 'дбр '], ['vaks', 'ВАКС', 'вакс (?!и)|антикорупційн\\S* суд'], ['nazk', 'НАЗК', 'назк '], ['ogp', 'Офіс генпрокурора', 'офіс\\S* ген(?:ерального )?прокурор|генпрокур|огп '],
  ['nbu', 'НБУ', 'нбу |нацбанк|національн\\S* банк\\S* україн'], ['mou', 'Міноборони', 'міноборон|міністерств\\S* оборони|мінистр\\S* оборони|міністр\\S* оборони'],
  ['tax-service', 'Податкова служба', 'податков(?:а|ої|у|ій|ою) (?:служб|$)|дпс '], ['ukrenergo', 'Укренерго', 'укренерго '], ['naftogaz', 'Нафтогаз', 'нафтогаз|naftogaz'], ['energoatom', 'Енергоатом', 'енергоатом|energoatom'],
  ['uz', 'Укрзалізниця', 'укрзалізниц|ukrzaliznytsia'], ['privatbank', 'ПриватБанк', 'приватбанк|privatbank'], ['dtek', 'ДТЕК', 'дтек |dtek '],
  ['white-house', 'Білий дім', 'біл(?:ий|ого|ому|им) д(?:ім|ом)|white house'], ['pentagon', 'Пентагон', 'пентагон|pentagon'], ['congress', 'Конгрес США', 'конгрес(?:у|і|мен|ом)? |congress|capitol hill'],
  ['senate', 'Сенат США', 'сенат|senat(?:e|or)'], ['state-dep', 'Держдепартамент США', 'держдеп|state department'], ['cia', 'ЦРУ', 'цру ', 'CIA'], ['fbi', 'ФБР', 'фбр |fbi '], ['fed', 'ФРС США', 'фрс |federal reserve', 'Fed'],
  ['supreme-court', 'Верховний суд', 'верховн(?:ий|ого|ому|им) суд|supreme court'], ['republicans', 'Республіканська партія', 'республіканськ\\S* парт|республіканц|republican|gop '], ['democrats', 'Демократична партія', 'демократичн\\S* парт|демократ(?:и|ів|ам) |democrats? '],
  ['doj', 'Мін’юст США', 'justice department|department of justice', 'DOJ'],
  ['fsb', 'ФСБ', 'фсб ', 'FSB'], ['wagner', 'ПВК «Вагнер»', 'вагнер(?:а|у|івц|ом)? |wagner '], ['duma', 'Держдума РФ', 'держдум|state duma'], ['gazprom', 'Газпром', 'газпром|gazprom'], ['rosneft', 'Роснефть', 'роснефть|роснєфть|rosneft'], ['lukoil', 'Лукойл', 'лукойл|lukoil'], ['rosatom', 'Росатом', 'росатом|rosatom'],
  ['hamas', 'ХАМАС', 'хамас|hamas '], ['hezbollah', 'Хезболла', '[хг]е[зс]болл|hezbollah'], ['taliban', 'Талібан', 'талібан|taliban'], ['houthis', 'Хусити', 'хусит|houthi'], ['isis', 'ІДІЛ', 'іділ ', 'ISIS|ISIL'], ['idf', 'ЦАГАЛ', 'цахал |цагал ', 'IDF'],
  ['tesla', 'Tesla', 'tesla|тесл(?:а|и|і|у) '], ['spacex', 'SpaceX', 'spacex '], ['starlink', 'Starlink', 'starlink|старлінк'], ['google', 'Google', 'google '], ['microsoft', 'Microsoft', 'microsoft '], ['openai', 'OpenAI', 'openai |chatgpt '], ['nvidia', 'Nvidia', 'nvidia '],
  ['apple', 'Apple', '', 'Apple'], ['meta', 'Meta', 'facebook inc ', 'Meta'], ['amazon', 'Amazon', '', 'Amazon'], ['tiktok', 'TikTok', 'tiktok |тікток'], ['netflix', 'Netflix', 'netflix '], ['truth-social', 'Truth Social', 'truth social '],
  ['boeing', 'Boeing', 'boeing |боїнг'], ['airbus', 'Airbus', 'airbus '], ['lockheed', 'Lockheed Martin', 'lockheed'], ['rheinmetall', 'Rheinmetall', 'rheinmetall|райнметалл?'], ['huawei', 'Huawei', 'huawei '], ['samsung', 'Samsung', 'samsung '], ['volkswagen', 'Volkswagen', 'volkswagen '], ['binance', 'Binance', 'binance '],
  ['fifa', 'ФІФА', 'фіфа |fifa '], ['uefa', 'УЄФА', 'уєфа |uefa '], ['ioc', 'МОК', '', 'МОК|IOC'],
]);

const NOUNS = entries('noun', [
  ['війна', 'Війна', 'війн(?:а|и|у|і|ою|ам|ах)? |war |wars |wartime'], ['мир', 'Мир', 'мир(?:у|ом|і)? |peace '], ['ракети', 'Ракети', 'ракет|missile'], ['дрони', 'Дрони', 'дрон|безпілотник|бпла |шахед|drone|uavs? '],
  ['зброя', 'Зброя', 'збро(?:я|ї|ю|єю) |озброєнн|weapon|arms '], ['танки', 'Танки', 'танк(?:и|ів|ами|а|ом)? |tanks '], ['літаки', 'Літаки', 'літак|винищувач|aircraft|fighter jet'], ['гелікоптер', 'Гелікоптер', 'гелікоптер|вертоліт|вертольот|helicopter'],
  ['армія', 'Армія', 'армі(?:я|ї|ю|єю)|військ(?:а|о|ом)? |army |troops |military '], ['військові', 'Військові', 'військовослужбов|військові |військових |солдат|soldier|servicem'], ['фронт', 'Фронт', 'фронт(?:і|у|ом)? |лінії зіткнення|frontline|front line'],
  ['гарантії безпеки', 'Гарантії безпеки', 'гаранті\\S* безпек|безпеков\\S* гаранті|security guarantee'], ['безпека', 'Безпека', 'безпек|security '], ['кордон', 'Кордон', 'кордон|border'], ['територія', 'Територія', 'територі|territor'],
  ['угода', 'Угода', 'угод|домовленіст|домовленост|договір|договор|agreement|deal |treaty|accord '], ['закон', 'Закон', 'закон(?:у|и|ів|ом|опро[єе]кт\\S*|і)? |law |laws |bill '], ['указ', 'Указ', 'указ(?:у|ом|и|ів)? |executive order|decree'],
  ['президент', 'Президентство', 'президентств|presidency'], ['уряд', 'Уряд', 'уряд|government'], ['партія', 'Партія', 'парті(?:я|ї|ю|єю|й) |party '], ['вибори', 'Вибори', 'вибор(?:и|ів|ам|ах|ами) |виборч|election'], ['рейтинг', 'Рейтинг', 'рейтинг|poll |polls |approval rating'],
  ['гроші', 'Гроші', 'кошт(?:и|ів|ами|ам) |гроші|грошей|млн |млрд |мільйон\\S* (?:грн|гривень|долар|євро)|мільярд|million|billion|funding'], ['борг', 'Борг', 'борг(?:и|у|ів|ами|ом)? |debt'], ['ціни', 'Ціни', 'цін(?:а|и|у|і|ою|ам|ах)? |price'], ['бізнес', 'Бізнес', 'бізнес|підприєм(?:ець|ц)|business|company|ceo '],
  ['криза', 'Криза', 'криз|crisis'], ['конфлікт', 'Конфлікт', 'конфлікт|протистоян|conflict|feud '], ['загроза', 'Загроза', 'загроз|погроз|threat'], ['скандал', 'Скандал', 'скандал|scandal|controvers'], ['критика', 'Критика', 'критик|розкритик|critici'], ['помилка', 'Помилка', 'помилк|mistake'],
  ['смерть', 'Смерть', 'смерт|помер|загиб|загину|death|died |killed '], ['похорон', 'Похорон', 'похорон|поховал|попрощал|прощан|funeral'], ['нагорода', 'Нагорода', 'нагород|премі(?:я|ї|ю|єю) |відзнак|award|prize '], ['інтерв’ю', 'Інтерв’ю', "інтерв'ю |interview"], ['звернення', 'Звернення', 'зверненн|промов(?:а|и|у|і|ою) |speech|address to'],
  ['операція', 'Операція', 'операці|operation'], ['вторгнення', 'Вторгнення', 'вторгнен|invasion'], ['оборона', 'Оборона', 'оборон|defen[cs]e'], ['санкції', 'Санкції', 'санкці|sanction'], ['переговори', 'Переговори', 'переговор|перемовин|negotiat'],
  ['голосування', 'Голосування', 'голосуван|проголосу|vote|voting'], ['суперечка', 'Суперечка', 'супереч|dispute'], ['відставка', 'Відставка', 'відставк|resign'], ['співпраця', 'Співпраця', 'співпрац|співробітництв|cooperation|partnership'],
  ['план', 'План', 'план(?:у|ом|и|ів|ами)? |plan |plans '], ['ініціатива', 'Ініціатива', 'ініціатив|initiative'], ['допомога', 'Допомога', 'допомог|aid |assistance'], ['підтримка', 'Підтримка', 'підтримк|support '], ['тиск', 'Тиск', 'тиск(?:у|ом)? |pressure'],
  ['перемога', 'Перемога', 'перемог|переміг|victory|win over|beats? '], ['поразка', 'Поразка', 'поразк|програ(?:в|ла|ли) |defeat|loses? '], ['контракт', 'Контракт', 'контракт|contract'], ['документ', 'Документи', 'документ|document'], ['файли епштейна', 'Справа Епштейна', 'епштейн|epstein'],
  ['аеропорт', 'Аеропорт', 'аеропорт|airport'], ['порт', 'Порт', 'порт(?:у|и|ів|ом|ах|ов\\S*) |port |ports '], ['міст', 'Міст', 'мост(?:у|а|и|ом|ів) |bridge'], ['різдво', 'Різдво', 'різдв|christmas'], ['новий рік', 'Новий рік', 'новорічн|новий рік|нов(?:ого|ому|им) ро(?:ку|ці|ком)|new year'],
]);

/** Сфера за рубрикою джерела — лише коли текст її не виказує */
const RUBRICS: [RegExp, string][] = [
  [/ (?:війна|war|обстріли|фронт) /u, 'Війна'], [/ (?:політи|politic|policy)/u, 'Політика'], [/ (?:економ|фінанс|бізнес|econom|business|financ)/u, 'Економіка'],
  [/ (?:спорт|sport)/u, 'Спорт'], [/ (?:культур|зірки|гламур|шоу|кіно|culture|entertainment|lifestyle|стиль)/u, 'Культура і стиль життя'], [/ (?:технол|наука|tech|science)/u, 'Технології'], [/ (?:суспільств|society|life|події|надзвичайн)/u, 'Суспільство'],
];

/** Надто загальні слова: нічого не кажуть про те, що об’єднує людей */
const VAGUE = new Set(`питання повідомлення значення завдання бачення посилання видання звання зображення враження посередництво ставлення походження джерело життя щастя
проведення припинення повернення формування урахування врахування завершення захоплення отримання використання створення забезпечення здійснення виконання
керівництво представництво почуття відчуття задоволення підтвердження порівняння оголошення прийняття відкриття закриття розуміння запитання висловлювання спілкування переконання
двостороння рішення століття інформація ситуація публікація редакція позиція функція версія особливість кількість можливість більшість меншість діяльність тривалість якість вартість реальність
подробиця станція документ момент аргумент елемент фрагмент інструмент зростання хвилювання видалення продовження закінчення чергування вживання кохання бажання сторіччя
statement statements moment comment comments document documents question questions position section edition version occasion situation information intention attention decision decisions mention mentions
instance distance difference community reality ability activity possibility opportunity government presidency administration organization organisation department entertainment
million billion station division association foundation performance experience audience sentence evidence conference appearance chance advance finance announcement assistance insurance`.split(/\s+/));

/** Віддієслівні й абстрактні іменники мають сталі суфікси, тож їх видно без словника; повертаємо називний відмінок. */
const SUFFIXES: [RegExp, string][] = [
  [/^(.{3,}ц)(?:ія|ії|ію|ією|іям|іями|іях|ій)$/u, '$1ія'], [/^(.{3,}[сз])(?:ія|ії|ію|ією|іями|іях)$/u, '$1ія'],
  [/^(.{4,}нн)(?:я|ю|ям|ями|ях)$/u, '$1я'], [/^(.{3,}тт)(?:я|ю|ям|ями|ях)$/u, '$1я'],
  [/^(.{3,}ств|.{3,}цтв)(?:о|а|у|ом|і|ами|ах)$/u, '$1о'], [/^(.{4,})(?:ість|ості|істю)$/u, '$1ість'],
  [/^(.{3,}ізм)(?:у|ом|і|ові)?$/u, '$1'], [/^(.{3,}(?:т|д)ур)(?:а|и|у|ою|і)$/u, '$1а'], [/^(.{4,}мент)(?:и|у|ом|а|ів|ами|ах|і)?$/u, '$1'],
  [/^([a-z]{3,}(?:tion|sion|ment|ship|ism|ance|ence|acy))s?$/, '$1'],
];

/** Іменник за суфіксом у називному відмінку або null. */
export function suffixNoun(lw: string): string | null {
  if (lw.length < 7) return null;
  for (const [re, to] of SUFFIXES) if (re.test(lw)) { const n = lw.replace(re, to); return VAGUE.has(n) ? null : n; }
  return null;
}

const WORD = /\p{L}+(?:['’ʼ`]\p{L}+)*/gu;
/** «Гра престолів» посеред речення — назва; фраза в лапках із малої літери чи довша за чотири слова — цитата */
const QUOTED = /(\p{L}+) [«"“„](\p{Lu}[^«»"“”„.!?:]{1,40})[»"”“]/gu;
const ORG_WORD = /^(?:компані|корпораці|концерн|холдинг|груп|банк|фонд|парті|організаці|асоціаці|завод|агентств|підприємств|фірм|тов$|ват$|прат$|ат$|дп$|бригад|полк|батальйон|фракці|об.єднан|видавництв|мереж|платформ|стартап|виробник)/iu;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface TopicOptions {
  /** Рубрики джерела */
  categories?: string[];
  lang?: string;
  /** Імена персон: їхні слова — не теми («Музичук» — не музика) */
  people?: string[];
  /** Назви команд: у лапках вони вже вершини, а не теми */
  teams?: string[];
}

const basesOf = (names: string[]) => new Set(names.flatMap(n => plainText(n).trim().split(' ').flatMap(wordBases)));
const isOneOf = (w: string, bases: ReadonlySet<string>) => wordBases(w).some(b => bases.has(b));

const TOPICS_MAX = 14;
const WEIGHT: Record<TopicKind, number> = { event: 6, activity: 5, noun: 3, org: 3.2, place: 1.5, country: 1 };
const IN_TITLE = 2.5;

interface Context { english: boolean; /** Чи шукати назви в лапках: правила під українську, російську й англійську */ quotes: boolean; people: ReadonlySet<string>; teams: ReadonlySet<string> }

function find(raw: string, { english, quotes, people, teams }: Context): Topic[] {
  // імена замінюємо нейтральним словом, а не вилучаємо: інакше сусідні слова склалися б у чужий зворот
  const text = raw.normalize('NFC').replace(WORD, w => (/^\p{Lu}/u.test(w) && isOneOf(w.toLowerCase().replace(/[’ʼ`]/g, "'"), people) ? 'Хтось' : w));
  const plain = plainText(text);
  const has = (e: Entry) => !!e.re?.test(plain) || !!e.caps?.test(text);
  const strip = ({ id, name, kind }: Entry): Topic => ({ id, name, kind });
  const activities = ACTIVITIES.filter(has).map(strip);
  const exactSport = activities.some(a => SPORTS.has(a.id));
  // спортивну подію точніше називає вид спорту, а «Удар або атака» зайва поруч із ракетним ударом
  const found = eventMentions(text).filter(e => e.id !== 'sport');
  const events = found.filter(e => e.id !== 'strike' || !found.some(x => x.id === 'drone-attack' || x.id === 'missile-strike'));
  const swap = events.some(e => e.id === 'prisoner-swap');
  const out: Topic[] = [
    ...events.map((e): Topic => ({ id: `event:${e.id}`, name: e.name, kind: 'event' })),
    ...activities.filter(a => !(exactSport && a.id === 'activity:sport') && !(swap && a.id === 'activity:prisoners')),
    ...ORGS.filter(has).map(strip),
  ];
  const nouns = NOUNS.filter(has);
  out.push(...nouns.map(strip));
  const covered = [...nouns, ...ACTIVITIES.filter(has), ...ORGS.filter(has), ...countries];
  for (const [w] of text.matchAll(WORD)) {
    const lw = w.toLowerCase();
    // англійські суфікси є і в інших мовах латинкою, де це вже не ті слова
    const noun = !english && /^[a-z]/.test(lw) ? null : suffixNoun(lw);
    // «election» уже враховано як «Вибори»
    if (noun && !covered.some(e => e.re?.test(` ${lw} `))) out.push({ id: `noun:${noun}`, name: capital(noun), kind: 'noun' });
  }
  // після словникових іменників: у лапках буває й цитата, а не назва
  if (quotes) for (const [, before, quoted] of text.matchAll(QUOTED)) {
    const name = quoted.trim().replace(/[,;]$/, '');
    const words = plainText(name).trim().split(' ');
    if (words.length > 4 || words.every(w => w === 'хтось' || isOneOf(w, teams)) || out.some(t => t.name.toLowerCase() === name.toLowerCase())) continue;
    const kind = ORG_WORD.test(before) ? 'org' : 'noun';
    out.push({ id: `${kind}:«${words.join(' ')}»`, name: `«${name}»`, kind });
  }
  out.push(...countries.filter(c => c.re.test(plain) || (c.id === 'us' && /(?<![\p{L}\p{N}])USA?(?![\p{L}\p{N}])/u.test(text))).map((c): Topic => ({ id: `country:${c.id}`, name: c.name, kind: 'country' })));
  out.push(...extractLocations(text).filter(id => !COUNTRY_PLACES.has(id)).map((id): Topic => ({ id: `place:${id}`, name: placeById[id].name, kind: 'place' })));
  return out;
}

/** Теми допису, головна — перша: подія й сфера вагоміші за іменники, країни й місця, а заголовок — за опис. */
export function topicMentions(title: string, summary: string, { categories = [], lang = 'uk', people = [], teams = [] }: TopicOptions = {}): Topic[] {
  const context: Context = { english: lang === 'en', quotes: ['uk', 'ru', 'en'].includes(lang), people: basesOf(people), teams: basesOf(teams) };
  const inTitle = new Set(find(title, context).map(t => t.id));
  const names = new Set<string>();
  const out = find(`${title}. ${summary}`, context)
    // «Вибори» як подія і як іменник, «Розслідування» як сфера і як іменник — одна тема
    .filter(t => { const k = t.name.toLowerCase(); return !names.has(k) && !!names.add(k); })
    .map((t, i) => ({ t, i, w: WEIGHT[t.kind] + (inTitle.has(t.id) ? IN_TITLE : 0) }))
    .sort((a, b) => b.w - a.w || a.i - b.i)
    .map(x => x.t);
  if (!out.some(t => t.kind === 'event' || t.kind === 'activity')) {
    const rubric = plainText(categories.join(' '));
    const name = RUBRICS.find(([re]) => re.test(rubric))?.[1];
    if (name && !names.has(name.toLowerCase())) out.unshift({ id: `activity:${name.toLowerCase()}`, name, kind: 'activity' });
  }
  return out.slice(0, TOPICS_MAX);
}
