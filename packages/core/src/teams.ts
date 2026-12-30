import { countries } from './countries';
import type { Mention } from './groups';
import { plainText } from './text';

// Команди як учасники подій: у «Шахтар — Динамо» пов’язані саме команди, як у політичній новині — персони.
// Назви клубів збігаються зі звичайними словами й містами («Реал», «Карпати», «Ліверпуль»), тож шукаємо їх лише
// в спортивних текстах: 1) довідник клубів; 2) збірні країн; 3) пара «A — B» чи «A vs B», навіть якщо клубів немає в довіднику.

const SPORT = / (?:футбол|футзал|матч(?!ап)|чемпіонат|турнір|плей ?оф|півфінал|чвертьфінал|голкіпер|воротар|нападник|півзахисник|форвард|вінгер|тренер|бомбардир|вболівальник|уболівальник|суперник|нічи[яюєї]|забив|забит\S* м'яч|трансфер|апл |упл |нба |нхл |уєфа |фіфа |ліг[аиіу] (?:чемпіонів|європи|націй|конференцій)|кубк|кубок|збірн(?:а|ої|у|ій|ою) |баскетбол|хокей|волейбол|гандбол|football|soccer|premier league|champions league|europa league|la liga|serie a |bundesliga|ligue 1 |world cup|striker|midfielder|goalkeeper|winger|playoffs?|semi ?final|quarter ?final|nba |nfl |nhl |mlb |uefa |fifa |kick ?off|half ?time|touchdown|quarterback|derby )/u;

/** Чи йдеться про командний спорт */
export const isTeamSport = (plain: string) => SPORT.test(plain);

const clubs: [id: string, name: string, stems: string][] = [
  ['shakhtar', 'Шахтар', 'шахтар(?:я|ю|ем|ем|і)? |shakhtar'], ['dynamo-kyiv', 'Динамо Київ', 'динамо (?!м|тб|загр|бух)|dynamo kyiv'],
  ['dnipro-1', 'Дніпро-1', 'дніпро 1 '], ['zoria', 'Зоря', 'зор(?:я|і|ю|ею) |zorya'], ['metalist', 'Металіст', 'металіст(?!\\S*ка)|metalist'],
  ['karpaty', 'Карпати', 'карпат(?:и|ам|ами|ах)? |karpaty'], ['vorskla', 'Ворскла', 'ворскл|vorskla'], ['rukh', 'Рух', 'рух(?:у|ом)? львів|рух львів|rukh lviv'],
  ['polissya', 'Полісся', 'полісся |полісс(?:ю|ям|і) |polissya'], ['kryvbas', 'Кривбас', 'кривбас|kryvbas'], ['obolon', 'Оболонь', 'оболон|obolon'],
  ['veres', 'Верес', 'верес(?:а|у|ом)? |veres '], ['kolos', 'Колос', 'колос(?:а|у|ом)? |kolos '], ['lnz', 'ЛНЗ', 'лнз |lnz '], ['kudrivka', 'Кудрівка', 'кудрівк'],
  ['real-madrid', 'Реал Мадрид', 'реал(?:у|ом|а|і)? (?!сос)|real madrid'], ['barcelona', 'Барселона', 'барселон|barcelona|barca '],
  ['atletico', 'Атлетіко', 'атлетіко |atletico madrid|atlético'], ['girona', 'Жирона', 'жирон|girona'], ['sevilla', 'Севілья', 'севіль|sevilla'],
  ['valencia', 'Валенсія', 'валенсі|valencia '], ['villarreal', 'Вільярреал', "вільярр?еал|villarreal"], ['betis', 'Бетіс', 'бетіс|real betis'], ['athletic', 'Атлетик Більбао', 'атлетик\\S* (?:більбао)?|athletic (?:club|bilbao)'],
  ['man-city', 'Манчестер Сіті', 'манчестер\\S* сіті |ман сіті |manchester city|man city '], ['man-united', 'Манчестер Юнайтед', 'манчестер\\S* юнайтед|мю |manchester united|man (?:united|utd) '],
  ['liverpool', 'Ліверпуль', 'ліверпул|liverpool'], ['arsenal', 'Арсенал', 'арсенал|arsenal '], ['chelsea', 'Челсі', 'челсі |chelsea '],
  ['tottenham', 'Тоттенгем', 'тоттен[гх]ем|tottenham|spurs '], ['newcastle', 'Ньюкасл', 'ньюкасл|newcastle'], ['aston-villa', 'Астон Вілла', 'астон віл|aston villa'],
  ['everton', 'Евертон', 'евертон|everton'], ['brentford', 'Брентфорд', 'брентфорд|brentford'], ['brighton', 'Брайтон', 'брайтон|brighton'], ['bournemouth', 'Борнмут', 'борнмут|bournemouth'],
  ['fulham', 'Фулгем', 'фул[гх]ем|fulham'], ['west-ham', 'Вест Гем', 'вест [гх]ем|west ham'], ['crystal-palace', 'Крістал Пелас', 'кр[іи]стал пелас|crystal palace'],
  ['nottingham', 'Ноттінгем Форест', 'ноттін[гх]ем|nottingham forest'], ['leeds', 'Лідс', 'лідс(?:а|у|ом)? |leeds '], ['wolves', 'Вулвергемптон', 'вулвер[гх]емптон|wolverhampton'], ['birmingham', 'Бірмінгем', 'бірмін[гх]ем|birmingham city'],
  ['juventus', 'Ювентус', 'ювентус|juventus|juve '], ['inter', 'Інтер', 'інтер(?:а|у|ом)? (?!маямі)|inter milan'], ['milan', 'Мілан', 'мілан(?:а|у|ом)? |ac milan'],
  ['napoli', 'Наполі', 'наполі |napoli '], ['roma', 'Рома', 'ром(?:а|и|і|у|ою) |as roma'], ['lazio', 'Лаціо', 'лаціо |lazio '], ['atalanta', 'Аталанта', 'аталант|atalanta '],
  ['bayern', 'Баварія', 'баварі(?:я|ї|ю|єю) |bayern'], ['dortmund', 'Боруссія Дортмунд', 'дортмунд|dortmund'], ['leverkusen', 'Баєр Леверкузен', 'баєр|леверкузен|leverkusen'], ['leipzig', 'РБ Лейпциг', 'рб лейпциг|rb leipzig'],
  ['psg', 'ПСЖ', 'псж |psg |paris saint germain'], ['marseille', 'Марсель', 'марсел(?:ь|я|ю|ем) |marseille'], ['monaco', 'Монако', 'монако |as monaco'], ['lyon', 'Ліон', 'ліон(?:а|у|ом)? |lyon '],
  ['benfica', 'Бенфіка', 'бенфік|benfica'], ['porto', 'Порту', 'порту |fc porto'], ['sporting', 'Спортінг', 'спортінг|sporting (?:cp|lisbon)'],
  ['ajax', 'Аякс', 'аякс|ajax '], ['psv', 'ПСВ', 'псв |psv '], ['feyenoord', 'Феєнорд', 'фе[йє]є?норд|feyenoord'], ['celtic', 'Селтік', 'селтік|celtic '], ['rangers', 'Рейнджерс', 'рейнджерс|glasgow rangers'],
  ['galatasaray', 'Галатасарай', 'галатасара|galatasaray'], ['fenerbahce', 'Фенербахче', 'фенербахче|fenerbah'], ['besiktas', 'Бешикташ', 'бешикташ|besiktas|beşiktaş'],
  ['al-nassr', 'Аль-Наср', 'аль наср|al nassr'], ['al-hilal', 'Аль-Гіляль', 'аль [гх]іляль|al hilal'], ['al-wahda', 'Аль-Вахда', 'аль вахд|al wahda'], ['inter-miami', 'Інтер Маямі', 'інтер\\S* маямі |inter miami'],
  ['santos', 'Сантос', 'сантос(?:а|у|ом)? |santos fc'], ['flamengo', 'Фламенго', 'фламенго |flamengo'],
  ['lakers', 'Лос-Анджелес Лейкерс', 'лейкерс|lakers'], ['celtics', 'Бостон Селтікс', 'селтікс|celtics'], ['warriors', 'Голден Стейт Ворріорз', 'ворріорз|golden state'], ['bulls', 'Чикаго Буллз', 'буллз|chicago bulls'],
  ['mavericks', 'Даллас Маверікс', 'маверікс|mavericks|mavs '], ['knicks', 'Нью-Йорк Нікс', 'нью йорк нікс|knicks'], ['spurs-sa', 'Сан-Антоніо Сперс', 'сан антоніо|san antonio spurs'],
];
const CLUBS = clubs.map(([id, name, stems]) => ({ id: `team-${id}`, name, re: new RegExp(` (?:${stems})`, 'u') }));

const CAP = "[A-ZА-ЯІЇЄҐ][\\p{L}\\p{N}'’ʼ.&-]*";
const NAME = `(?:[«"“„](?<Q>[^«»"“”„]{2,40})[»"”“]|(?<P>${CAP}(?: ${CAP}){0,2}))`;
const pick = (n: string) => NAME.replace('<Q>', `<q${n}>`).replace('<P>', `<p${n}>`);
const SCORE = '\\d{1,3} ?[:–-] ?\\d{1,3}';
/** «A» — «B», A – B 2:1, A 2:1 B, A vs B, «A» проти «B» */
const PAIRS: { re: RegExp; quoted?: boolean }[] = [
  { re: new RegExp(`(?<![\\p{L}\\p{N}])${pick('A')} (?:vs?\\.?|проти) ${pick('B')}`, 'gu') },
  { re: new RegExp(`(?<![\\p{L}\\p{N}])${pick('A')} ?[–—-] ?${pick('B')}(?=[ ,.:–—-]*${SCORE})`, 'gu') },
  { re: new RegExp(`(?<![\\p{L}\\p{N}])${pick('A')} ${SCORE} ${pick('B')}`, 'gu') },
  { re: new RegExp(`(?<![\\p{L}\\p{N}])${pick('A')} ?[–—-] ?${pick('B')}`, 'gu'), quoted: true },
];
/** Слова з великої літери поруч із назвою, що до неї не належать: «Watch Aston Villa vs Liverpool LIVE» */
const NOT_NAME = /^(?:live|watch|how|where|what|when|why|the|prediction|preview|highlights|odds|report|score|матч|де|як|коли|онлайн|прогноз|відео|огляд|рахунок)$/iu;
/** Змагання, а не команда: «матч Чемпіоншипу проти Кардіффа», «чемпіонату ОАЕ проти Хатти» */
const LEAGUE = /^(?:чемпіоншип|чемпіонат|прем['’]єр|апл|упл|нба|нхл|nba|nfl|nhl|premier|league|serie|ліг|куб|cup|championship)/iu;
const AFTER_LEAGUE = /(?:чемпіонат|тур|ліг|куб|сезон|league|cup)\p{L}* $/iu;
const trimName = (raw: string) => {
  const words = raw.replace(/[.,:]+$/, '').split(' ');
  while (words.length && NOT_NAME.test(words[0])) words.shift();
  while (words.length && NOT_NAME.test(words[words.length - 1])) words.pop();
  return words.join(' ');
};

/** Збірна країни, згаданої в цій назві чи звороті */
const nationalTeam = (plain: string): Mention | null => {
  const c = countries.find(c => c.re.test(plain));
  return c ? { id: `team-nt-${c.id}`, name: `Збірна: ${c.name}`, sure: true } : null;
};

/** Команди, згадані в спортивному тексті, без повторів. taken — чи належить назва персоні: боксерів через «vs» теж пишуть. */
export function teamMentions(s: string, taken: (name: string) => boolean = () => false): Mention[] {
  const plain = plainText(s);
  if (!isTeamSport(plain)) return [];
  const out = new Map<string, Mention>();
  const add = (m: Mention | null) => { if (m && !out.has(m.id)) out.set(m.id, m); };
  for (const { re, ...m } of CLUBS) if (re.test(plain)) add({ ...m, sure: true });
  for (const m of plain.matchAll(/ (?:збірн(?:а|ої|у|ій|ою)(?: команд\S*)?|national team of) (\S+(?: \S+)?) /gu)) add(nationalTeam(` ${m[1]} `));
  for (const m of plain.matchAll(/ (\S+(?: \S+)?) national (?:football )?team /gu)) add(nationalTeam(` ${m[1]} `));

  const text = s.normalize('NFC');
  for (const { re, quoted } of PAIRS) {
    for (const { groups: g, index } of text.matchAll(re)) {
      if (quoted && !(g!.qA && g!.qB)) continue;
      const names = [g!.qA ?? trimName(g!.pA), g!.qB ?? trimName(g!.pB)];
      if (names.some(n => n.length < 2 || !/^[\p{Lu}\d]/u.test(n) || taken(n))) continue;
      const teams = names.filter((n, i) => !LEAGUE.test(n) && !(i === 0 && AFTER_LEAGUE.test(text.slice(0, index))));
      for (const name of teams) {
        const p = plainText(name);
        // клуб із довідника вже додано; країна в такій парі — її збірна
        if (CLUBS.some(c => c.re.test(p))) continue;
        add(nationalTeam(p) ?? { id: `team-${p.trim().replace(/ /g, '-')}`, name, sure: true });
      }
    }
  }
  return [...out.values()];
}
