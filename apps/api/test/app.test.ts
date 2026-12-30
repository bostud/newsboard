import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { buildApp } from '../src/app';
import { MemoryRepo } from '../src/repo';
import { FeedService } from '../src/feed';
import { Ingestor } from '../src/ingest';
import { MemoryBus } from '../src/bus';
import { mkPost } from './helpers';
import { providers } from '@news/core';

// воркер (Ingestor) і API (FeedService) в одному процесі: спільне сховище і канал подій
const repo = new MemoryRepo();
const bus = new MemoryBus();
const ingestor = new Ingestor(repo, bus);
const feed = new FeedService(repo, bus);
const app = buildApp({ repo, feed });
const limited = buildApp({ repo, feed, options: { providers: providers.filter(p => ['pravda', 'nv'].includes(p.id)), postsMaxLimit: 1 } });
const TOKEN = 'test-owner-token-0001';
const OTHER = 'test-owner-token-0002';

beforeAll(async () => {
  await ingestor.ingest([
    mkPost('aa01', 'pravda', 'У Києві дрони атакували енергетичний об’єкт', 30),
    mkPost('aa02', 'suspilne', 'Дрони атакували енергетичний об’єкт у Києві', 20),
    mkPost('aa03', 'bbc-world', 'Markets rally in London', 10, 'en'),
    mkPost('old1', 'nv', 'Стара новина', 60 * 24 * 10),
  ]);
});
afterAll(async () => { await app.close(); await limited.close(); });

