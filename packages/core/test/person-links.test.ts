import { describe, expect, it } from 'vitest';
import {
  bestName, findPersons, linkLabel, linkPersons, linkSearchTerms, linkSearchText, matchesLinkSearch, mainTopic, NO_TOPIC, personGraph, personMentions,
  PERSONS_PER_POST, teamMentions, topicMentions, type LinkedPost, type Post,
} from '../src';
import { forceLayout } from '../src/force';

const post = (id: string, title: string, extra: Partial<Post> = {}): Post => ({
  id, providerId: 'pravda', title, summary: '', url: `https://x/${id}`, publishedAt: '2026-12-30T10:00:00.000Z', ingestedAt: '2026-12-30T10:00:00.000Z',
  lang: 'uk', categories: [], locations: [], ...extra,
});
const linked = (id: string, title: string, extra: Partial<Post> = {}) => linkPersons(post(id, title, extra))!;
const pairs = (p: LinkedPost) => p.pairs.map(({ a, b }) => `${a.name} — ${b.name}`);
const topics = (title: string, o = {}) => topicMentions(title, '', o).map(t => t.name);
const matches = (q: string, title: string) => matchesLinkSearch(linkSearchText({ topics: [], title, summary: '' }), linkSearchTerms(q));

describe('імена в називному відмінку', () => {
  it.each([
    ['Андрія Литвина', 'Андрій Литвин'], ['Олександром Бойком', 'Олександр Бойко'], ['Ірину Мудру', 'Ірина Мудра'], ['Ірини Мудрої', 'Ірина Мудра'],
    ['Олени Кравченко', 'Олена Кравченко'], ['Наталії Залізняк', 'Наталія Залізняк'],
  ])('%s → %s', (from, to) => expect(personMentions(from).map(m => m.name)).toEqual([to]));
  it('з кількох записів особи показуємо називний, навіть якщо він рідший', () => {
    expect(bestName(new Map([['Андрія Литвина', 5], ['Андрій Литвин', 1]]))).toBe('Андрій Литвин');
  });
});

describe('teamMentions', () => {
  const teams = (s: string) => teamMentions(s).map(m => m.name).sort();
  it('клуби з довідника, збірні та пари', () => {
    expect(teams('Футбол: «Шахтар» обіграв «Ворсклу» в матчі УПЛ')).toEqual(['Ворскла', 'Шахтар']);
    expect(teams('Збірна України зіграє матч зі збірною Польщі')).toEqual(['Збірна: Польща', 'Збірна: Україна']);
    expect(teams('Матч «Нива» — «Чорноморець» завершився внічию')).toEqual(['Нива', 'Чорноморець']);
  });
  it('поза спортом назви клубів — звичайні слова', () => {
    expect(teams('У Карпатах випав сніг, рух на перевалах обмежено')).toEqual([]);
    expect(teams('Ліверпуль готується до повені')).toEqual([]);
  });
  it('змагання — не команда', () => {
    expect(teams('Матч Чемпіоншипу проти Кардіффа перенесли')).toEqual(['Кардіффа']);
  });
});

describe('topicMentions', () => {
  it('подія — головна, далі країни; імена персон темами не стають', () => {
    const t = topicMentions('Зеленський і Трамп обговорили перемир’я', 'Переговори тривали у США');
    expect(t[0].kind).toBe('event');
    expect(t.map(x => x.name)).toContain('США');
    expect(topics('Людмила Музичук виграла партію', { people: ['Людмила Музичук'] })).not.toContain('Музика');
  });
  it('тему не повторено подією й іменником', () => {
    const t = topics('Вибори в Польщі: вибори президента');
    expect(new Set(t.map(x => x.toLowerCase())).size).toBe(t.length);
  });
  it('назви в лапках — для української, російської й англійської, не для решти мов', () => {
    expect(topics('Компанія «Нафтогаз Трейдинг» уклала угоду')).toContain('«Нафтогаз Трейдинг»');
    expect(topics('Prezydent mówi „Tak jest” o planie', { lang: 'pl' })).not.toContain('«Tak jest»');
  });
  it('без розпізнаних тем — рубрика джерела', () => {
    expect(topicMentions('Коваль зустрів Бойка', '', { categories: ['Спорт'] })[0]).toMatchObject({ name: 'Спорт', kind: 'activity' });
  });
});

