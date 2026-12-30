import type { Mention } from './groups';

// Персони, згадані в тексті. Без NER (етап 2), двома способами:
// 1) довідник відомих осіб — досить самого прізвища («Зеленський», «Trump»), українською й англійською;
// 2) будь-хто, кого названо на ім’я і прізвище: слово зі списку імен + наступне слово з великої літери.

interface Known {
  id: string;
  name: string;
  /** Прізвище в усіх відмінках (слово в нижньому регістрі цілком) */
  re: RegExp;
  /** Основи імен, з якими це та сама особа: «Меланія Трамп» — не Дональд Трамп */
  firsts: string[];
}

const NOUN = '(?:а|у|ові|еві|ом|ем|і|е)?';
const ADJ = '(?:ий|ого|ому|им|ім)';
const person = (id: string, name: string, surname: string, firsts: string): Known =>
  ({ id, name, re: new RegExp(`^(?:${surname})$`, 'u'), firsts: firsts.split(' ') });

const known: Known[] = [
  person('zelensky', 'Володимир Зеленський', `зеленськ${ADJ}|zelensk(?:y|yy|iy|yi)`, 'володимир volodymyr'),
  person('syrskyi', 'Олександр Сирський', `сирськ${ADJ}|syrsk(?:y|yi|yy|iy)`, 'олександр oleksandr'),
  person('zaluzhnyi', 'Валерій Залужний', `залужн${ADJ}|zaluzhn(?:y|yi|yy)`, 'валері valer valerii'),
  person('budanov', 'Кирило Буданов', 'буданов(?:а|у|ові|им|і)?|budanov', 'кирил kyrylo'),
  person('yermak', 'Андрій Єрмак', `єрмак${NOUN}|yermak`, 'андрі andriy andrii'),
  person('sybiha', 'Андрій Сибіга', 'сибі(?:га|ги|зі|гу|гою)|sybiha', 'андрі andriy andrii'),
  person('svyrydenko', 'Юлія Свириденко', 'свириденко|svyrydenko', 'юлі yulia yuliia'),
  person('shmyhal', 'Денис Шмигаль', 'шмигал(?:ь|я|ю|ем|еві|і)|shmyhal', 'денис denys'),
  person('umerov', 'Рустем Умєров', 'умєров(?:а|у|ові|им|і)?|umerov', 'рустем rustem'),
  person('klychko', 'Віталій Кличко', 'клич(?:ко|ка|ку|ком|кові)|klitschko|klychko', 'віталі vitali vitaliy vitalii'),
  person('poroshenko', 'Петро Порошенко', 'порошен(?:ко|ка|ку|ком|кові)|poroshenko', 'петр petro'),
  person('tymoshenko', 'Юлія Тимошенко', 'тимошенко|tymoshenko', 'юлі yulia yuliia'),
  person('stefanchuk', 'Руслан Стефанчук', `стефанчук${NOUN}|stefanchuk`, 'руслан ruslan'),
  person('arakhamia', 'Давид Арахамія', 'арахамі(?:я|ї|ю|єю)|arakhamia', 'давид davyd david'),
  person('putin', 'Володимир Путін', `путін(?:а|у|ові|им|і)?|putin`, 'володимир владімір vladimir'),
  person('lavrov', 'Сергій Лавров', 'лавров(?:а|у|ові|им|і)?|lavrov', 'сергі sergei sergey'),
  person('peskov', 'Дмитро Пєсков', 'п[єе]сков(?:а|у|ові|им|і)?|peskov', 'дмитр dmitry'),
  person('medvedev', 'Дмитро Медведєв', 'медведєв(?:а|у|ові|им|і)?|medvedev', 'дмитр dmitry'),
  person('lukashenko', 'Олександр Лукашенко', 'лукашен(?:ко|ка|ку|ком|кові)|lukashenk[oa]', 'олександр alexander aleksandr'),
  person('trump', 'Дональд Трамп', `трамп${NOUN}|trump`, 'дональд donald'),
  person('vance', 'Джей Ді Венс', `венс${NOUN}|vance`, 'jd'),
  person('rubio', 'Марко Рубіо', 'рубіо|rubio', 'марк marco'),
  person('hegseth', 'Піт Гегсет', `[гх]егсет${NOUN}|hegseth`, 'піт pete'),
  person('witkoff', 'Стів Віткофф', `в[іи]ткофф?${NOUN}|witkoff`, 'стів steve'),
  person('kushner', 'Джаред Кушнер', `кушнер${NOUN}|kushner`, 'джаред jared'),
  person('biden', 'Джо Байден', `байден${NOUN}|biden`, 'джо joe'),
  person('musk', 'Ілон Маск', 'маск(?:а|у|ові|ом)?|musk', 'ілон elon'),
  person('macron', 'Емманюель Макрон', `макрон${NOUN}|macron`, 'емманюел еммануел emmanuel'),
  person('merz', 'Фрідріх Мерц', `мерц${NOUN}|merz`, 'фрідріх friedrich'),
  person('starmer', 'Кір Стармер', `стармер${NOUN}|starmer`, 'кір keir'),
  person('meloni', 'Джорджа Мелоні', 'мелоні|meloni', 'джордж giorgia'),
  person('tusk', 'Дональд Туск', `туск${NOUN}|tusk`, 'дональд donald'),
  person('nawrocki', 'Кароль Навроцький', `навроцьк${ADJ}|nawrocki`, 'карол karol'),
  person('sikorski', 'Радослав Сікорський', `сікорськ${ADJ}|sikorski`, 'радослав radosław radoslaw'),
  person('stubb', 'Александр Стубб', `стубб?${NOUN}|stubb`, 'александр олександр alexander'),
  person('orban', 'Віктор Орбан', `орбан${NOUN}|orb[aá]n`, 'віктор viktor victor'),
  person('fico', 'Роберт Фіцо', 'фіцо|fico', 'роберт robert'),
  person('leyen', 'Урсула фон дер Ляєн', 'ляєн|leyen', 'урсул ursula'),
  person('kallas', 'Кая Каллас', 'каллас|kallas', 'ка kaja'),
  person('costa', 'Антоніу Кошта', 'кошт(?:а|и|і|у|ою)|costa', 'антоніу antónio antonio'),
  person('rutte', 'Марк Рютте', 'рютте|rutte', 'марк mark'),
  person('erdogan', 'Реджеп Тайїп Ердоган', `ердо[гґ]ан${NOUN}|erdo[gğ]an`, 'реджеп тайїп recep tayyip'),
  person('netanyahu', 'Біньямін Нетаньягу', 'нетан[ь]?я[гх]у|netanyahu', 'біньямін беньямін benjamin'),
  person('khamenei', 'Алі Хаменеї', 'хаменеї|khamenei', 'алі ali'),
  person('xi', 'Сі Цзіньпін', `цзіньпін${NOUN}|jinping`, 'сі xi'),
  person('modi', 'Нарендра Моді', 'моді|modi', 'нарендр narendra'),
  person('guterres', 'Антоніу Гутерріш', `гутерр?[іе]ш${NOUN}|guterres`, 'антоніу antónio antonio'),
  person('navalnaya', 'Юлія Навальна', 'навальн(?:а|ої|ій|у|ою)|navaln(?:aya|a)', 'юлі yulia'),
];
/** Прізвища, що збігаються зі звичайними словами («Кошти», «Costa Rica»): лише разом з ім’ям */
const NEEDS_FIRST = new Set(['costa']);
/** Те саме для окремих форм: «Маска» на початку речення */
const AMBIGUOUS = /^маск[ау]$/u;