describe('пости', () => {
  it('провайдери з іконками', async () => {
    const res = await app.inject('/api/providers');
    const list = res.json();
    expect(list.length).toBeGreaterThanOrEqual(10);
    expect(list.every((p: any) => p.url.startsWith('https://') && p.icon)).toBe(true);
    expect(list.find((p: any) => p.id === 'pravda').status).toBeNull();
    await repo.saveProviderStatus('pravda', { ok: true, lastRun: '2026-01-01T00:00:00.000Z', lastError: null, ingested: 5, nextRun: null, failures: 0 });
    const after = (await app.inject('/api/providers')).json();
    expect(after.find((p: any) => p.id === 'pravda').status).toMatchObject({ ok: true, ingested: 5 });
  });

  it('active: провайдера додано до готового або створеного дашборда', async () => {
    const active = async (a = app) => (await a.inject('/api/providers')).json().filter((p: any) => p.active).map((p: any) => p.id);
    const before = await active();
    expect(before).toContain('pravda');
    expect(before).not.toContain('babel');
    const r = await app.inject({ method: 'POST', url: '/api/dashboards', headers: { 'x-owner-token': TOKEN }, payload: { name: 'A', providers: ['babel'], isPublic: false } });
    expect(await active()).toContain('babel');
    await app.inject({ method: 'DELETE', url: `/api/dashboards/${r.json().id}`, headers: { 'x-owner-token': TOKEN } });
    expect(await active()).toEqual(before);
    const all = buildApp({ repo, feed, options: { pollAll: true } });
    expect(await active(all)).toHaveLength(providers.length);
    await all.close();
  });

  it('стара новина за межами вікна не зберігається', async () => {
    expect(await repo.getPost('old1')).toBeNull();
  });

  it('фільтр провайдерів, найновіші першими', async () => {
    expect((await app.inject('/api/posts')).json().map((p: any) => p.id)).toEqual(['aa03', 'aa02', 'aa01']);
    const ua = (await app.inject('/api/posts?providers=pravda,suspilne,unknown')).json();
    expect(ua.map((p: any) => p.id)).toEqual(['aa02', 'aa01']);
    expect(ua[0].locations).toEqual(['kyiv']);
  });

  it('період since і пошук q', async () => {
    const ids = async (qs: string) => (await app.inject(`/api/posts?${qs}`)).json().map((p: any) => p.id);
    const since = (min: number) => encodeURIComponent(new Date(Date.now() - min * 60_000).toISOString());
    expect(await ids(`since=${since(25)}`)).toEqual(['aa03', 'aa02']);
    expect(await ids(`since=${since(15)}&providers=pravda,suspilne`)).toEqual([]);
    // довше за 30 хв — лише для одного джерела
    expect((await app.inject(`/api/posts?since=${since(60)}`)).statusCode).toBe(400);
    expect((await app.inject(`/api/posts?since=${since(60)}&providers=pravda,suspilne`)).statusCode).toBe(400);
    expect(await ids(`since=${since(60)}&providers=pravda`)).toEqual(['aa01']);
    // пошук без урахування регістру, апостроф будь-який, % і _ — звичайні символи
    expect(await ids(`q=${encodeURIComponent('ДРОНИ')}`)).toEqual(['aa02', 'aa01']);
    expect(await ids(`q=${encodeURIComponent("об'єкт у")}`)).toEqual(['aa02']);
    expect(await ids(`q=london`)).toEqual(['aa03']);
    expect(await ids(`q=${encodeURIComponent('%')}`)).toEqual([]);
    expect(await ids(`q=${encodeURIComponent('дрони')}&since=${since(25)}`)).toEqual(['aa02']);
    expect(await ids(`q=${encodeURIComponent('   ')}`)).toEqual(['aa03', 'aa02', 'aa01']);
  });

  it('/api/recent: пости за період, для кількох джерел', async () => {
    const r2 = new MemoryRepo();
    await r2.insertPosts([
      mkPost('m1', 'pravda', 'У Києві дощ', 30), mkPost('m2', 'nv', 'Львів святкує', 60 * 5),
      mkPost('m3', 'nv', 'Без місця', 10), mkPost('m4', 'pravda', 'Одеса', 60 * 47), mkPost('m5', 'pravda', 'Харків', 60 * 50),
    ]);
    const a = buildApp({ repo: r2, feed: new FeedService(r2, new MemoryBus()) });
    const ids = async (qs: string) => (await a.inject(`/api/recent?${qs}`)).json().posts.map((p: any) => p.id);
    expect(await ids('providers=pravda,nv&hours=48')).toEqual(['m3', 'm1', 'm2', 'm4']);
    expect(await ids('providers=pravda,nv&hours=6')).toEqual(['m3', 'm1', 'm2']);
    expect(await ids('providers=nv&hours=1')).toEqual(['m3']);
    // більше за 48 год або некоректне — 48
    expect(await ids('hours=500')).toEqual(['m3', 'm1', 'm2', 'm4']);
    expect(await ids('hours=abc')).toEqual(['m3', 'm1', 'm2', 'm4']);
    const b = buildApp({ repo: r2, feed: new FeedService(r2, new MemoryBus()), options: { recent: { maxHours: 48, maxPosts: 2 } } });
    expect((await b.inject('/api/recent')).json()).toMatchObject({ truncated: true, posts: [{ id: 'm3' }, { id: 'm1' }] });
    await a.close(); await b.close();
  });

  it('спорідненість', async () => {
    const r = (await app.inject('/api/posts/aa01/related')).json();
    expect(r.related.map((x: any) => x.post.id)).toEqual(['aa02']);
    expect((await app.inject('/api/posts/ffff/related')).statusCode).toBe(404);
  });

  it('meta не віддає внутрішні ключі довідника', async () => {
    const m = (await app.inject('/api/meta')).json();
    expect(m.reactions.refute).toBe('Спростування');
    expect(m.places[0]).not.toHaveProperty('keys');
  });
});

