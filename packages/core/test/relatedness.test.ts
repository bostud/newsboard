import { describe, expect, it } from 'vitest';
import { RelatednessIndex, classify, extractLocations, locationMatches, sharedTerms, type Post } from '../src';

const now = Date.now();
const mk = (id: string, providerId: string, title: string, minutes = 0, summary = ''): Post => ({
  id, providerId, title, summary, url: '', lang: 'uk', categories: [], ingestedAt: '',
  publishedAt: new Date(now + minutes * 60_000).toISOString(),
  locations: extractLocations(`${title} ${summary}`),
});

describe('RelatednessIndex', () => {
  const pairs = (links: { source: string; target: string }[]) => links.map(l => `${l.source}-${l.target}`).sort();
  const linkAll = (idx: RelatednessIndex, posts: Post[]) => posts.flatMap(p => idx.link(p));

  it('link: кожна пара — один раз, коли надходить другий пост; раніший — source', () => {
    const idx = new RelatednessIndex();
    const links = linkAll(idx, [
      mk('a', 'p1', 'У Києві дрони атакували енергетичний об’єкт, поранено 3 людини'),
      mk('b', 'p2', 'Дрони атакували енергетичний об’єкт у Києві: поранено 3 людини', 10),
      mk('c', 'p3', 'Дрони атакували енергетичний об’єкт у Києві', -5),
      mk('d', 'p1', 'Дрони атакували енергетичний об’єкт у Києві', 2),
      mk('e', 'p2', 'Уряд ухвалив програму підтримки фермерів', 5),
    ]);
    // e ні з чим не схожий; пари одного джерела зберігаються з позначкою
    expect(pairs(links)).toEqual(['a-b', 'a-d', 'c-a', 'c-b', 'c-d', 'd-b']);
    expect(links.find(l => l.source === 'a' && l.target === 'd')!.sameProvider).toBe(true);
    expect(links.find(l => l.source === 'a' && l.target === 'b')!.sameProvider).toBe(false);
    expect(links.every(l => l.score >= 0.18 && l.score <= 1)).toBe(true);
    // повторне надходження нічого не дублює
    expect(idx.link(mk('a', 'p1', 'У Києві дрони атакували енергетичний об’єкт, поранено 3 людини'))).toEqual([]);
    // scoreAgainst — ті самі зв’язки поста з усіма іншими (для повторного збереження)
    expect(pairs(idx.scoreAgainst('a'))).toEqual(['a-b', 'a-d', 'c-a']);
  });

  it('часове вікно', () => {
    const idx = new RelatednessIndex({ windowHours: 1 });
    const links = linkAll(idx, [mk('a', 'p1', 'Вибух на нафтобазі в Одесі'), mk('b', 'p2', 'Вибух на нафтобазі в Одесі', 120), mk('c', 'p3', 'Вибух на нафтобазі в Одесі', 5)]);
    // b — через 2 год після a і майже через 2 год після c: поза вікном 1 год
    expect(pairs(links)).toEqual(['a-c']);
  });

  it('maxLinks: новий пост зберігає лише найсхожіші зв’язки', () => {
    const idx = new RelatednessIndex({ maxLinks: 2 });
    linkAll(idx, [
      mk('a', 'p1', 'Вибух на нафтобазі в Одесі, пожежу гасять рятувальники'),
      mk('b', 'p2', 'Вибух на нафтобазі в Одесі, пожежу гасять рятувальники', 1),
      mk('c', 'p3', 'Вибух на нафтобазі в Одесі', 2),
    ]);
    const links = idx.link(mk('d', 'p4', 'Вибух на нафтобазі в Одесі, пожежу гасять рятувальники', 3));
    expect(links.map(l => l.source).sort()).toEqual(['a', 'b']);
  });

  it('кандидати: поширені слова не породжують порівнянь, ліміт кандидатів', () => {
    const posts = [mk('a', 'p1', 'Вибух на нафтобазі в Одесі'), mk('b', 'p2', 'Вибух на нафтобазі в Одесі', 1)];
    // кожне слово є в обох постах: при maxTermDf 1 кандидатів немає взагалі
    expect(linkAll(new RelatednessIndex({ maxTermDf: 1 }), posts)).toEqual([]);
    expect(linkAll(new RelatednessIndex({ maxTermDf: 2 }), posts)).toHaveLength(1);
    const many = [0, 1, 2, 3].map(i => mk(`m${i}`, `p${i}`, 'Вибух на нафтобазі в Одесі', i));
    const capped = new RelatednessIndex({ maxCandidates: 1 });
    expect(capped.link(many[0])).toEqual([]);
    linkAll(capped, many.slice(1, 3));
    expect(capped.link(many[3])).toHaveLength(1);
  });

  it('видалення і pruneBefore очищають частоти й списки слів', () => {
    const idx = new RelatednessIndex();
    idx.add(mk('a', 'p1', 'Тест один', -120));
    idx.add(mk('b', 'p2', 'Тест один'));
    expect(idx.pruneBefore(new Date(now - 60 * 60_000).toISOString())).toBe(1);
    expect(idx.has('a')).toBe(false);
    // 'b' лишився і досі знаходиться новим постом
    expect(idx.link(mk('c', 'p3', 'Тест один', 1)).map(l => l.source)).toEqual(['b']);
    idx.remove('b'); idx.remove('c');
    expect(idx.size).toBe(0);
    expect(idx.df.size).toBe(0);
  });
});