/** Особи, яких пишуть кількома словами */
const phrases: { id: string; name: string; re: RegExp }[] = [
  { id: 'kim', name: 'Кім Чен Ин', re: /Кім(?:а|у|ом)? Чен[ -][ИІиі]н|Kim Jong[ -][Uu]n/u },
  { id: 'pope-leo', name: 'Папа Лев XIV', re: /Пап(?:а|и|і|у|ою) (?:Римськ\p{L}+ )?Лев|Лев(?:а|у|ом)? XIV|Pope Leo/u },
  { id: 'vance', name: 'Джей Ді Венс', re: /JD Vance|J\.\s?D\. Vance/u },
];

// Імена, що однозначно є іменами: без «Jordan», «Paris», «Georgia», «Віра», «Надія», «Слава», «Любов» тощо
const FIRST_NAMES = `
Адам Альона Анатолій Анастасія Андрій Анна Антон Аліна Артем Арсен Арсеній Богдан Борис Вадим Валентин Валерій Василь Вероніка
Виталій Віктор Вікторія Віталій Владислав Володимир В’ячеслав Галина Геннадій Георгій Гліб Григорій Давид Данило Дарія Дарина Денис
Дмитро Едуард Євген Євгенія Єгор Іван Ігор Ілля Інна Ірина Катерина Кирило Костянтин Ксенія Лариса Леонід Леся Людмила Максим
Марина Марія Марта Марко Мирослав Микита Микола Михайло Назар Наталія Наталя Нікіта Оксана Олег Олександр Олексій Олена Олеся Ольга Остап
Павло Петро Роман Ростислав Руслан Рустем Святослав Сергій Світлана Соломія Софія Станіслав Степан Тарас Тетяна Тимофій Тимур Федір Юлія Юрій
Яна Ярослав Яків
Дональд Джо Джозеф Джон Джеймс Джордж Джефф Білл Барак Стів Стівен Марк Майк Майкл Пітер Піт Річард Роберт Томас Том Девід Деніел Метт Скотт
Кіт Крістофер Меланія Іванка Гілларі Камала Ілон Джаред Емманюель Еммануель Олаф Фрідріх Борис Кір Ріші Урсула Кая Анналена Дональд Анджей Кароль
Радослав Віктор Петер Роберт Александр Алєксандр Владімір Рамзан Біньямін Беньямін Реджеп Нікол Ільхам Касим Башар Ніколас Хав’єр
Donald Joe Joseph John James George Jeff Bill Barack Steve Steven Stephen Mark Marco Mike Michael Peter Pete Richard Robert Thomas Tom David Daniel Matt
Scott Keith Christopher Chris Melania Ivanka Hillary Kamala Elon Jared Emmanuel Olaf Friedrich Boris Keir Rishi Ursula Kaja Annalena Andrzej Karol Viktor
Victor Alexander Vladimir Volodymyr Oleksandr Dmytro Dmitry Sergei Sergey Serhiy Andriy Andrii Yulia Yuliia Olena Iryna Kyrylo Rustem Denys Petro Vitali
Vitaliy Benjamin Recep Nikol Ilham Bashar Nicolas Javier Narendra William Harry Andrew Edward Charles Elizabeth Sarah Karoline Pam Kristi Susie Lindsey
Anthony Antony Paul Kevin Brian Jennifer Jessica Laura Rachel Emily Maria Anna Pedro Luiz Ahmed Mohammed Muhammad Mohammad Abdul Hassan Hussein Ali Ibrahim Yoav
Itamar Giorgia Alexei Alexey Ruslan Valerii António Antonio
`.split(/\s+/).filter(Boolean);