describe('граф зв’язків', () => {
  it('/api/graph: пости провайдерів і зв’язки між ними', async () => {
    const g = (await app.inject('/api/graph?providers=pravda,suspilne,bbc-world')).json();
    expect(g.posts.map((p: any) => p.id)).toEqual(['aa03', 'aa02', 'aa01']);
    expect(g.links).toHaveLength(1);
    expect(g.links[0]).toMatchObject({ source: 'aa01', target: 'aa02' });
    expect(g.links[0].score).toBeGreaterThan(0.5);
    const only = (await app.inject('/api/graph?providers=pravda')).json();
    expect(only.links).toEqual([]);
    expect((await limited.inject('/api/graph?limit=1000')).json().posts.length).toBeLessThanOrEqual(400);
  });

  it('/api/posts/:id/graph: граф навколо поста', async () => {
    const g = (await app.inject('/api/posts/aa01/graph')).json();
    expect(g.center).toBe('aa01');
    expect(g.posts.map((p: any) => p.id).sort()).toEqual(['aa01', 'aa02']);
    expect(g.links).toHaveLength(1);
    const lonely = (await app.inject('/api/posts/aa03/graph')).json();
    expect(lonely.posts.map((p: any) => p.id)).toEqual(['aa03']);
    expect((await app.inject('/api/posts/ffff/graph')).statusCode).toBe(404);
    // пости того самого джерела: типово враховуються, same=0 — ні
    await ingestor.ingest([mkPost('aa04', 'pravda', 'Дрони атакували енергетичний об’єкт у Києві: подробиці', 5)]);
    const withSame = (await app.inject('/api/posts/aa01/graph')).json();
    expect(withSame.posts.map((p: any) => p.id)).toContain('aa04');
    expect(withSame.links.some((l: any) => [l.source, l.target].sort().join() === 'aa01,aa04')).toBe(true);
    const cross = (await app.inject('/api/posts/aa01/graph?same=0')).json();
    expect(cross.links.some((l: any) => [l.source, l.target].sort().join() === 'aa01,aa04')).toBe(false);
    // поріг схожості: слабші зв’язки і пости, досяжні лише через них, відсікаються
    const weak = withSame.links.find((l: any) => [l.source, l.target].includes('aa04')).score;
    const strict = (await app.inject(`/api/posts/aa01/graph?min=${weak + 0.01}`)).json();
    expect(strict.posts.map((p: any) => p.id)).not.toContain('aa04');
    expect(strict.links.every((l: any) => l.score >= weak + 0.01)).toBe(true);
    const loose = (await app.inject('/api/posts/aa01/graph?min=abc')).json();
    expect(loose.posts.length).toBe(withSame.posts.length);
  });

  it('/api/posts/:id/graph?since&until: лише дописи за період (сам пост — завжди)', async () => {
    const t = (min: number) => encodeURIComponent(new Date(Date.now() - min * 60_000).toISOString());
    const narrow = (await app.inject(`/api/posts/aa01/graph?since=${t(8)}`)).json();
    expect(narrow.posts.map((p: any) => p.id).sort()).toEqual(['aa01', 'aa04']);
    const early = (await app.inject(`/api/posts/aa01/graph?since=${t(60)}&until=${t(10)}`)).json();
    expect(early.posts.map((p: any) => p.id).sort()).toEqual(['aa01', 'aa02']);
  });

  it('/api/graph/providers: близькість джерел за період', async () => {
    const t = (min: number) => encodeURIComponent(new Date(Date.now() - min * 60_000).toISOString());
    const a = (await app.inject(`/api/graph/providers?providers=pravda,suspilne,bbc-world,nv&since=${t(60)}&until=${t(10)}`)).json();
    expect(a.posts).toEqual({ pravda: 1, suspilne: 1, 'bbc-world': 1, nv: 0 });
    expect(a.pairs).toHaveLength(1);
    expect(a.pairs[0]).toMatchObject({ a: 'pravda', b: 'suspilne', links: 1, aLinked: 1, bLinked: 1, aFirst: 1, closeness: 1 });
    expect(a.pairs[0].lagMinutes).toBeCloseTo(10, 0);
    // типовий період — останні 24 год; aa04 (pravda) теж пов’язаний з aa02
    const day = (await app.inject('/api/graph/providers?providers=pravda,suspilne')).json();
    expect(day.posts).toEqual({ pravda: 2, suspilne: 1 });
    expect(day.pairs[0].closeness).toBeGreaterThan(0.6);
    expect((await app.inject(`/api/graph/providers?since=${t(0)}&until=${t(60)}`)).statusCode).toBe(400);
  });

  it('/api/posts/:id/origin, /spread і /api/spread/sizes: поширення історії', async () => {
    await ingestor.ingest([
      mkPost('sp01', 'pravda', 'Вибух на нафтобазі в Одесі, пожежу гасять рятувальники', 40),
      mkPost('sp02', 'suspilne', 'Вибух на нафтобазі в Одесі: пожежу гасять рятувальники', 35),
      mkPost('sp03', 'nv', 'Рятувальники гасять пожежу на нафтобазі в Одесі після вибуху', 30),
    ]);
    const origin = (await app.inject('/api/posts/sp03/origin')).json();
    expect(origin.kind).toBe('copy');
    expect(origin.origin.id).toBe('sp01');
    expect((await app.inject('/api/posts/aa03/origin')).json()).toEqual({ kind: 'original', alone: true, later: 0 });

    const spread = (await app.inject('/api/posts/sp02/spread')).json();
    expect(spread.rootId).toBe('sp01');
    expect(spread.selectedId).toBe('sp02');
    expect(spread.nodes.map((n: any) => n.post.id)).toEqual(['sp01', 'sp02', 'sp03']); // у порядку публікації
    expect(spread.nodes[0].parent).toBeNull();
    // некоректний поріг — типовий (поріг на саме дерево перевіряє тест spreadTree у core)
    expect((await app.inject('/api/posts/sp02/spread?min=abc')).json().nodes).toHaveLength(3);

    const { sizes } = (await app.inject('/api/spread/sizes?ids=sp01,sp02,sp03,aa03,nope')).json();
    expect(sizes).toEqual({ sp01: 3, sp02: 3, sp03: 3, aa03: 1 });
    expect((await app.inject(`/api/spread/sizes?ids=${Array.from({ length: 101 }, (_, i) => `x${i}`).join(',')}`)).statusCode).toBe(400);
    expect((await app.inject('/api/posts/ffff/spread')).statusCode).toBe(404);
    expect((await app.inject('/api/posts/ffff/origin')).statusCode).toBe(404);
  });
});

