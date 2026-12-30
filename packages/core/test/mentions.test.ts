import { describe, expect, it } from 'vitest';
import { eventMentions, GENERAL_GROUP, groupByHour, groupByMentions, mentionShares, personMentions, type Post } from '../src';

const names = (s: string) => personMentions(s).map(m => m.name);
const events = (s: string) => eventMentions(s).map(m => m.id);

describe('personMentions', () => {
  it('відомі особи за прізвищем, у відмінках і двома мовами', () => {
    expect(names('Зеленський зустрівся з Трампом')).toEqual(['Володимир Зеленський', 'Дональд Трамп']);
    expect(names("Zelenskyy welcomes Trump’s plan, Putin's reply")).toEqual(['Володимир Зеленський', 'Дональд Трамп', 'Володимир Путін']);
    expect(names('Заява Андрія Сибіги')).toEqual(['Андрій Сибіга']);
    expect(names('Кім Чен Ин і Сі Цзіньпін')).toEqual(['Кім Чен Ин', 'Сі Цзіньпін']);
  });
  it('однофамільці — різні особи', () => {
    expect(names('Меланія Трамп відвідала школу')).toEqual(['Меланія Трамп']);
    expect(names('Олена Зеленська в Парижі')).toEqual(['Олена Зеленська']);
    expect(names('Володимир Кличко і Віталій Кличко')).toEqual(['Володимир Кличко', 'Віталій Кличко']);
  });
  it('будь-хто на ім’я і прізвище: відмінки — одна група', () => {
    const ids = ['Андрій Коваленко', 'Андрія Коваленка', 'Андрієм Коваленком'].map(s => personMentions(s)[0]);
    expect(new Set(ids.map(m => m.id)).size).toBe(1);
    expect(ids.map(m => m.name)).toEqual(Array(3).fill('Андрій Коваленко'));
    expect(names('Ірину Климпуш-Цинцадзе обрали')).toEqual(['Ірину Климпуш-Цинцадзе']);
  });
  it('звичайні слова — не персони', () => {
    for (const s of ['Маска для обличчя', 'маскування трампліна', 'У Києві дощ', 'Кошти на дрони', 'Марина, Київ', 'Mark of respect', 'Протрамп', '']) expect(names(s)).toEqual([]);
  });
});

describe('eventMentions', () => {
  it('кілька подій в одному дописі', () => {
    expect(events('Росія атакувала Київ дронами та ракетами, спалахнула пожежа')).toEqual(['drone-attack', 'missile-strike', 'strike', 'fire']);
    expect(events('Drone strike hits Kyiv ahead of peace talks')).toEqual(['drone-attack', 'negotiations']);
    expect(events('Через російський удар загинула людина')).toEqual(['strike']);
    expect(events('У двох районах вимикатимуть світло')).toEqual(['blackout']);
    expect(events('Парламентські вибори в Польщі')).toEqual(['elections']);
  });
  it('згадка без події', () => {
    for (const s of ['Виробництво дронів зросло', 'Великий вибір товарів', 'Судно зайшло в порт', 'Завершено аварійно-рятувальні роботи', 'Вибухове зростання продажів', 'Markets rally in London', '']) expect(events(s)).toEqual([]);
  });
});

describe('groupByMentions', () => {
  const post = (id: string, title: string, h: number) => ({ id, title, publishedAt: `2026-12-28T${String(h).padStart(2, '0')}:00:00.000Z` }) as Post;
  it('допис у кількох групах, без згадок — у «Загальне» в кінці', () => {
    const g = groupByMentions([
      post('a', 'Трамп і Путін говорили телефоном', 1), post('b', 'Трамп у Флориді', 2), post('c', 'Погода', 3), post('d', 'Ціни', 4), post('e', 'Дощ', 5),
    ], p => personMentions(p.title));
    expect(g.map(x => [x.id, x.posts.map(p => p.id)])).toEqual([['trump', ['b', 'a']], ['putin', ['a']], [GENERAL_GROUP, ['e', 'd', 'c']]]);
    expect(g[2].name).toBe('Загальне');
    expect(groupByMentions([], () => [])).toEqual([]);
  });
});

describe('mentionShares', () => {
  it('частка дописів зі згадкою; повтор в одному дописі — один раз', () => {
    const posts = ['Трамп і Путін', 'Трамп, ще раз Трамп', 'Погода', 'Дощ'].map((title, i) => ({ id: String(i), title }) as Post);
    expect(mentionShares(posts, p => personMentions(p.title))).toEqual([{ id: 'trump', posts: 2, share: 0.5 }, { id: 'putin', posts: 1, share: 0.25 }]);
    expect(mentionShares([], () => [])).toEqual([]);
  });
});

describe('groupByHour', () => {
  const post = (id: string, providerId: string, time: string) => ({ id, providerId, publishedAt: `2026-12-28T${time}:00.000Z` }) as Post;
  it('години від найновішої, порожні теж; межа години — нова година', () => {
    const rows = groupByHour([post('a', 'nv', '10:00'), post('b', 'pravda', '10:59'), post('c', 'nv', '10:30'), post('d', 'nv', '13:00'), post('e', 'nv', '09:59')]);
    expect(rows.map(r => [new Date(r.start).toISOString().slice(11, 16), r.total])).toEqual([['13:00', 1], ['12:00', 0], ['11:00', 0], ['10:00', 3], ['09:00', 1]]);
    expect(rows[3].byProvider.nv.map(p => p.id)).toEqual(['c', 'a']);
    expect(rows[3].byProvider.pravda.map(p => p.id)).toEqual(['b']);
    expect(groupByHour([])).toEqual([]);
  });
});