describe('linkPersons', () => {
  it('кожна пара персон — один раз, a.id < b.id, з темою й оригіналом допису', () => {
    const p = linked('p1', 'Зеленський, Трамп і Путін: переговори про перемир’я');
    expect(p.pairs).toHaveLength(3);
    expect(p.pairs.every(({ a, b }) => a.id < b.id)).toBe(true);
    expect(p).toMatchObject({ id: 'p1', providerId: 'pravda', title: 'Зеленський, Трамп і Путін: переговори про перемир’я', url: 'https://x/p1' });
    expect(mainTopic(p.topics)).not.toBe(NO_TOPIC);
  });
  it('менше двох персон — зв’язку немає', () => {
    expect(linkPersons(post('p', 'Зеленський виступив'))).toBeNull();
    expect(linkPersons(post('p', 'Володимир Зеленський і Зеленський'))).toBeNull();
    expect(linkPersons(post('p', 'У Києві дощ'))).toBeNull();
  });
  it('спорт: вершини — команди, ребро — футбол', () => {
    const p = linked('p', 'Футбол: Ліверпуль переміг Арсенал');
    expect(pairs(p)).toEqual(['Арсенал — Ліверпуль']);
    expect(p.pairs[0].a.kind).toBe('team');
    expect(p.topics.map(t => t.name)).toContain('Футбол');
  });
  it('довгий перелік імен обрізано', () => {
    const names = ['Андрій', 'Іван', 'Петро', 'Олег', 'Ігор', 'Сергій', 'Віктор', 'Юрій', 'Роман', 'Тарас'].map(n => `${n} Коваленко`);
    expect(linked('p', names.join(', ')).pairs).toHaveLength(PERSONS_PER_POST * (PERSONS_PER_POST - 1) / 2);
  });
});

describe('пошук за ключовими словами', () => {
  it('у будь-якій формі, усі слова запиту, без урахування регістру', () => {
    expect(matches('переговорів', 'Переговори в Женеві')).toBe(true);
    expect(matches('ПЕРЕГОВОРИ женева', 'Переговори в Женеві')).toBe(true);
    expect(matches('переговори париж', 'Переговори в Женеві')).toBe(false);
    expect(matches('', 'Будь-що')).toBe(true);
  });
  it('коротке слово — лише ціле', () => {
    expect(matches('мир', 'Мирослав приїхав')).toBe(false);
    expect(matches('мир', 'Мир близько')).toBe(true);
  });
  it('підпис ребра: теми, що відповідають запиту, — першими', () => {
    const t = topicMentions('Обстріл і переговори у Польщі', 'Обмін полоненими');
    const label = linkLabel(t, linkSearchTerms('переговорів'));
    expect(label.themes[0]).toBe('Переговори');
    expect(label.context).toContain('Польща');
    expect([...label.themes, ...label.nouns, ...label.context].sort()).toEqual(t.map(x => x.name).sort());
  });
});

describe('findPersons', () => {
  const rows = [
    { id: 'zelensky', name: 'Володимир Зеленський', kind: 'person' as const, posts: 4 },
    { id: 'trump', name: 'Дональд Трамп', kind: 'person' as const, posts: 9 },
    { id: 'x', name: 'Андрія Литвина', kind: 'person' as const, posts: 3 },
    { id: 'x', name: 'Андрій Литвин', kind: 'person' as const, posts: 1 },
  ];
  const ids = (q: string, n = 10) => findPersons(rows, q, n).map(p => p.id);
  it('початок імені чи прізвища, відмінки, англійською; найзгадуваніші першими', () => {
    expect(ids('зелен')).toEqual(['zelensky']);
    expect(ids('Trump')).toEqual(['trump']);
    expect(ids('Литвину')).toEqual(['x']);
    expect(ids('')).toEqual(['trump', 'x', 'zelensky']);
    expect(ids('', 1)).toEqual(['trump']);
    expect(ids('невідомий')).toEqual([]);
  });
  it('записи однієї особи — разом', () => {
    expect(findPersons(rows, 'литвин', 5)).toEqual([{ id: 'x', name: 'Андрій Литвин', kind: 'person', posts: 4 }]);
  });
});

