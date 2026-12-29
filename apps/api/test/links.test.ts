// Зв’язки, пораховані під час надходження (воркер), і їх читання (API).
import { describe, expect, it, vi } from 'vitest';
import { FeedHttpError, type Post, type Provider } from '@news/core';
import { MemoryRepo } from '../src/repo';
import { MemoryBus, chunkIds } from '../src/bus';
import { Ingestor } from '../src/ingest';
import { FeedService } from '../src/feed';
import { backoffMs, eachLimit, startPolling } from '../src/poller';
import { mkPost } from './helpers';

const quiet = { info: () => {}, warn: () => {} };
const setup = () => {
  const repo = new MemoryRepo();
  const bus = new MemoryBus();
  return { repo, bus, ingestor: new Ingestor(repo, bus, { log: quiet }), feed: new FeedService(repo, bus, { log: quiet }) };
};
const ids = (posts: Post[]) => posts.map(p => p.id);

describe('споріднені пости і граф зі збережених зв’язків', () => {
  const odesa = async () => {
    const s = setup();
    await s.ingestor.ingest([
      mkPost('a', 'pravda', 'Вибух на нафтобазі в Одесі, пожежу гасять рятувальники', 30),
      mkPost('b', 'suspilne', 'Вибух на нафтобазі в Одесі', 25),
      mkPost('c', 'pravda', 'Нафтобаза в Одесі: рятувальники гасять пожежу після вибуху', 20),
      mkPost('x', 'nv', 'Уряд ухвалив програму підтримки фермерів', 29),
    ]);
    return s;
  };

  it('related: типово лише інші джерела; затримка і тип реакції щодо обраного', async () => {
    const { repo, feed } = await odesa();
    const a = (await repo.getPost('a'))!;
    const rel = await feed.related(a);
    expect(rel.map(r => r.post.id)).toEqual(['b']);
    expect(rel[0].delayMinutes).toBe(5);
    expect((await feed.related(a, { sameProvider: true })).map(r => r.post.id).sort()).toEqual(['b', 'c']);
    expect(await feed.related(a, { providerIds: ['nv'] })).toEqual([]);
    // зв’язок, збережений від пізнішого поста, видно з обох боків
    const b = (await repo.getPost('b'))!;
    const fromB = await feed.related(b);
    expect(fromB.map(r => r.post.id).sort()).toEqual(['a', 'c']);
    expect(fromB.find(r => r.post.id === 'a')!.delayMinutes).toBe(-5);
  });

  it('neighborhood: глибина, ліміт вузлів, пости того самого джерела, поріг', async () => {
    const { repo, feed } = await odesa();
    const a = (await repo.getPost('a'))!;
    const g = await feed.neighborhood(a);
    expect(ids(g.posts)).toEqual(['c', 'b', 'a']); // c досяжний через b
    expect(g.links.length).toBeGreaterThanOrEqual(2);
    expect(g.links.every(l => l.source !== 'c')).toBe(true); // раніший — source
    expect(ids((await feed.neighborhood(a, { depth: 1 })).posts).sort()).toEqual(['a', 'b']);
    expect(ids((await feed.neighborhood(a, { maxNodes: 1 })).posts)).toEqual(['a']);
    const same = await feed.neighborhood(a, { depth: 1, sameProvider: true });
    expect(ids(same.posts).sort()).toEqual(['a', 'b', 'c']);
    expect(same.links.some(l => l.source === 'a' && l.target === 'c')).toBe(true);
    const all = await feed.neighborhood(a, { sameProvider: true });
    expect(ids((await feed.neighborhood(a, { sameProvider: true, minScore: 1.01 })).posts)).toEqual(['a']);
    const mid = Math.min(...all.links.map(l => l.score)) + 0.001;
    const cut = await feed.neighborhood(a, { sameProvider: true, minScore: mid });
    expect(cut.links.every(l => l.score >= mid)).toBe(true);
    expect(cut.links.length).toBeLessThan(all.links.length);
  });

  it('links: зв’язки між постами набору, без того самого джерела типово', async () => {
    const { repo, feed } = await odesa();
    const posts = await repo.getPosts(['a', 'b', 'c', 'x']);
    const pairs = (await feed.links(posts)).map(l => `${l.source}-${l.target}`).sort();
    expect(pairs).toEqual(['a-b', 'b-c']);
    expect((await feed.links(posts, { sameProvider: true })).length).toBe(3);
  });

  it('видалення старих постів прибирає і їхні зв’язки', async () => {
    const { repo, ingestor } = await odesa();
    expect(repo.links.size).toBe(3);
    await repo.insertPosts([mkPost('old', 'nv', 'Вибух на нафтобазі в Одесі', 60 * 24 * 10)]);
    await ingestor.prune();
    expect(await repo.getPost('old')).toBeNull();
    expect(repo.links.size).toBe(3);
  });
});

