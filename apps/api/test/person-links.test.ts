import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { providers } from '@news/core';
import { buildApp } from '../src/app';
import { MemoryRepo } from '../src/repo';
import { FeedService } from '../src/feed';
import { Ingestor } from '../src/ingest';
import { MemoryBus } from '../src/bus';
import { iso, mkPost } from './helpers';

const DAY = 60 * 24;
const quiet = { info: () => {}, warn: () => {} };

describe('/api/persons', () => {
  const repo = new MemoryRepo();
  const bus = new MemoryBus();
  const feed = new FeedService(repo, bus);
  const app = buildApp({ repo, feed });
  const get = async (path: string) => { const r = await app.inject(path); expect(r.statusCode).toBe(200); return r.json(); };
  const at = (min: number) => encodeURIComponent(iso(min));

  beforeAll(() => new Ingestor(repo, bus).ingest([
    mkPost('a1', 'pravda', 'Зеленський і Трамп: переговори про перемир’я', 30),
    mkPost('a2', 'nv', 'Трамп і Путін: телефонна розмова', 120),
    mkPost('a3', 'nv', 'Путін і Лукашенко: навчання армії', 26 * 60),
    mkPost('a4', 'pravda', 'Зеленський виступив', 10),
    mkPost('a5', 'suspilne', 'Футбол: Ліверпуль переміг Арсенал', 20),
  ]));
  afterAll(() => app.close());

  it('граф усіх зв’язків і граф від персони', async () => {
    const all = await get('/api/persons/graph');
    expect(all.total).toEqual({ posts: 4, persons: 6, links: 4 });
    expect(all.truncated).toBe(false);
    const g = await get('/api/persons/graph?person=zelensky');
    expect(g.persons.map((p: any) => p.id)).toEqual(['zelensky', 'trump']);
    expect(g.links).toHaveLength(1);
    expect(g.links[0].topics.map((t: any) => t.name)).toContain('Переговори');
    expect(g.links[0].first).toBe(g.links[0].last);
    expect((await get('/api/persons/graph?limit=2')).persons).toHaveLength(2);
    expect((await get('/api/persons/graph?person=nobody')).persons).toEqual([]);
  });

  it('ключові слова на ребрі, джерело, період', async () => {
    const ids = async (qs: string) => (await get(`/api/persons/links?${qs}`)).posts.map((p: any) => p.id);
    expect(await ids('')).toEqual(['a5', 'a1', 'a2', 'a3']);
    expect(await ids(`q=${encodeURIComponent('переговорів')}`)).toEqual(['a1']);
    expect(await ids('providers=nv')).toEqual(['a2', 'a3']);
    expect(await ids(`since=${at(DAY)}`)).toEqual(['a5', 'a1', 'a2']);
    expect(await ids(`until=${at(DAY)}`)).toEqual(['a3']);
    expect(await ids(`since=${at(180)}&until=${at(60)}&providers=nv&person=putin`)).toEqual(['a2']);
    expect(await ids('person=trump&other=putin')).toEqual(['a2']);
    expect(await ids('person=zelensky&other=putin')).toEqual([]);
  });

  it('історія: пара, теми, оригінал; ліміт позначено', async () => {
    const r = await get('/api/persons/links?limit=1&person=zelensky');
    expect(r).toMatchObject({ truncated: false, posts: [{ id: 'a1', providerId: 'pravda', url: 'https://x/a1', title: 'Зеленський і Трамп: переговори про перемир’я' }] });
    expect(r.posts[0].pairs.map((p: any) => [p.a.name, p.b.name])).toEqual([['Дональд Трамп', 'Володимир Зеленський']]);
    expect(await get('/api/persons/links?limit=1')).toMatchObject({ truncated: true, posts: [{ id: 'a5' }] });
  });

  it('mark підсвічує, а не відсіює; topics=all — усі теми; topic — дописи однієї причини', async () => {
    const g = await get(`/api/persons/graph?topics=all&mark=${encodeURIComponent('переговорів')}`);
    expect(g).toMatchObject({ marked: 1, total: { links: 4 } });
    expect(g.links.map((l: any) => [`${l.a}|${l.b}`, l.marked])).toEqual(expect.arrayContaining([['trump|zelensky', true], ['putin|trump', false]]));
    const topic = g.links.find((l: any) => l.marked).topics.find((t: any) => t.name === 'Переговори').id;
    expect((await get(`/api/persons/links?topic=${encodeURIComponent(topic)}`)).posts.map((p: any) => p.id)).toEqual(['a1']);
    expect((await get('/api/persons/links?topic=noun:немає')).posts).toEqual([]);
  });

  it('пошук персони — лише серед тих, хто має зв’язки за період', async () => {
    const names = async (qs: string) => (await get(`/api/persons?${qs}`)).map((p: any) => p.name);
    expect(await names(`name=${encodeURIComponent('Зелен')}`)).toEqual(['Володимир Зеленський']);
    expect(await names('name=putin')).toEqual(['Володимир Путін']);
    expect(await names(`name=${encodeURIComponent('Лукашенко')}&since=${at(DAY)}`)).toEqual([]);
    expect(await names('limit=1')).toHaveLength(1);
  });

  it('некоректні параметри не ламають запит; maxPosts позначає неповний граф', async () => {
    expect((await get('/api/persons/graph?since=abc&limit=-5&q=&person=&mark=&topics=x')).persons.length).toBeGreaterThan(0);
    const small = buildApp({ repo, feed, options: { persons: { retentionDays: 30, maxPosts: 1 }, providers: providers.filter(p => p.id === 'nv') } });
    const g = (await small.inject('/api/persons/graph')).json();
    expect(g).toMatchObject({ truncated: true, total: { posts: 1 } });
    expect((await small.inject('/api/meta')).json().limits.personLinksDays).toBe(30);
    await small.close();
  });
});