const apostrophe = (s: string) => s.replace(/[’ʼ`]/g, "'");
const lowerOf = (s: string) => apostrophe(s.normalize('NFC')).toLowerCase();
/** Основа імені: «Андрій», «Андрія», «Андрієм» → «андрі»; англійські імена не змінюються */
const firstBase = (name: string) => (/[а-яіїєґ]/.test(name) ? name.replace(/[аяоьй]$/u, '') : name);
/** Основа → ім’я в називному відмінку (з великої літери) */
const firstNames = new Map<string, string>();
for (const n of FIRST_NAMES) if (!firstNames.has(firstBase(lowerOf(n)))) firstNames.set(firstBase(lowerOf(n)), n);
const FIRST_END = /^(?:а|я|о|ь|й|и|і|ї|у|ю|е|ом|ем|єм|ою|ею|єю|ові|еві|єві)$/u;

/** Основа імені за словом у будь-якому відмінку або null, якщо це не ім’я. */
function matchFirst(lw: string): string | null {
  if (firstNames.has(lw)) return lw;
  if (!/[а-яіїєґ]/.test(lw)) return null;
  for (let cut = 1; cut <= 3 && lw.length - cut >= 2; cut++) {
    if (FIRST_END.test(lw.slice(-cut)) && firstNames.has(lw.slice(0, -cut))) return lw.slice(0, -cut);
  }
  // Ольга → Ользі
  return lw === 'ользі' ? 'ольг' : null;
}

const SURNAME_END = /(?:ові|еві|єві|ого|ому|им|ий|ій|ої|ою|ею|єю|ом|ем|єм|а|я|у|ю|и|і|ї|й|о|ь|е)$/u;
const surnameBase = (lw: string) => {
  if (!/[а-яіїєґ]/.test(lw)) return lw;
  const base = lw.replace(SURNAME_END, '');
  return base.length >= 3 ? base : lw;
};

/** Чоловічі імена на -а/-я */
const MALE_A = /^(?:микола|микита|нікіта|ілля)$/u;
/** Кінець прізвища без закінчення, яке можна вимовити: «Литвин», «Бонд», але не «Орл» чи «Кравц» */
const WHOLE = /(?:[аеєиіїоуюя][бвгґджзклмнпрстфхцчшщ]|нд|нт|нс|нг|рт|рд|рг|рк|рн|рс|рц|рш|ст|льд|льт|льс|лл|сс|тт|нн|бб|фф)$/u;

/**
 * Прізвище в називному відмінку, якщо його однозначно видно із закінчення («Литвина» → «Литвин», «Аліни Блажкевич» — як є);
 * null — невідомо. Ім’я перед ним стоїть у непрямому відмінку, тож закінчення прізвища — теж непряме.
 */
function surnameNominative(surname: string, male: boolean): string | null {
  // «Коваленка», «Косенком» → «-енко»; жіночі на -ко не змінюються
  if (/(?:ен|єн)(?:ка|ку|ком|кові)$/u.test(surname)) return male ? surname.replace(/(?:а|у|ом|ові)$/u, 'о') : null;
  if (/(?:ськ|цьк|зьк)(?:ого|ому|им)$/u.test(surname)) return surname.replace(/(?:ого|ому|им)$/u, 'ий');
  if (/(?:ськ|цьк|зьк)(?:ої|ій|у|ою)$/u.test(surname)) return surname.replace(/(?:ої|ій|у|ою)$/u, 'а');
  // «Колодькою», «Хмарою» → «-а» в обох родів
  if (/[бвгґджзклмнпрстфхцчшщь]ою$/u.test(surname)) return surname.replace(/ою$/u, 'а');
  if (!male && /(?:[оеє]в|[иії]н)(?:ої|ій|у)$/u.test(surname)) return surname.replace(/(?:ої|ій|у)$/u, 'а');
  // «Ірину Мудру», «Мудрої» → «Мудра»
  if (!male && /(?:[бвгґджзклмнпрстфхцчшщ]у|ої)$/u.test(surname)) return surname.replace(/(?:у|ої)$/u, 'а');
  if (!male) return /(?:ко|[бвгґджзклмнпрстфхцчшщ])$/u.test(surname) ? surname : null;
  if (/[бвгґджзклмнпрстфхцчшщ]и$/u.test(surname)) return surname.replace(/и$/u, 'а');
  const base = surname.replace(/(?:ові|еві|ом|ем|а|у)$/u, '').replace(/([оеєиії][вн])им$/u, '$1');
  if (base === surname) return null;
  // приголосний перед «к»: «Овечком» → «Овечко», «Бойка» → «Бойко»
  if (/[бвгґджзлмнпрстфхцчшщйь]к$/u.test(base)) return `${base}о`;
  return base.length >= 3 && WHOLE.test(base) ? base : null;
}

/** Повне ім’я в називному відмінку, якщо закінчення прізвища однозначне («Андрія Коваленка» → «Андрій Коваленко»). */
function nominative(first: string, base: string, surname: string): { name: string; sure: boolean } {
  const canon = firstNames.get(base)!;
  if (lowerOf(first) === lowerOf(canon)) return { name: `${first} ${surname}`, sure: true };
  const male = MALE_A.test(lowerOf(canon)) || !/[аяь]$/u.test(canon);
  const found = surnameNominative(surname, male);
  if (!found) return { name: `${first} ${surname}`, sure: false };
  // «Олександри Коваленської»: основа та сама, що й у чоловічого імені
  return { name: `${male && /(?:ськ|цьк|зьк)а$/u.test(found) ? `${canon}а` : canon} ${found}`, sure: true };
}

const WORD = /\p{L}+(?:['’ʼ`]\p{L}+)*/gu;
/** Слово з великої літери після імені, що не є прізвищем */
const NOT_SURNAME = /^(?:the|and|or|of|in|on|at|to|for|with|says?|said|is|was|has|street|day|prize|і|й|та|в|у|на|із|з|про|за|до)$/u;