describe('воркер', () => {
  it('warmUp дораховує зв’язки постів без них, не дублюючи вже збережені', async () => {
    const repo = new MemoryRepo();
    // пости, збережені до появи зв’язків: зв’язків немає, linked_at — порожній
    await repo.insertPosts([
      mkPost('a', 'pravda', 'У Києві дрони атакували енергетичний об’єкт', 30),
      mkPost('b', 'suspilne', 'Дрони атакували енергетичний об’єкт у Києві', 20),
    ]);
    const bus = new MemoryBus();
    const first = new Ingestor(repo, bus, { log: quiet });
    expect(await first.warmUp()).toEqual({ indexed: 2, linked: 2 });
    expect([...repo.links.keys()]).toEqual(['a|b']);
    expect(await repo.unlinkedSince(new Date(0).toISOString())).toEqual(new Set());
    // перезапуск: усе вже опрацьовано
    const second = new Ingestor(repo, bus, { log: quiet });
    expect(await second.warmUp()).toEqual({ indexed: 2, linked: 0 });
    await second.ingest([mkPost('c', 'nv', 'Дрони атакували енергетичний об’єкт у Києві вночі', 10)]);
    expect([...repo.links.keys()].sort()).toEqual(['a|b', 'a|c', 'b|c']);
  });

  it('якщо зберегти зв’язки не вдалося, пост однаково йде в стрічку, а зв’язки — з наступною спробою', async () => {
    const repo = new MemoryRepo();
    const bus = new MemoryBus();
    const seen: string[][] = [];
    bus.subscribe(x => seen.push(x));
    const ingestor = new Ingestor(repo, bus, { log: quiet });
    const save = vi.spyOn(repo, 'saveLinks').mockRejectedValueOnce(new Error('db down'));
    await ingestor.ingest([mkPost('a', 'pravda', 'У Києві дрони атакували енергетичний об’єкт', 30), mkPost('b', 'suspilne', 'Дрони атакували енергетичний об’єкт у Києві', 20)]);
    expect(seen).toEqual([['a', 'b']]);
    expect(repo.links.size).toBe(0);
    save.mockRestore();
    await ingestor.prune();
    expect([...repo.links.keys()]).toEqual(['a|b']);
    expect((await repo.unlinkedSince(new Date(0).toISOString())).size).toBe(0);
  });

  it('API отримує нові пости через канал і розсилає підписникам', async () => {
    const { ingestor, feed } = setup();
    const got: string[] = [];
    feed.subscribe(posts => got.push(...ids(posts)));
    await ingestor.ingest([mkPost('n2', 'nv', 'Друга', 1), mkPost('n1', 'nv', 'Перша', 2)]);
    await vi.waitFor(() => expect(got).toEqual(['n1', 'n2']));
  });

  it('id для NOTIFY діляться на пачки в межах ліміту', () => {
    const many = Array.from({ length: 1000 }, (_, i) => `post-${String(i).padStart(10, '0')}`);
    const parts = chunkIds(many);
    expect(parts.flat()).toEqual(many);
    expect(parts.every(p => JSON.stringify(p).length <= 7000)).toBe(true);
    expect(chunkIds([])).toEqual([]);
  });

  it('eachLimit: не більше limit одночасно', async () => {
    let active = 0, peak = 0;
    await eachLimit([...Array(20).keys()], 3, async () => { active++; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, 2)); active--; });
    expect(peak).toBe(3);
  });

  it('пауза після помилок: подвоєння до межі, Retry-After', () => {
    const m = 60_000, max = 3_600_000;
    expect([1, 2, 3, 4, 10].map(n => backoffMs(n, m, max))).toEqual([m, 2 * m, 4 * m, 8 * m, max]);
    expect(backoffMs(1, m, max, 5 * m)).toBe(5 * m);
    expect(backoffMs(1, m, max, 10 * max)).toBe(max);
  });

  it('черга: одночасно обробляється не більше concurrency джерел, разом із записом', async () => {
    const { repo, ingestor } = setup();
    let active = 0, peak = 0;
    const step = async () => { peak = Math.max(peak, active); await new Promise(r => setTimeout(r, 2)); };
    vi.spyOn(ingestor, 'ingest').mockImplementation(async () => { await step(); active--; return []; });
    const providers = Array.from({ length: 20 }, (_, i) => ({ id: `s${i}` })) as Provider[];
    const poll = startPolling(ingestor, repo, providers, {
      intervalMs: 60_000, concurrency: 3, log: quiet,
      load: async () => { active++; await step(); return { posts: [], notModified: false, cache: {} }; },
    });
    await poll.first;
    poll.stop();
    expect(peak).toBe(3);
    expect(Object.values(poll.status).every(s => s.ok)).toBe(true);
  });

  it('опитуються лише джерела з дашбордів; додане — після перевірки, прибране — більше ні', async () => {
    vi.useFakeTimers();
    try {
      const { repo, ingestor } = setup();
      const calls: Record<string, number> = {};
      let ids = ['pravda'], fail = false;
      const poll = startPolling(ingestor, repo, [{ id: 'pravda' }, { id: 'nv' }, { id: 'npr' }] as Provider[], {
        intervalMs: 60_000, concurrency: 3, jitter: 0, activeEveryMs: 15_000, log: quiet,
        active: async () => { if (fail) throw new Error('db down'); return new Set(ids); },
        load: async (p, cache) => { calls[p.id] = (calls[p.id] ?? 0) + 1; return { posts: [], notModified: true, cache }; },
      });
      await poll.first;
      expect(calls).toEqual({ pravda: 1 });
      ids = ['pravda', 'nv'];
      await vi.advanceTimersByTimeAsync(15_000);
      expect(calls).toEqual({ pravda: 1, nv: 1 });
      // база недоступна — діє останній відомий перелік
      fail = true;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(calls).toEqual({ pravda: 2, nv: 2 });
      fail = false; ids = ['nv'];
      await vi.advanceTimersByTimeAsync(180_000);
      expect(calls.pravda).toBe(2);
      expect(calls.nv).toBe(5);
      expect(calls.npr).toBeUndefined();
      poll.stop();
    } finally { vi.useRealTimers(); }
  });

  it('власний інтервал джерела: рідше за загальний, але не частіше', async () => {
    vi.useFakeTimers();
    try {
      const { repo, ingestor } = setup();
      const calls: Record<string, number> = {};
      const providers = [{ id: 'pravda' }, { id: 'suspilne', pollMinutes: 15 }, { id: 'nv', pollMinutes: 15 }, { id: 'npr', pollMinutes: 1 }] as Provider[];
      const poll = startPolling(ingestor, repo, providers, {
        intervalMs: 3 * 60_000, concurrency: 4, jitter: 0, maxBackoffMs: 60 * 60_000, log: quiet,
        load: async (p, cache) => {
          calls[p.id] = (calls[p.id] ?? 0) + 1;
          if (p.id === 'nv') throw new FeedHttpError(403, null, 'nv');
          return { posts: [], notModified: true, cache };
        },
      });
      await poll.first;
      await vi.advanceTimersByTimeAsync(15 * 60_000);
      expect(calls).toEqual({ pravda: 6, suspilne: 2, nv: 2, npr: 6 });
      // після другої відмови пауза подвоюється від власного інтервалу
      const st = (await repo.providerStatus()).nv;
      expect(Date.parse(st.nextRun!) - Date.parse(st.lastRun!)).toBe(30 * 60_000);
      poll.stop();
    } finally { vi.useRealTimers(); }
  });

  it('опитування: власний розклад джерел, пауза після збоїв, незмінені стрічки не зберігаються', async () => {
    vi.useFakeTimers();
    try {
      const { repo, ingestor } = setup();
      const ingest = vi.spyOn(ingestor, 'ingest');
      const calls: Record<string, number> = {};
      const providers = [{ id: 'pravda' }, { id: 'nv' }] as Provider[];
      const poll = startPolling(ingestor, repo, providers, {
        intervalMs: 60_000, concurrency: 2, jitter: 0, maxBackoffMs: 200_000, log: quiet,
        load: async (p, cache) => {
          calls[p.id] = (calls[p.id] ?? 0) + 1;
          if (p.id === 'nv') throw new FeedHttpError(500, null, 'nv');
          // перший раз — стрічка з постом, далі — «не змінилася»
          return cache.etag ? { posts: [], notModified: true, cache } : { posts: [mkPost('z1', 'pravda', 'Новина', 1)], notModified: false, cache: { etag: 'v1' } };
        },
      });
      await poll.first;
      let st = await repo.providerStatus();
      expect(st.pravda).toMatchObject({ ok: true, ingested: 1, failures: 0 });
      expect(st.nv).toMatchObject({ ok: false, lastError: 'nv: HTTP 500', failures: 1 });
      const t0 = Date.parse(st.nv.lastRun!);
      expect(Date.parse(st.nv.nextRun!) - t0).toBe(60_000);

      await vi.advanceTimersByTimeAsync(60_000);   // обидва — вдруге; nv: пауза 2 хв
      await vi.advanceTimersByTimeAsync(60_000);   // pravda — втретє; nv чекає
      expect(calls).toEqual({ pravda: 3, nv: 2 });
      await vi.advanceTimersByTimeAsync(60_000);   // nv — втретє; пауза 4 хв, але не більше 200 с
      st = await repo.providerStatus();
      expect(st.nv.failures).toBe(3);
      expect(Date.parse(st.nv.nextRun!) - Date.parse(st.nv.lastRun!)).toBe(200_000);
      // незмінена стрічка не йде в запис
      expect(ingest).toHaveBeenCalledTimes(1);
      expect(st.pravda.ingested).toBe(1);
      poll.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('оригінал і поширення історії', () => {
  it('spread: від оригіналу в порядку публікації; кеш і розміри', async () => {
    const { repo, ingestor, feed } = setup();
    await ingestor.ingest([
      mkPost('o1', 'pravda', 'Вибух на нафтобазі в Одесі, пожежу гасять рятувальники', 40),
      mkPost('o2', 'suspilne', 'Вибух на нафтобазі в Одесі: пожежу гасять рятувальники', 35),
      mkPost('o3', 'nv', 'Рятувальники гасять пожежу на нафтобазі в Одесі після вибуху', 30),
      mkPost('z1', 'nv', 'Уряд ухвалив програму підтримки фермерів', 20),
    ]);
    const [o1, o3, z1] = await Promise.all(['o1', 'o3', 'z1'].map(async id => (await repo.getPost(id))!));
    expect(await feed.origin(o1)).toMatchObject({ kind: 'original', alone: false });
    const t = await feed.origin(o3);
    expect(t.kind === 'copy' && t.origin.id).toBe('o1');

    const s = await feed.spread(o3);
    expect(s).toMatchObject({ rootId: 'o1', selectedId: 'o3' });
    expect(s.nodes.map(n => n.post.id)).toEqual(['o1', 'o2', 'o3']);
    expect(s.nodes.slice(1).every(n => n.parent && n.score >= 0.4)).toBe(true);

    expect(feed.cachedSpread(o3)).toBe(feed.cachedSpread(o3));
    expect(await feed.spreadSizes([o1, o3, z1])).toEqual({ o1: 3, o3: 3, z1: 1 });
    expect(await feed.spreadSizes([])).toEqual({});
  });
});
