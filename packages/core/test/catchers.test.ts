import { describe, expect, it } from 'vitest';
import { catcherHits, catcherMentions, catchPosts, highlightUrl, isCatcherQuery, wordBase, type Catcher, type CatcherKind, type Post } from '../src';

const text = (title: string, summary = '') => ({ title, summary });
const n = (kind: CatcherKind, query: string, title: string, summary = '') => {
  const h = catcherHits({ kind, query }, text(title, summary));
  return h.title.length + h.summary.length;
};
const post = (id: string, title: string, summary = '') => ({ id, title, summary, publishedAt: '2026-12-28T10:00:00.000Z' }) as Post;
const catcher = (c: Partial<Catcher>): Catcher => ({
  id: 'c1', dashboardId: 'd', createdAt: '', name: 'Ловець', kind: 'phrase', query: 'дрон', minCount: 0, color: '#e11d48', background: null, ...c,
});

describe('wordBase', () => {
  const same = (...forms: string[]) => expect(new Set(forms.map(wordBase)).size, forms.join(', ')).toBe(1);
  it('форми одного слова збігаються', () => {
    same('дрон', 'дрони', 'дронів', 'дронами', 'дрону');
    same('ракета', 'ракети', 'ракет', 'ракетою', 'ракетами');
    same('станція', 'станції', 'станцій', 'станцією', 'станціями');
    same('люди', 'людей', 'людям', 'людьми');
    same('київ', 'києва', 'києві', 'києвом');
    same('харків', 'харкова', 'харкові');
    same('зеленський', 'зеленського', 'зеленським');
    same('strike', 'strikes'); same('trump', "trump's");
  });
  it('різні слова — ні', () => {
    for (const [a, b] of [['ракета', 'ракетка'], ['міністр', 'міністерство'], ['іван', 'іванов'], ['new', 'news'], ['дні', 'дно']]) expect(wordBase(a)).not.toBe(wordBase(b));
  });
});

