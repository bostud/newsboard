import type { Mention } from './groups';

// Події, згадані в тексті: довідник типів подій з ключовими основами (українською й англійською).
// Порівнюємо з текстом « слово слово … » у нижньому регістрі, тож пробіл у шаблоні — межа слова.
// Кілька шаблонів — мають збігтися всі («дрон» + «атака», а не будь-яка згадка дрона).

const HIT = / (?:атак|удар|вдар|влуч|обстріл|обстрел|збит|збил|уламк|поціл|strikes? |struck |attack|hit |hits |shot down|downed|barrage|launch)/u;

const events: { id: string; name: string; all: RegExp[] }[] = [
  { id: 'drone-attack', name: 'Атака дронів', all: [/ (?:дрон|безпілотник|бпла |шахед|drone|uavs? |shahed)/u, HIT] },
  { id: 'missile-strike', name: 'Ракетний удар', all: [/ (?:ракет|балістик|missile|ballistic|іскандер|калібр(?:и|ів|ами) )/u, HIT] },
  { id: 'strike', name: 'Удар або атака', all: [/ (?:удар\S* (?:рф |росі|сша |по )|(?:російськ|масован|повітрян|ракетн)\S* (?:удар|атак)|атак\S* (?:рф |росі|сша )|атакува|вдарил|(?:us|russian|israeli|air|military) (?:air)?strikes? |airstrike|strikes? on |has attacked |have attacked )/u] },
  { id: 'shelling', name: 'Обстріл', all: [/ (?:обстріл|shelling|shelled |артобстріл)/u] },
  { id: 'front', name: 'Бої на фронті', all: [/ (?:бойов\S* зіткнен|штурм(?:и|ів|ують|ували|ові|ових) |на фронті |лінії фронту |на \S+ напрямку |frontline|front line )/u] },
  { id: 'explosion', name: 'Вибух', all: [/ (?:вибух(?!ов)|explosion|exploded |explodes |blasts? )/u] },
  { id: 'fire', name: 'Пожежа', all: [/ (?:пожеж|wildfire|bushfire|blaze |fire (?:kills|breaks|at|in|engulfs|destroys) )/u] },
  { id: 'blackout', name: 'Відключення електроенергії', all: [/ (?:знеструм|блекаут|blackout|power (?:outage|cut)|(?:відключен|без )\S*(?: \S+)? ?(?:світл|електр)|вимика\S* (?:світл|електр)|графік\S* (?:погодинн\S* )?відключен)/u] },
  { id: 'accident', name: 'Аварія', all: [/ (?:дтп |автотрощ|аварі(?:я|ї|ю|єю|й|ям|ях) |авіакатастроф|зіткнен\S* (?:поїзд|потяг|авто|суд|літак)|зійшов з рейок|plane crash|train crash|car crash|bus crash|crashed |crash |derail)/u] },
  { id: 'disaster', name: 'Стихійне лихо', all: [/ (?:землетрус|повін|повен[іе]|паводк|паводок|ураган|тайфун|цунамі|зсув\S* ґрунту|виверженн|earthquake|floods? |flooding |hurricane|typhoon|cyclone|tsunami|landslide|storms? )/u] },
  { id: 'negotiations', name: 'Переговори', all: [/ (?:переговор|перемовин|peace talks |talks |negotiat)/u] },
  { id: 'ceasefire', name: 'Перемир’я', all: [/ (?:перемир|припинен\S* вогню|ceasefire|cease fire|truce )/u] },
  { id: 'summit', name: 'Саміт', all: [/ (?:саміт|summit)/u] },
  { id: 'prisoner-swap', name: 'Обмін полоненими', all: [/ (?:обмін\S* (?:\S+ )?(?:військово)?полонен|prisoners? (?:swap|exchange)|(?:swap|exchange) of prisoners |prisoners of war )/u] },
  { id: 'sanctions', name: 'Санкції', all: [/ (?:санкці|sanction)/u] },
  { id: 'aid', name: 'Пакет допомоги', all: [/ (?:пакет\S* (?:\S+ )?(?:допомог|підтримк)|військов\S* допомог|aid package |military aid |aid trucks )/u] },
  { id: 'elections', name: 'Вибори', all: [/ (?:вибор(?:и|ів|ам|ах|ами) |виборч|референдум|elections? |electoral |referendum)/u] },
  { id: 'legislation', name: 'Ухвалення рішень і законів', all: [/ (?:законопроєкт|законопроект|(?:ухвал|прийня)\S+ (?:\S+ ){0,2}(?:закон|програм|бюджет|постанов)|(?:spending |new )?bill (?!clinton|gates)|legislation|lawmakers (?:pass|vote|approve))/u] },
  { id: 'appointments', name: 'Призначення і відставки', all: [/ (?:відставк|звільн\S+ з посад|подав\S* у відставку|призначи(?:в|ла|ли|ти) (?:\S+ ){0,4}(?:міністр|голов|керівник|посад|посл|командувач)|resign|appoint|sacked |ousted |steps down )/u] },
  { id: 'arrest', name: 'Затримання і підозри', all: [/ (?:затрима(?:ли|но|в|ла|нн\S*) |заарешт|арешт|підозр[уаи] |повідом\S+ про підозру|arrest|detained )/u] },
  { id: 'trial', name: 'Суд', all: [/ (?:суд(?:у|і|ом|ді|д[іюя])? |вирок|засуд(?:ив|или|жен\S*) до|court |trial |verdict |sentenced |jailed )/u] },
  { id: 'corruption', name: 'Корупційна справа', all: [/ (?:корупц|хабар|corruption |bribe)/u] },
  { id: 'protest', name: 'Протести', all: [/ (?:протест(?!ант)|мітинг|protest(?!ant)|riots? |demonstrators )/u] },
  { id: 'crime', name: 'Вбивство або стрілянина', all: [/ (?:вбивств|убивств|стрілян|теракт|замах |murder|shooting |gunman |gunmen |stabbing |assassinat|terror attack )/u] },
  { id: 'sport', name: 'Спортивна подія', all: [/ (?:чемпіонат|олімпі|матч(?:і|у|ем|ах|ів)? |турнір|ліг[аиі] чемпіонів|world cup |olympic|championship|tournament|premier league )/u] },
];

/** Події, згадані в тексті, у порядку довідника. */
export function eventMentions(s: string): Mention[] {
  const text = ` ${(s.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+(?:['’ʼ`][\p{L}\p{N}]+)*/gu) ?? []).join(' ')} `;
  return events.filter(e => e.all.every(re => re.test(text))).map(({ id, name }) => ({ id, name, sure: true }));
}