/** Чи стоїть ім’я в називному відмінку: з кількох записів тієї самої особи показуємо такий. */
export function isNominative(name: string): boolean {
  const m = personMentions(name)[0];
  return !m || (m.sure && m.name === name);
}

/** Персони, згадані в тексті, без повторів, у порядку появи. */
export function personMentions(s: string): Mention[] {
  const text = s.normalize('NFC');
  const out = new Map<string, Mention>();
  const add = (m: Mention) => { if (!out.has(m.id) || (m.sure && !out.get(m.id)!.sure)) out.set(m.id, m); };
  const addKnown = (k: { id: string; name: string }) => add({ id: k.id, name: k.name, sure: true });
  for (const p of phrases) if (p.re.test(text)) addKnown(p);

  const words = [...text.matchAll(WORD)].map(m => {
    // присвійне англійське ’s
    const raw = m[0].replace(/['’ʼ`]s$/u, '');
    return { raw, lw: lowerOf(raw), at: m.index, end: m.index + m[0].length, cap: /^\p{Lu}/u.test(raw) };
  });
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w.cap) continue;
    const next = words[i + 1];
    const base = matchFirst(w.lw);
    if (base && next?.cap && text.slice(w.end, next.at) === ' ' && next.raw.length > 2 && !NOT_SURNAME.test(next.lw)) {
      const k = known.find(k => k.re.test(next.lw) && k.firsts.includes(base));
      if (k) addKnown(k);
      else {
        // прізвище з дефісом: «Климпуш-Цинцадзе»
        const third = words[i + 2];
        const double = third?.cap && text.slice(next.end, third.at) === '-';
        const surname = double ? `${next.raw}-${third.raw}` : next.raw;
        add({ id: `${base}-${surnameBase(lowerOf(surname))}`, ...nominative(w.raw, base, surname) });
        if (double) i++;
      }
      i++;
      continue;
    }
    if (AMBIGUOUS.test(w.lw)) continue;
    const k = known.find(k => !NEEDS_FIRST.has(k.id) && k.re.test(w.lw));
    if (k) addKnown(k);
  }
  return [...out.values()];
}