describe('classify', () => {
  const base = mk('a', 'p1', 'У Києві поранено 3 людини');
  it.each([
    ['Це фейк: у Києві ніхто не постраждав', 0.4, 'refute'],
    ['У Києві поранено 3 людини', 0.9, 'repeat'],
    ['У Києві поранено 12 людей', 0.4, 'distortion'],
    ['Мер прокоментував атаку на Київ', 0.2, 'reaction'],
    ['Атака на столицю', 0.2, 'similar'],
    ['Атака на столицю: є поранені', 0.35, 'retell'],
  ])('%s → %s', (title, score, expected) => {
    expect(classify(base, mk('b', 'p2', title as string), score as number)).toBe(expected);
  });
});

describe('extractLocations', () => {
  it('знаходить місця і не плутає схожі слова', () => {
    expect(extractLocations('Вибух у Києві та Харкові')).toEqual(['kyiv', 'kharkiv']);
    expect(extractLocations('Кримінальна справа щодо газу')).toEqual([]);
    expect(extractLocations('Strike in Gaza, talks in Washington')).toEqual(['washington', 'gaza']);
  });
});

describe('locationMatches', () => {
  it('повертає слова з тексту, за якими знайдено місце', () => {
    expect(locationMatches('Українці та Україна. Удар по Києву. Київ.')).toEqual({
      kyiv: ['Києву', 'Київ'],
      ukraine: ['Українці', 'Україна'],
    });
    expect(locationMatches('Talks with the United States')).toEqual({ usa: ['United States'] });
    expect(locationMatches('Кримінальна справа')).toEqual({});
  });
});

describe('sharedTerms', () => {
  it('повертає спільні слова: першими — зі спільних заголовків, у формі кожного поста', () => {
    const a = { title: 'Лапін переміг Усика у Лондоні', summary: 'Бій тривав 12 раундів, Лапін задоволений' };
    const b = { title: 'Усик програв Лапіну', summary: 'У Лондоні пройшов бій' };
    const terms = sharedTerms(a, b);
    expect(terms.map(t => t.word)).toEqual(['Лапін', 'Усика', 'Лондоні', 'Бій']);
    expect(terms[0]).toEqual({ stem: 'лапі', word: 'Лапін', other: 'Лапіну' });
    expect(sharedTerms(a, b, 2)).toHaveLength(2);
    expect(sharedTerms({ title: 'та і в', summary: '' }, { title: 'та і в', summary: '' })).toEqual([]);
  });
});