describe('personGraph', () => {
  const posts = [
    linked('1', 'Зеленський і Трамп: переговори', { publishedAt: '2026-12-28T10:00:00.000Z' }),
    linked('2', 'Зеленський і Трамп: перемир’я і переговори', { publishedAt: '2026-12-30T10:00:00.000Z' }),
    linked('3', 'Трамп і Путін: санкції', { publishedAt: '2026-12-29T10:00:00.000Z' }),
  ];
  it('пара — одне ребро з темами й періодом', () => {
    const g = personGraph(posts);
    expect(g.total).toEqual({ posts: 3, persons: 3, links: 2 });
    expect(g.links[0]).toMatchObject({ a: 'trump', b: 'zelensky', posts: 2, first: '2026-12-28T10:00:00.000Z', last: '2026-12-30T10:00:00.000Z' });
    expect(g.links[0].topics[0]).toMatchObject({ name: 'Переговори', posts: 2 });
    expect(g.persons[0]).toEqual({ id: 'trump', name: 'Дональд Трамп', kind: 'person', posts: 3, links: 2 });
  });
  it('center — перша вершина; обмеження лишає насамперед її зв’язки, total — усе', () => {
    const g = personGraph(posts, { center: 'putin', maxPersons: 2 });
    expect(g.persons.map(p => p.id)).toEqual(['putin', 'trump']);
    expect(g.links).toHaveLength(1);
    expect(g.total).toEqual({ posts: 3, persons: 3, links: 2 });
  });
  it('mark позначає ребра з ключовими словами в описі; решта лишається на місці, а збіги, що не вмістилися, додано', () => {
    const all = personGraph(posts, { mark: linkSearchTerms('санкцій') });
    expect(all.links.map(l => [l.a, l.b, l.marked])).toEqual([['trump', 'zelensky', false], ['putin', 'trump', true]]);
    expect(all.marked).toBe(1);
    expect(personGraph(posts, { mark: linkSearchTerms('санкцій'), maxPersons: 2 }).links.map(l => l.marked)).toEqual([false, true]);
    expect(personGraph(posts, { mark: linkSearchTerms('щщщ'), maxPersons: 2 }).links).toHaveLength(1);
    // усі слова запиту — в описі одного ребра, хай і в різних темах
    expect(personGraph(posts, { mark: linkSearchTerms('переговори перемир’я') }).marked).toBe(1);
    expect(personGraph(posts, { mark: linkSearchTerms('переговори санкції') }).marked).toBe(0);
    expect(personGraph(posts)).not.toHaveProperty('marked');
  });
  it('allTopics — усі теми ребра, інакше — найчастіші', () => {
    const many = Array.from({ length: 20 }, (_, i): LinkedPost => ({ ...posts[0], id: `m${i}`, topics: [{ id: `noun:${i}`, name: `Тема ${i}`, kind: 'noun' }] }));
    expect(personGraph(many).links[0].topics).toHaveLength(12);
    expect(personGraph(many, { allTopics: true }).links[0].topics).toHaveLength(20);
  });
  it('порожня вибірка', () => {
    expect(personGraph([], { center: 'trump' })).toEqual({ persons: [], links: [], topics: [], total: { posts: 0, persons: 0, links: 0 } });
  });
});

describe('forceLayout', () => {
  const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, r: 12, labelWidth: 90 }));
  const edges = nodes.slice(1).map(n => ({ a: 'n0', b: n.id }));
  it('повторюваний результат, вершини з підписами не накладаються', () => {
    const at = forceLayout(nodes, edges);
    expect([...forceLayout(nodes, edges)]).toEqual([...at]);
    const all = [...at.values()];
    expect(all.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      expect(Math.abs(all[i].x - all[j].x) >= 90 || Math.abs(all[i].y - all[j].y) >= 42).toBe(true);
    }
  });
  it('описи ребер (прямокутники) не накладаються ні між собою, ні на вершини', () => {
    const people = nodes.slice(0, 8), w = 200, h = 110;
    const cards = people.slice(1).flatMap((p, i) => [`${p.id}|n0`, `${p.id}|n${(i % 7) + 1 === 7 ? 1 : i + 2}`]).map(id => ({ id, r: 0, labelWidth: 0, box: { w, h } }));
    const lines = cards.flatMap(c => c.id.split('|').map(id => ({ a: id, b: c.id, length: 80 })));
    const at = forceLayout([...people, ...cards], lines);
    const box = (id: string) => { const { x, y } = at.get(id)!; return id.includes('|') ? [x - w / 2, x + w / 2, y - h / 2, y + h / 2] : [x - 45, x + 45, y - 12, y + 30]; };
    const all = [...at.keys()].map(box);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i], all[j]];
      expect(a[1] <= b[0] || b[1] <= a[0] || a[3] <= b[2] || b[3] <= a[2]).toBe(true);
    }
  });
  it('порожній граф і одна вершина', () => {
    expect(forceLayout([], []).size).toBe(0);
    expect(forceLayout(nodes.slice(0, 1), [{ a: 'n0', b: 'немає' }]).size).toBe(1);
  });
});
