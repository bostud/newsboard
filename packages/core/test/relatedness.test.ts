import { describe, expect, it } from 'vitest';
import { RelatednessIndex, classify, extractLocations, type Post } from '../src';

const now = Date.now();
const mk = (id: string, providerId: string, title: string, minutes = 0, summary = ''): Post => ({
  id, providerId, title, summary, url: '', lang: 'uk', categories: [], ingestedAt: '',
  publishedAt: new Date(now + minutes * 60_000).toISOString(),
  locations: extractLocations(`${title} ${summary}`),
});

describe('RelatednessIndex', () => {
  it('знаходить споріднені пости інших джерел', () => {
    const idx = new RelatednessIndex();
    idx.add(mk('a', 'p1', 'У Києві дрони атакували енергетичний об’єкт, поранено 3 людини'));
    idx.add(mk('b', 'p2', 'Дрони атакували енергетичний об’єкт у Києві: поранено 3 людини', 10));
    idx.add(mk('c', 'p3', 'Уряд ухвалив програму підтримки фермерів', 5));
    idx.add(mk('d', 'p1', 'Дрони атакували енергетичний об’єкт у Києві', 2));
    const rel = idx.related('a');
    expect(rel.map(r => r.post.id)).toEqual(['b']);
    expect(rel[0].delayMinutes).toBe(10);
  });

  it('фільтр провайдерів і часове вікно', () => {
    const idx = new RelatednessIndex({ windowHours: 1 });
    idx.add(mk('a', 'p1', 'Вибух на нафтобазі в Одесі'));
    idx.add(mk('b', 'p2', 'Вибух на нафтобазі в Одесі', 120));
    idx.add(mk('c', 'p3', 'Вибух на нафтобазі в Одесі', 5));
    expect(idx.related('a').map(r => r.post.id)).toEqual(['c']);
    expect(idx.related('a', { providerIds: new Set(['p2']) })).toEqual([]);
  });

  it('видалення очищає частоти', () => {
    const idx = new RelatednessIndex();
    idx.add(mk('a', 'p1', 'Тест один'));
    idx.remove('a');
    expect(idx.docs.size).toBe(0);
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