describe('умови ловців', () => {
  it('патерн: «*» — будь-які літери, «|» — або, без «*» — слово цілком', () => {
    expect(n('pattern', 'дрон*|БпЛА', 'Дрони й бпла над містом: дронова атака')).toBe(3);
    expect(n('pattern', 'дрон', 'Дрони над містом')).toBe(0);
    expect(n('pattern', '*дрон*', 'Безпілотні мікродрони')).toBe(1);
    expect(n('pattern', 'ракет* удар*', 'Ракетний удар по порту. Удар ракетою')).toBe(1);
    expect(n('pattern', 'об’єкт*', "Удар по об'єктах")).toBe(1);
    expect(n('pattern', 'а*б*а', 'абракадабра аба аа')).toBe(2);
    expect(n('pattern', 'F-16', 'Літаки F-16 прибули')).toBe(1);
  });
  it('послідовність слів: у цьому порядку, поруч, у будь-якій формі', () => {
    expect(n('phrase', 'ракетна атака', 'Наслідки ракетної атаки', 'Ракетну атаку відбито')).toBe(2);
    expect(n('phrase', 'ракетна атака', 'Атака ракетна')).toBe(0);
    expect(n('phrase', 'ракетна атака', 'Ракетна нічна атака')).toBe(0);
    // заголовок і опис — різні тексти
    expect(n('phrase', 'ракетна атака', 'Загроза ракетна', 'Атака триває')).toBe(0);
  });
  it('кінець основи, схожий на закінчення: «режим», «страх», «військові»', () => {
    for (const [query, ...forms] of [
      ['режим', 'режиму', 'режимі', 'режимом', 'режими', 'режимів'], ['режиму', 'режим', 'режими'], ['Єрусалим', 'Єрусалима', 'Єрусалимі'],
      ['Газпром', 'Газпрому', 'Газпромом'], ['страх', 'страху'], ['архів', 'архіву', 'архівами'], ['атом', 'атому'],
      ['голова', 'голові', 'головою'], ['мова', 'мові'], ['військовий', 'військові', 'військових', 'військовими'], ['дронова атака', 'дронові атаки'],
    ]) for (const f of forms) expect(n('phrase', query, f), `${query} → ${f}`).toBe(1);
    for (const [query, other] of [['режим', 'режисер'], ['голова', 'голий'], ['архів', 'архітектор'], ['дрон', 'дронова'], ['іван', 'іванов'], ['військо', 'військовий'], ['Комі', 'кому'], ['том', 'тому']]) {
      expect(n('phrase', query, other), `${query} → ${other}`).toBe(0);
    }
    // найдовший варіант перемагає, за якою б основою його не знайдено
    expect(n('context', 'режим, режим тиші', 'Режим тиші')).toBe(1);
  });
  it('чергування: -ок/-к, к/ц, г/з', () => {
    for (const [query, ...forms] of [
      ['ринок', 'ринку', 'ринком', 'ринки', 'ринків', 'ринках'], ['ринку', 'ринок'], ['жінка', 'жінок', 'жінці'], ['будинок', 'будинки'],
      ['ракетна атака', 'ракетній атаці'], ['енергетика', 'енергетиці'], ['безпека', 'безпеці'], ['ділянка', 'ділянці'],
      ['допомога', 'допомозі'], ['Ліга чемпіонів', 'Лізі чемпіонів'],
    ]) for (const f of forms) expect(n('phrase', query, f), `${query} → ${f}`).toBe(1);
    for (const [query, other] of [
      ['бійка', 'бійці'], ['покупка', 'покупці'], ['українка', 'українці'], ['танк', 'танці'], ['іноземка', 'іноземці'], ['столик', 'столиці'], ['керівник', 'керівниці'],
      ['баг', 'базі'], ['релігія', 'релізі'], ['Доха', 'досі'],
    ]) {
      expect(n('phrase', query, other), `${query} → ${other}`).toBe(0);
      expect(n('phrase', other, query), `${other} → ${query}`).toBe(0);
    }
  });
  it('англійська множина: -ies, -es', () => {
    for (const [query, ...forms] of [
      ['company', 'companies', "company's"], ['cities', 'city'], ['crash', 'crashes'], ['tax', 'taxes'], ['loss', 'losses'], ['virus', 'viruses'],
      ['movie', 'movies'], ['house', 'houses'], ['hero', 'heroes'], ['prime minister', 'prime ministers'],
    ]) for (const f of forms) expect(n('phrase', query, f), `${query} → ${f}`).toBe(1);
    for (const [query, other] of [['company', 'companion'], ['new', 'news'], ['us', 'uses'], ['city', 'cite'], ['los', 'loses']]) expect(n('phrase', query, other), `${query} → ${other}`).toBe(0);
  });
  it('м’який перенос у стрічках стоїть замість дефіса: ділить слова', () => {
    expect(n('phrase', 'міністр', 'Прем’єр\u00ADміністра')).toBe(1);
    expect(n('phrase', 'прем’єр-міністр', 'Прем’єр\u00ADміністра')).toBe(1);
  });
  it('контекст: будь-яке з перелічених через кому, без подвійного рахунку', () => {
    expect(n('context', 'дрон, шахед', 'Дрони і шахеди: ще один дрон')).toBe(3);
    expect(n('context', 'атака, атака дронів', 'Атака дронів на місто')).toBe(1);
  });
  it('спецсимволи регулярних виразів і довгі «*» безпечні', () => {
    expect(n('pattern', '(a+)+$', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!')).toBe(0);
    const started = performance.now();
    expect(n('pattern', 'a*'.repeat(100), `${'a'.repeat(90)}b`)).toBe(0);
    expect(performance.now() - started).toBeLessThan(100);
  });
  it('порожня умова', () => {
    for (const q of [' ', '***', '* | *', '|', '!?']) expect(isCatcherQuery({ kind: 'pattern', query: q }), q).toBe(false);
    expect(isCatcherQuery({ kind: 'context', query: ' , ' })).toBe(false);
    expect(isCatcherQuery({ kind: 'pattern', query: 'президент * заявив' })).toBe(true);
    // порожній варіант не робить збігом усе
    expect(n('pattern', 'дрон*|', 'Погода')).toBe(0);
  });
});

describe('підсвічування збігів', () => {
  it('місце збігу в тексті й основа, за якою він стався', () => {
    const p = text('Удар дронами', 'Об’єкт у Києві: F-16 збили дрон');
    const cut = (kind: CatcherKind, query: string) => {
      const h = catcherHits({ kind, query }, p);
      return [...h.title.map(x => [p.title.slice(x.at, x.end), x.rule]), ...h.summary.map(x => [p.summary.slice(x.at, x.end), x.rule])];
    };
    expect(cut('context', 'дрони')).toEqual([['дронами', 'дрон'], ['дрон', 'дрон']]);
    expect(cut('phrase', "об'єкти у Київ")).toEqual([['Об’єкт у Києві', "об'єкт у київ"]]);
    expect(cut('pattern', 'F-*|удар')).toEqual([['Удар', 'удар'], ['F-16', 'f *']]);
  });
  it('розкладений Unicode: позиції — за NFC', () => {
    const title = 'Її дрони'.normalize('NFD');
    const [h] = catcherHits({ kind: 'phrase', query: 'дрон' }, text(title)).title;
    expect(title.normalize('NFC').slice(h.at, h.end)).toBe('дрони');
  });
  it('адреса з підсвічуванням на сторінці джерела', () => {
    expect(highlightUrl('https://x.ua/a', ['F-16', 'a, b&c', 'F-16'])).toBe('https://x.ua/a#:~:text=F%2D16&text=a%2C%20b%26c');
    expect(highlightUrl('https://x.ua/a#top', ['дрон'])).toBe(`https://x.ua/a#top:~:text=${encodeURIComponent('дрон')}`);
    expect(highlightUrl('https://x.ua/a', [])).toBe('https://x.ua/a');
    expect(highlightUrl('', ['дрон'])).toBe('');
    expect(highlightUrl('https://x.ua/', Array.from({ length: 40 }, (_, i) => `w${i}`)).match(/text=/g)).toHaveLength(12);
  });
});

describe('catchPosts', () => {
  const posts = [
    post('a', 'Дрон, дрони, дронів і дрону'), post('b', 'Дрони над Одесою'), post('c', 'Погода'), post('d', 'Ціни на пальне'),
  ];
  it('частка від загальних дописів і кількість збігів', () => {
    const r = catchPosts(catcher({}), posts);
    expect(r.posts.map(p => p.id)).toEqual(['a', 'b']);
    expect(r).toMatchObject({ matches: 5, mentions: 5, share: 0.5 });
    expect(r.forms).toEqual(['дрони', 'дрон', 'дронів', 'дрону']);
    expect(catchPosts(catcher({}), [])).toMatchObject({ posts: [], matches: 0, share: 0 });
  });
  it('контекст: згадувань за період більше ніж N, а не «не менше»', () => {
    const over = (minCount: number) => catchPosts(catcher({ kind: 'context', minCount }), posts);
    expect(over(4)).toMatchObject({ posts: [{ id: 'a' }, { id: 'b' }], matches: 5, mentions: 5, share: 0.5 });
    expect(over(5)).toMatchObject({ posts: [], matches: 0, mentions: 5, share: 0 });
  });
  it('поріг діє лише для контексту', () => {
    expect(catchPosts(catcher({ kind: 'phrase', minCount: 9 }), posts).posts).toHaveLength(2);
  });
  it('допис у кількох ловцях', () => {
    const m = catcherMentions([catchPosts(catcher({}), posts), catchPosts(catcher({ id: 'c2', name: 'Одеса', query: 'Одеса' }), posts)]);
    expect(m.get('b')!.map(x => x.id)).toEqual(['c1', 'c2']);
    expect(m.has('c')).toBe(false);
  });
});
