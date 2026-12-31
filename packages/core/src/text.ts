// Примітивна обробка тексту для MVP. На етапі 2 її замінять ембединги з Python-сервісу.
const STOP = new Set(`
і й та а але або що як це цей ця ці той те ті на в у з зі із до від по за під над про для при через після між
не ні так вже ще також бо коли де хто чи його її їх він вона вони ми ви я був була було були буде будуть є
року році роки сьогодні вчора заявив заявила повідомляє повідомив новини новина
и во с со к ко от о об после нет уже еще также что как это
the a an and or but of to in on at for from by with about as is are was were be been it its this that these
those he she they we you i his her their our has have had will would said says new news after over into
`.split(/\s+/).filter(Boolean));

/** Грубий «стемінг»: обрізаємо закінчення, щоб «Києві/Києва», «дрони/дронів» збігалися. */
export function stem(w: string): string {
  if (/^\d+$/.test(w) || w.length <= 4) return w;
  return w.slice(0, w.length <= 6 ? 4 : 5);
}

export function tokens(s: string): string[] {
  return (s.toLowerCase().normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(w => w.length > 2 && !STOP.has(w))
    .map(stem);
}

/** Текст як « слово слово … » у нижньому регістрі: пробіл у шаблоні — межа слова, апостроф завжди ' */
export function plainText(s: string): string {
  const words = s.normalize('NFC').toLowerCase().replace(/[’ʼ`]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];
  return ` ${words.join(' ')} `;
}

/** Слова тексту, що потрапляють у схожість: основа → як слово вперше написано в тексті і скільки разів трапилось. */
function termForms(s: string): Map<string, { word: string; count: number }> {
  const out = new Map<string, { word: string; count: number }>();
  for (const w of s.normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? []) {
    const lw = w.toLowerCase();
    if (lw.length <= 2 || STOP.has(lw)) continue;
    const t = stem(lw);
    const cur = out.get(t);
    if (cur) cur.count++; else out.set(t, { word: w, count: 1 });
  }
  return out;
}

export interface SharedTerm {
  /** Основа слова, як її порівнює схожість */
  stem: string;
  /** Форма в першому пості */
  word: string;
  /** Форма в другому пості */
  other: string;
}

/**
 * Спільні слова двох постів, за якими рахується їхня схожість (ті самі основи, що й у tokens).
 * Першими — слова, що є в обох заголовках (заголовок важить удвічі більше), далі — частіші.
 */
export function sharedTerms(a: { title: string; summary: string }, b: { title: string; summary: string }, limit = Infinity): SharedTerm[] {
  const weight = (p: { title: string; summary: string }) => {
    const title = termForms(p.title), all = termForms(`${p.title} ${p.summary}`);
    return new Map([...all].map(([t, f]) => [t, { word: f.word, w: f.count + (title.get(t)?.count ?? 0) }]));
  };
  const wa = weight(a), wb = weight(b);
  return [...wa]
    .filter(([t]) => wb.has(t))
    .map(([t, f], i) => ({ stem: t, word: f.word, other: wb.get(t)!.word, w: f.w * wb.get(t)!.w, i }))
    .sort((x, y) => y.w - x.w || x.i - y.i)
    .slice(0, limit)
    .map(({ stem, word, other }) => ({ stem, word, other }));
}

export function numbers(s: string): Set<string> {
  return new Set((s.match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => n.replace(',', '.')));
}

const NAMED = { laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bdquo: '„' };
/** Символ за кодом; некоректний код — пробіл (а не виняток посеред розбору стрічки). */
const codePoint = (n: number) => (Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');

export function stripHtml(s: string): string {
  return s
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => codePoint(Number(n)))
    // шістнадцяткові сутності: деякі стрічки (НВ) кодують так увесь текст — інакше всі їхні пости «схожі»
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => codePoint(parseInt(h, 16)))
    .replace(/&(laquo|raquo|mdash|ndash|hellip|lsquo|rsquo|ldquo|rdquo|bdquo);/g, (_, name: keyof typeof NAMED) => NAMED[name])
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Вгадує мову за абеткою, якщо стрічка її не вказує. */
export function guessLang(s: string, fallback: string): string {
  const cyr = (s.match(/[Ѐ-ӿ]/g) ?? []).length;
  const lat = (s.match(/[A-Za-z]/g) ?? []).length;
  if (cyr > lat) return /[іїєґ]/i.test(s) ? 'uk' : fallback === 'uk' ? 'uk' : 'ru';
  // латинка: мова стрічки (німецька, польська…); для української чи російської стрічки — англійська
  if (lat > 0) return fallback === 'uk' || fallback === 'ru' ? 'en' : fallback;
  return fallback;
}