describe('налаштування', () => {
  it('обмежений перелік провайдерів і ліміт стрічки', async () => {
    expect((await limited.inject('/api/providers')).json().map((p: any) => p.id)).toEqual(['pravda', 'nv']);
    expect((await limited.inject('/api/posts')).json()).toHaveLength(1);
    const presets = (await limited.inject('/api/dashboards')).json().presets;
    expect(presets.every((d: any) => d.providers.every((id: string) => ['pravda', 'nv'].includes(id)))).toBe(true);
    const meta = (await limited.inject('/api/meta')).json();
    expect(meta.relatedWindowHours).toBe(48);
    expect(meta.limits.dashboardNameMax).toBe(80);
    expect(meta.limits.postsMultiRangeMinutes).toBe(30);
  });
});

describe('лайв-стрім', () => {
  it('надсилає нові пости лише обраних провайдерів', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/stream?providers=nv`, { signal: ctrl.signal });
    const reader = res.body!.getReader();
    await reader.read();
    await ingestor.ingest([mkPost('bb00', 'pravda', 'Інший провайдер', 0), mkPost('bb01', 'nv', 'Новий пост', 0)]);
    let text = '';
    while (!text.includes('bb01')) text += new TextDecoder().decode((await reader.read()).value);
    expect(text).toMatch(/event: post/);
    expect(text).not.toContain('bb00');
    ctrl.abort();
  });
});

describe('дашборди', () => {
  const h = (t: string) => ({ 'x-owner-token': t });
  let id = '';

  it('готові дашборди видно без токена', async () => {
    const r = (await app.inject('/api/dashboards')).json();
    expect(r.presets.length).toBe(3);
    expect((await app.inject('/api/dashboards/preset-ua')).json().providers).toContain('pravda');
  });

  it('створення вимагає токен і валідні провайдери', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/dashboards', payload: { name: 'X', providers: ['pravda'] } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/dashboards', headers: h(TOKEN), payload: { name: 'X', providers: ['nope'] } })).statusCode).toBe(400);
    const r = await app.inject({ method: 'POST', url: '/api/dashboards', headers: h(TOKEN), payload: { name: 'Енергетика', providers: ['pravda', 'nv'], isPublic: false } });
    expect(r.statusCode).toBe(201);
    id = r.json().id;
    expect(r.json().mine).toBe(true);
  });

  it('приватний дашборд бачить лише власник', async () => {
    expect((await app.inject({ url: `/api/dashboards/${id}`, headers: h(OTHER) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/dashboards/${id}`, headers: h(TOKEN) })).statusCode).toBe(200);
  });

  it('публічний дашборд з’являється в спільноті інших; чужий не можна змінити', async () => {
    await app.inject({ method: 'PUT', url: `/api/dashboards/${id}`, headers: h(TOKEN), payload: { name: 'Енергетика', providers: ['pravda'], isPublic: true } });
    const other = (await app.inject({ url: '/api/dashboards', headers: h(OTHER) })).json();
    expect(other.community.map((d: any) => d.id)).toContain(id);
    expect(other.mine).toEqual([]);
    expect((await app.inject({ method: 'PUT', url: `/api/dashboards/${id}`, headers: h(OTHER), payload: { name: 'Зламав', providers: ['pravda'] } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/dashboards/${id}`, headers: h(OTHER) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/dashboards/${id}`, headers: h(TOKEN) })).statusCode).toBe(204);
  });
});