describe('історія зв’язків персон у воркері', () => {
  const title = 'Зеленський і Трамп: переговори';
  const stored = (repo: MemoryRepo) => [...repo.personPosts.keys()].sort();

  it('живе довше за сам пост і зникає після personLinksDays', async () => {
    const repo = new MemoryRepo();
    const ing = new Ingestor(repo, new MemoryBus(), { retentionHours: 24 * 30, personLinksDays: 14 });
    await ing.ingest([mkPost('new', 'nv', title, 60), mkPost('week', 'nv', title, 7 * DAY), mkPost('late', 'nv', title, 20 * DAY)]);
    expect(stored(repo)).toEqual(['new', 'week']);
    // пости видалено за 3 дні, історія лишилася; скоротили період — старе зникає
    await new Ingestor(repo, new MemoryBus(), { retentionHours: 72, personLinksDays: 14 }).prune();
    expect([...repo.posts.keys()]).toEqual(['new']);
    expect(stored(repo)).toEqual(['new', 'week']);
    await new Ingestor(repo, new MemoryBus(), { retentionHours: 72, personLinksDays: 3 }).prune();
    expect(stored(repo)).toEqual(['new']);
  });

  it('0 — без обмеження', async () => {
    const repo = new MemoryRepo();
    const ing = new Ingestor(repo, new MemoryBus(), { retentionHours: 24 * 400, personLinksDays: 0 });
    await ing.ingest([mkPost('year', 'nv', title, 365 * DAY)]);
    await ing.prune();
    expect(stored(repo)).toEqual(['year']);
  });

  it('пости, збережені раніше, розбирає один раз', async () => {
    const repo = new MemoryRepo();
    await repo.insertPosts([mkPost('o1', 'nv', title, 60), mkPost('o2', 'nv', 'У Києві дощ', 50)]);
    const ing = new Ingestor(repo, new MemoryBus());
    expect(await ing.backfillPersons()).toBe(2);
    expect(stored(repo)).toEqual(['o1']);
    expect(await ing.backfillPersons()).toBe(0);
  });

  it('збій збереження не зупиняє стрічку; наступне очищення дораховує', async () => {
    const repo = new MemoryRepo();
    const save = repo.savePersonLinks.bind(repo);
    repo.savePersonLinks = async () => { throw new Error('збій'); };
    const ing = new Ingestor(repo, new MemoryBus(), { log: quiet });
    expect((await ing.ingest([mkPost('f1', 'nv', title, 5)])).map(p => p.id)).toEqual(['f1']);
    expect(await ing.backfillPersons()).toBe(0);
    expect(stored(repo)).toEqual([]);
    repo.savePersonLinks = save;
    await ing.prune();
    expect(stored(repo)).toEqual(['f1']);
  });
});
