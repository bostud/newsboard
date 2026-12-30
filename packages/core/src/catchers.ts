import type { Mention } from './groups';
import type { Catcher, CatcherInput, Post } from './types';

// Персональні ловці: які дописи вибирає ловець і скільки в них збігів. Рахується в браузері, тож нові дописи
// лайв-стріму потрапляють у ловці одразу. Регулярних виразів від користувача немає навмисно: невдалий вираз
// заморозив би вкладку при кожному відкритті. Збіг за словами, час лінійний від довжини тексту.

/** Найбільша довжина умови і найбільший поріг згадувань */
export const CATCHER_QUERY_MAX = 200;
export const CATCHER_COUNT_MAX = 1000;

interface Word {
  /** Нижній регістр, апостроф — завжди ' */
  text: string;
  /** Можливі основи, перша — головна: «дронами» → «дрон»; «режим» → «реж» або «режим» */
  bases: string[];
  /** Місце в тексті, нормалізованому до NFC */
  at: number;
  end: number;
}
type WordTest = (w: Word) => boolean;

const WORD = /[\p{L}\p{N}]+(?:['’ʼ`][\p{L}\p{N}]+)*/gu;
const PATTERN_WORD = /[\p{L}\p{N}*]+(?:'[\p{L}\p{N}*]+)*/gu;
const lower = (s: string) => s.normalize('NFC').toLowerCase().replace(/[’ʼ`]/g, "'");

const ENDING = /(?:ами|ями|ими|іми|ьми|ові|еві|єві|ого|ому|их|іх|ах|ях|ам|ям|ом|ем|єм|им|ім|ий|ій|ей|ої|ою|ею|єю|ів|їв|а|я|у|ю|и|і|ї|й|о|ь|е|є|ы)$/u;
/** Чергування і/о та ї/є в назвах міст: «Київ» — «Києва», «Харків» — «Харкова» */
const CITY = /^(ки|льв|харк|черніг|микола)[іїоє]в(?:а|у|ом|ові|і)?$/u;

/** Слово без закінчення, щоб форми одного слова збігалися. Наближено: чергування в кінці основи — у wordBases. */
export function wordBase(lw: string): string {
  const city = CITY.exec(lw);
  if (city) return city[1] + (/[иа]$/u.test(city[1]) ? 'їв' : 'ів');
  if (/^[a-z']+$/.test(lw)) {
    const one = lw.replace(/'s$/, '');
    return one.length > 3 && one !== 'news' ? one.replace(/([^s])s$/, '$1') : one;
  }
  const cut = lw.replace(ENDING, '');
  if (cut.length < 3) return lw;
  // «станція», «станцій», «станцією» → «станц»
  return cut.length > 3 ? cut.replace(/[іїй]$/u, '') : cut;
}

/** «кому» — не форма слова «кома» чи назви «Комі», «тому» — не «том» */
const PRONOUN = /^[йкт]ому$/;
/** «ці», що не з «ка», і «зі», що не з «га»: «українці» — не «українка», «бійці» — не «бійка», «базі» — не «баг» */
const NO_SHIFT = /(?:[аеї]нці|земці|[нл]иці|^(?:бій|покуп|оборон|стіль)ці|^(?:ба|га|до|кри|релі|витя)зі)$/u;
/**
 * Друга можлива основа слова:
 * - «-им», «-ом», «-ах», «-ів», «-ові» — закінчення («дроном», «президентові») або кінець самої основи («режим», «страх», «військові»);
 * - чергування: «ринок» — «ринку», «атака» — «атаці», «допомога» — «допомозі»;
 * - англійське «-es»: «houses» — «house», а «crashes» — «crash», «companies» — «company».
 */
function secondBase(lw: string): string | null {
  if (/^[a-z]+ies$/.test(lw)) return `${lw.slice(0, -3)}y`;
  if (/^[a-z]+(?:ss|us|[xzo]|[cs]h)es$/.test(lw)) return wordBase(lw.slice(0, -2));
  if (/[мхв][иуі]?$/u.test(lw)) return PRONOUN.test(lw) ? null : lw.replace(/[иуі]$/u, '');
  if (/(?:ок|ці)$/u.test(lw)) return NO_SHIFT.test(lw) ? null : `${lw.slice(0, -2)}к`;
  if (/зі$/u.test(lw)) return NO_SHIFT.test(lw) ? null : `${lw.slice(0, -2)}г`;
  return null;
}

/** Усі можливі основи слова, перша — головна. Без словника не розрізнити, тож беремо обидві: слова збігаються, якщо є спільна. */
export function wordBases(lw: string): string[] {
  const base = wordBase(lw), second = secondBase(lw);
  return !second || second.length < 3 || second === base ? [base] : [base, second];
}

/** Слова в новинах повторюються, тож основи кожного рахуємо раз */
const known = new Map<string, string[]>();
const wordsOf = (s: string): Word[] => Array.from(s.normalize('NFC').matchAll(WORD), m => {
  const text = lower(m[0]);
  let bases = known.get(text);
  if (!bases) known.set(text, bases = wordBases(text));
  return { text, bases, at: m.index, end: m.index + m[0].length };
});

/** Слова заголовка й опису окремо: послідовність не може починатися в заголовку і закінчуватися в описі */
type Text = Pick<Post, 'title' | 'summary'>;
const parsed = new WeakMap<Text, Word[][]>();
function textWords(p: Text): Word[][] {
  let w = parsed.get(p);
  if (!w) parsed.set(p, w = [wordsOf(p.title), wordsOf(p.summary)]);
  return w;
}

/** «ракет*», «*дрон*»: шматки між «*» мають іти по порядку */
function glob(pattern: string): WordTest {
  const parts = pattern.split('*');
  if (parts.length === 1) return w => w.text === pattern;
  const first = parts[0], last = parts[parts.length - 1], middle = parts.slice(1, -1).filter(Boolean);
  return ({ text }) => {
    if (text.length < first.length + last.length || !text.startsWith(first) || !text.endsWith(last)) return false;
    let at = first.length;
    const end = text.length - last.length;
    for (const m of middle) {
      const i = text.indexOf(m, at);
      if (i < 0 || i + m.length > end) return false;
      at = i + m.length;
    }
    return true;
  };
}

type Query = Pick<CatcherInput, 'kind' | 'query'>;
/** Варіант умови: послідовність слів; rule — за чим збіг: основи слів або сам патерн */
interface Variant {
  rule: string;
  tests: WordTest[];
  /** Основи першого слова, якщо вони відомі: з них починається пошук */
  first?: string[];
}

/** Умова як варіанти; порожньо — шукати нічого. */
function compile({ kind, query }: Query): Variant[] {
  if (kind === 'pattern') {
    return query.split('|')
      .map(v => lower(v).match(PATTERN_WORD) ?? [])
      // варіант із самих «*» збігся б з будь-чим
      .filter(v => v.some(w => /[^*]/.test(w)))
      .map(v => ({ rule: v.join(' '), tests: v.map(glob) }));
  }
  const variants = kind === 'context' ? query.split(/[,;\n]/) : [query];
  return variants.map(wordsOf).filter(v => v.length > 0)
    .map(v => ({ first: v[0].bases, rule: v.map(w => w.bases[0]).join(' '), tests: v.map(({ bases }): WordTest => w => w.bases.some(b => bases.includes(b))) }));
}

/** Чи є в умові що шукати */
export const isCatcherQuery = (q: Query) => compile(q).length > 0;

/** Збіг у тексті (заголовку або описі), нормалізованому до NFC */
export interface Hit { at: number; end: number; rule: string }
export interface PostHits {
  title: Hit[];
  summary: Hit[];
  /** Форми, у яких умова трапилась у дописі: «дрони», «дронами»… */
  forms: string[];
}

const cut = (s: string, hits: Hit[]) => (hits.length ? hits.map(h => s.normalize('NFC').slice(h.at, h.end).toLowerCase()) : []);

/** Шукає збіги без перекриттів: у кожному місці — найдовший варіант. */
function makeFinder(q: Query): (p: Text) => PostHits {
  const variants = compile(q).sort((a, b) => b.tests.length - a.tests.length);
  const byFirst = variants.every(v => v.first !== undefined) ? new Map<string, Variant[]>() : null;
  if (byFirst) for (const v of variants) for (const b of v.first!) byFirst.set(b, [...(byFirst.get(b) ?? []), v]);
  const fits = (words: Word[], i: number, { tests }: Variant) => i + tests.length <= words.length && tests.every((test, k) => test(words[i + k]));
  const longestAt = (words: Word[], i: number) => {
    if (!byFirst) return variants.find(v => fits(words, i, v));
    let best: Variant | undefined;
    for (const b of words[i].bases) {
      const v = byFirst.get(b)?.find(x => fits(words, i, x));
      if (v && (!best || v.tests.length > best.tests.length)) best = v;
    }
    return best;
  };
  const find = (words: Word[]) => {
    const hits: Hit[] = [];
    for (let i = 0; i < words.length;) {
      const v = longestAt(words, i);
      if (v) hits.push({ at: words[i].at, end: words[i + v.tests.length - 1].end, rule: v.rule });
      i += v ? v.tests.length : 1;
    }
    return hits;
  };
  // текст допису не змінюється: новий допис лайв-стріму не перераховує решту
  const seen = new WeakMap<Text, PostHits>();
  return p => {
    let h = seen.get(p);
    if (!h) {
      const [title, summary] = textWords(p);
      const inTitle = find(title), inSummary = find(summary);
      seen.set(p, h = { title: inTitle, summary: inSummary, forms: [...cut(p.title, inTitle), ...cut(p.summary, inSummary)] });
    }
    return h;
  };
}

const finders = new Map<string, (p: Text) => PostHits>();
function finder(q: Query) {
  const key = `${q.kind}|${q.query}`;
  let f = finders.get(key);
  if (!f) {
    // чернетки умов під час набору не накопичуються
    if (finders.size >= 200) finders.clear();
    finders.set(key, f = makeFinder(q));
  }
  return f;
}

export const catcherHits = (q: Query, p: Text): PostHits => finder(q)(p);

export interface Catch<C extends CatcherInput = Catcher> {
  catcher: C;
  /** Вибрані дописи в порядку вхідного переліку */
  posts: Post[];
  /** Збігів у вибраних дописах */
  matches: number;
  /** Згадувань в усіх дописах, навіть якщо поріг не перевищено */
  mentions: number;
  /** Частка вибраних від усіх дописів, 0–1 */
  share: number;
  /** Форми, у яких умова трапилась за період, найчастіші першими */
  forms: string[];
}

/** Що спіймав ловець серед дописів періоду. */
export function catchPosts<C extends CatcherInput>(catcher: C, posts: Post[]): Catch<C> {
  const find = finder(catcher);
  const found: Post[] = [];
  const forms = new Map<string, number>();
  let mentions = 0;
  for (const p of posts) {
    const hits = find(p), n = hits.title.length + hits.summary.length;
    if (!n) continue;
    found.push(p);
    mentions += n;
    for (const f of hits.forms) forms.set(f, (forms.get(f) ?? 0) + 1);
  }
  // поріг — на всі дописи періоду разом: в одному короткому описі RSS слово рідко трапляється понад 3 рази
  const fired = mentions > (catcher.kind === 'context' ? catcher.minCount : 0);
  const caught = fired ? found : [];
  return {
    catcher, posts: caught, matches: fired ? mentions : 0, mentions, share: posts.length ? caught.length / posts.length : 0,
    forms: [...forms].sort((a, b) => b[1] - a[1]).map(([f]) => f),
  };
}

/** id допису → ловці, що його спіймали (вершини графа «допис → тема»). */
export function catcherMentions(catches: Catch[]): Map<string, Mention[]> {
  const out = new Map<string, Mention[]>();
  for (const { catcher, posts } of catches) {
    for (const p of posts) out.set(p.id, [...(out.get(p.id) ?? []), { id: catcher.id, name: catcher.name, sure: true }]);
  }
  return out;
}

/** Скільки форм передавати браузеру для підсвічування */
const FRAGMENTS_MAX = 12;

/**
 * Адреса сторінки, на якій браузер сам підсвітить ці слова (Text Fragments: перша поява кожного).
 * Якщо слів на сторінці немає або браузер цього не вміє, сторінка відкриється як звичайно.
 */
export function highlightUrl(url: string, phrases: string[]): string {
  const list = [...new Set(phrases)].slice(0, FRAGMENTS_MAX);
  if (!url || !list.length) return url;
  // дефіс у text= — службовий символ, encodeURIComponent його не кодує
  const text = list.map(p => `text=${encodeURIComponent(p).replace(/-/g, '%2D')}`).join('&');
  return `${url}${url.includes('#') ? '' : '#'}:~:${text}`;
}