describe('рейтинги', () => {
  const h = (t: string) => ({ 'x-owner-token': t });
  const THIRD = 'test-owner-token-0003';
  const create = async (token: string, payload: object) =>
    (await app.inject({ method: 'POST', url: '/api/dashboards', headers: h(token), payload: { providers: ['pravda'], isPublic: true, ...payload } })).json();
  const rate = (id: string, stars: unknown, token?: string) =>
    app.inject({ method: 'PUT', url: `/api/dashboards/${id}/rating`, headers: token ? h(token) : {}, payload: { stars } as object });
  const top = async (token = TOKEN) => (await app.inject({ url: '/api/ratings/dashboards', headers: h(token) })).json();
  const remove = (id: string, token: string) => app.inject({ method: 'DELETE', url: `/api/dashboards/${id}`, headers: h(token) });

  it('оцінка 0–5 зірочок дає 0–1 бал; один користувач — одна оцінка', async () => {
    const d = await create(TOKEN, { name: 'Оцінюваний' });
    expect(d.rating).toEqual({ points: 0, votes: 0, copies: 0, mine: null });
    for (const [stars, points] of [[0, 0], [1, 0.2], [2, 0.4], [3, 0.6], [4, 0.8], [5, 1]]) {
      const r = await rate(d.id, stars, OTHER);
      expect(r.statusCode).toBe(200);
      expect(r.json().rating).toEqual({ points, votes: 1, copies: 0, mine: { stars, copied: false } });
    }
    expect((await rate(d.id, 2, THIRD)).json().rating).toMatchObject({ points: 1.4, votes: 2 });
    await remove(d.id, TOKEN);
  });

  it('копіювання — автоматично 5 зірочок, повторне нічого не додає, змінити оцінку не можна', async () => {
    const d = await create(TOKEN, { name: 'Оригінал' });
    await rate(d.id, 1, OTHER);
    const copies = [await create(OTHER, { name: 'Копія', isPublic: false, forkedFrom: d.id }), await create(OTHER, { name: 'Копія 2', isPublic: false, forkedFrom: d.id })];
    const [rated] = await top(OTHER);
    expect(rated).toMatchObject({ id: d.id, rating: { points: 1, votes: 1, copies: 1, mine: { stars: 5, copied: true } } });
    expect((await rate(d.id, 0, OTHER)).statusCode).toBe(409);
    // видалена копія бал не забирає
    for (const c of copies) await remove(c.id, OTHER);
    expect((await top())[0].rating).toMatchObject({ points: 1, mine: null });
    await remove(d.id, TOKEN);
  });

  it('не можна оцінити свій, приватний чи готовий дашборд, без токена або поза межами 0–5', async () => {
    const d = await create(TOKEN, { name: 'Мій' });
    const hidden = await create(TOKEN, { name: 'Прихований', isPublic: false });
    expect((await rate(d.id, 5, TOKEN)).statusCode).toBe(403);
    expect((await rate(d.id, 5)).statusCode).toBe(401);
    for (const bad of [6, -1, 2.5, 'x']) expect((await rate(d.id, bad, OTHER)).statusCode).toBe(400);
    expect((await rate(hidden.id, 5, OTHER)).statusCode).toBe(404);
    expect((await rate('preset-ua', 5, OTHER)).statusCode).toBe(404);
    // копія власного дашборда і вигаданий forkedFrom балів не дають
    const own = await create(TOKEN, { name: 'Копія свого', isPublic: false, forkedFrom: d.id });
    const guess = await create(OTHER, { name: 'Навмання', isPublic: false, forkedFrom: hidden.id });
    expect((await top()).map((x: any) => [x.id, x.rating.points])).toEqual([[d.id, 0]]);
    expect((await app.inject({ url: `/api/dashboards/${hidden.id}`, headers: h(TOKEN) })).json().rating.votes).toBe(0);
    for (const x of [d, hidden, own]) await remove(x.id, TOKEN);
    await remove(guess.id, OTHER);
  });

  it('автор: спільний ідентифікатор його дашбордів, фільтр показує лише публічні', async () => {
    const byAuthor = async (id: string, token = OTHER) => (await app.inject({ url: `/api/ratings/dashboards?author=${id}`, headers: h(token) })).json();
    const mine = [await create(TOKEN, { name: 'Перший' }), await create(TOKEN, { name: 'Другий' }), await create(TOKEN, { name: 'Прихований', isPublic: false })];
    const foreign = await create(OTHER, { name: 'Чужий' });
    const author = mine[0].authorId;
    expect(author).toMatch(/^[0-9a-f]{12}$/);
    expect(mine.map(d => d.authorId)).toEqual([author, author, author]);
    expect(foreign.authorId).not.toBe(author);
    await rate(mine[0].id, 4, OTHER);
    // приватного не видно нікому, навіть самому автору
    for (const token of [OTHER, TOKEN]) expect((await byAuthor(author, token)).map((d: any) => d.name)).toEqual(['Перший', 'Другий']);
    expect((await byAuthor(foreign.authorId)).map((d: any) => d.name)).toEqual(['Чужий']);
    expect(await byAuthor('000000000000')).toEqual([]);
    expect(await top()).toHaveLength(3);
    // токен і повний хеш назовні не потрапляють
    expect(JSON.stringify(await top(OTHER))).not.toMatch(/ownerHash|[0-9a-f]{64}/);
    expect((await app.inject('/api/dashboards/preset-ua')).json().authorId).toBeNull();
    for (const d of mine) await remove(d.id, TOKEN);
    await remove(foreign.id, OTHER);
  });

  it('дашборди — за балами; провайдери — за кількістю користувачів', async () => {
    const low = await create(TOKEN, { name: 'Нижчий', providers: ['pravda', 'nv'] });
    const high = await create(TOKEN, { name: 'Вищий', providers: ['nv'] });
    const priv = await create(OTHER, { name: 'Приватний', providers: ['pravda'], isPublic: false });
    await rate(low.id, 3, OTHER);
    await rate(high.id, 4, OTHER);
    expect((await top()).map((d: any) => d.name)).toEqual(['Вищий', 'Нижчий']);
    // nv — у двох дашбордах одного користувача: це 1 бал
    expect((await app.inject('/api/ratings/providers')).json()).toEqual([
      { id: 'pravda', points: 2, dashboards: 2 }, { id: 'nv', points: 1, dashboards: 2 },
    ]);
    for (const x of [low, high]) await remove(x.id, TOKEN);
    await remove(priv.id, OTHER);
  });
});

describe('ловці', () => {
  const h = (t: string) => ({ 'x-owner-token': t });
  const url = '/api/dashboards/preset-ua/catchers';
  const body = { name: 'Дрони', kind: 'context', query: 'дрон, шахед', minCount: 3, color: '#e11d48', background: '#101828' };
  const post = (payload: object, token = TOKEN, u = url) => app.inject({ method: 'POST', url: u, headers: h(token), payload });

  it('створення на готовому дашборді; бачить лише власник', async () => {
    expect((await app.inject({ method: 'POST', url, payload: body })).statusCode).toBe(401);
    expect((await app.inject(url)).statusCode).toBe(401);
    const made = await post(body);
    expect(made.statusCode).toBe(201);
    expect(made.json()).toMatchObject({ ...body, dashboardId: 'preset-ua' });
    expect(made.json()).not.toHaveProperty('ownerHash');
    expect((await app.inject({ url, headers: h(TOKEN) })).json()).toEqual([made.json()]);
    expect((await app.inject({ url, headers: h(OTHER) })).json()).toEqual([]);
  });

  it('перевірка полів; поріг — лише для контексту', async () => {
    for (const bad of [{ color: 'red' }, { color: '#fff' }, { background: 'url(x)' }, { kind: 'regex' }, { query: '' }, { query: ' , ' }, { minCount: -1 }, { minCount: 1.5 }, { query: 'а'.repeat(201) }]) {
      expect((await post({ ...body, ...bad })).statusCode, JSON.stringify(bad)).toBe(400);
    }
    const p = (await post({ name: 'П', kind: 'pattern', query: 'ракет*', color: '#2563eb', minCount: 7 }, OTHER)).json();
    expect(p).toMatchObject({ minCount: 0, background: null });
    expect((await post(body, TOKEN, '/api/dashboards/nope/catchers')).statusCode).toBe(404);
  });

  it('зміна і видалення — лише свої', async () => {
    const [mine] = (await app.inject({ url, headers: h(TOKEN) })).json();
    const put = (token: string) => app.inject({ method: 'PUT', url: `/api/catchers/${mine.id}`, headers: h(token), payload: { ...body, name: 'БпЛА', background: null } });
    expect((await put(OTHER)).statusCode).toBe(404);
    expect((await put(TOKEN)).json()).toEqual({ ...mine, name: 'БпЛА', background: null });
    const del = (token: string) => app.inject({ method: 'DELETE', url: `/api/catchers/${mine.id}`, headers: h(token) });
    expect((await del(OTHER)).statusCode).toBe(404);
    expect((await del(TOKEN)).statusCode).toBe(204);
    expect((await del(TOKEN)).statusCode).toBe(404);
  });

  it('ліміт на дашборд', async () => {
    const small = buildApp({ repo: new MemoryRepo(), feed, options: { catchersMax: 1 } });
    const add = () => small.inject({ method: 'POST', url, headers: h(TOKEN), payload: body });
    expect([(await add()).statusCode, (await add()).statusCode]).toEqual([201, 409]);
    expect((await small.inject('/api/meta')).json().limits.catchersMax).toBe(1);
    await small.close();
  });

  it('приватний дашборд чужому недоступний; разом із дашбордом зникають ловці', async () => {
    const d = (await app.inject({ method: 'POST', url: '/api/dashboards', headers: h(TOKEN), payload: { name: 'D', providers: ['nv'] } })).json();
    const u = `/api/dashboards/${d.id}/catchers`;
    expect((await post(body, TOKEN, u)).statusCode).toBe(201);
    expect((await post(body, OTHER, u)).statusCode).toBe(404);
    await app.inject({ method: 'DELETE', url: `/api/dashboards/${d.id}`, headers: h(TOKEN) });
    expect(await repo.listCatchers(d.id, TOKEN)).toEqual([]);
  });
});
