// Перевірка PgRepo на справжній PostgreSQL. Запускається, якщо задано TEST_DATABASE_URL.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import { providers } from '@news/core';
import { migrate } from '../src/migrate';
import { PgRepo } from '../src/repo';
import { FeedService } from '../src/feed';
import { Ingestor } from '../src/ingest';
import { MemoryBus, PgBus } from '../src/bus';
import { mkPost } from './helpers';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('PgRepo (PostgreSQL)', () => {
  let pool: pg.Pool;
  let repo: PgRepo;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await migrate(pool);
    repo = new PgRepo(pool);
    await repo.syncProviders(providers);
  });
  afterAll(() => pool?.end());

  it('міграції ідемпотентні й підключають pgvector', async () => {
    expect(await migrate(pool)).toEqual([]);
    const { rows } = await pool.query(`SELECT 1 FROM pg_extension WHERE extname = 'vector'`);
    expect(rows).toHaveLength(1);
  });

  it('вставка без дублікатів, вибірка, видалення старих', async () => {
    const ingestor = new Ingestor(repo, new MemoryBus());
    const first = await ingestor.ingest([mkPost('p1', 'pravda', 'У Києві дрони', 30), mkPost('p2', 'nv', 'Дрони у Києві', 20)]);
    expect(first.map(p => p.id)).toEqual(['p1', 'p2']);
    expect(await repo.insertPosts([mkPost('p1', 'pravda', 'У Києві дрони', 30)])).toEqual([]);
    expect((await repo.listPosts({ q: "ДРОНИ у" })).map(p => p.id)).toEqual(['p2']);
    expect((await repo.listPosts({ q: '100%' })).map(p => p.id)).toEqual([]);
    expect((await repo.listPosts({ since: new Date(Date.now() - 25 * 60_000).toISOString() })).map(p => p.id)).toEqual(['p2']);
    const list = await repo.listPosts({ providerIds: ['nv'] });
    expect(list.map(p => p.id)).toEqual(['p2']);
    expect(list[0].locations).toEqual(['kyiv']);
    await repo.insertPosts([mkPost('old', 'nv', 'Стара', 60 * 24 * 30)]);
    expect(await repo.deleteOlderThan(new Date(Date.now() - 86_400_000).toISOString())).toEqual(['old']);
    // зв’язок збережено одразу; новий воркер нічого не дораховує
    const feed = new FeedService(repo, new MemoryBus());
    expect((await feed.related((await repo.getPost('p1'))!)).map(r => r.post.id)).toEqual(['p2']);
    const warm = new Ingestor(repo, new MemoryBus());
    expect(await warm.warmUp()).toEqual({ indexed: 2, linked: 0 });
  });

  it('зв’язки: збереження, сусіди, зв’язки набору, дорахунок неопрацьованих, каскадне видалення', async () => {
    await repo.insertPosts([
      mkPost('q1', 'pravda', 'Вибух на нафтобазі в Одесі, пожежу гасять рятувальники', 30),
      mkPost('q2', 'suspilne', 'Вибух на нафтобазі в Одесі', 25),
      mkPost('q3', 'pravda', 'Нафтобаза в Одесі: рятувальники гасять пожежу після вибуху', 20),
    ]);
    expect([...await repo.unlinkedSince(new Date(0).toISOString())].sort()).toEqual(['q1', 'q2', 'q3']);
    const ingestor = new Ingestor(repo, new MemoryBus());
    expect((await ingestor.warmUp()).linked).toBe(3);
    expect((await repo.unlinkedSince(new Date(0).toISOString())).size).toBe(0);
    const near = await repo.neighbours(['q1'], { minScore: 0, sameProvider: true, limit: 10 });
    expect(near.map(n => n.post.id).sort()).toEqual(['q2', 'q3']);
    expect(near[0].post.locations).toEqual(['odesa']);
    expect(near[0].score).toBeGreaterThanOrEqual(near[1].score);
    expect((await repo.neighbours(['q1'], { minScore: 0, sameProvider: false, limit: 10 })).map(n => n.post.id)).toEqual(['q2']);
    expect((await repo.neighbours(['q1'], { minScore: 0, sameProvider: true, limit: 1 }))).toHaveLength(1);
    expect((await repo.neighbours(['q1', 'q3'], { minScore: 0, sameProvider: false, providerIds: ['suspilne'], limit: 10 })).map(n => n.center)).toEqual(['q1', 'q3']);
    // період: лише дописи, опубліковані в межах since/until
    const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
    expect((await repo.neighbours(['q1'], { minScore: 0, sameProvider: true, limit: 10, since: ago(22) })).map(n => n.post.id)).toEqual(['q3']);
    expect((await repo.neighbours(['q1'], { minScore: 0, sameProvider: true, limit: 10, until: ago(22) })).map(n => n.post.id)).toEqual(['q2']);
    // близькість джерел: лише пари різних джерел, a < b, хто раніше і середнє відставання
    const aff = await repo.providerAffinity({ providerIds: ['pravda', 'suspilne'], since: ago(60), until: ago(0), minScore: 0 });
    expect(aff.posts).toEqual({ pravda: 3, suspilne: 1 }); // ще p1 з попереднього тесту
    expect(aff.pairs).toHaveLength(1);
    expect(aff.pairs[0]).toMatchObject({ a: 'pravda', b: 'suspilne', links: 2, aLinked: 2, bLinked: 1, aFirst: 1 });
    expect(aff.pairs[0].lagMinutes).toBeCloseTo(5, 0);
    const among = await repo.linksAmong(['q1', 'q2', 'q3'], { minScore: 0, sameProvider: true });
    expect(among.map(l => `${l.source}-${l.target}`).sort()).toEqual(['q1-q2', 'q1-q3', 'q2-q3']);
    expect(typeof among[0].score).toBe('number');
    // повторне збереження не дублює; зв’язок з неіснуючим постом пропускається
    await repo.saveLinks([...among, { source: 'q1', target: 'nope', score: 0.5, sameProvider: false }], []);
    expect(await repo.linksAmong(['q1', 'q2', 'q3'], { minScore: 0, sameProvider: true })).toHaveLength(3);
    await pool.query(`DELETE FROM posts WHERE id = 'q2'`);
    expect(await repo.linksAmong(['q1', 'q2', 'q3'], { minScore: 0, sameProvider: true })).toHaveLength(1);
  });

  it('провайдери збережених дашбордів — без повторів', async () => {
    const mk = (list: string[]) => repo.createDashboard({ name: 'D', providers: list, isPublic: false }, 'pg-owner-token-01');
    const made = [await mk(['babel', 'nv']), await mk(['nv', 'lb'])];
    expect((await repo.dashboardProviderIds()).sort()).toEqual(['babel', 'lb', 'nv']);
    for (const d of made) await repo.deleteDashboard(d.id, 'pg-owner-token-01');
    expect(await repo.dashboardProviderIds()).toEqual([]);
  });

  it('стан джерел', async () => {
    const st = { ok: false, lastRun: '2026-01-01T00:00:00.000Z', lastError: 'HTTP 500', ingested: 7, nextRun: '2026-01-01T00:04:00.000Z', failures: 3 };
    await repo.saveProviderStatus('pravda', st);
    expect((await repo.providerStatus()).pravda).toEqual(st);
  });

  it('канал подій: NOTIFY від воркера доходить до API', async () => {
    const listener = new PgBus(pool, url!, { info: () => {}, warn: () => {} });
    await listener.listen();
    const got: string[] = [];
    listener.subscribe(x => got.push(...x));
    const many = Array.from({ length: 600 }, (_, i) => `id-${i}`);
    await new PgBus(pool, url!).publish(many);
    await vi.waitFor(() => expect(got).toEqual(many));
    await listener.close();
  });

  it('ловці: власник, ліміт, зміна, видалення разом із дашбордом', async () => {
    const [me, other] = ['owner-token-aaaaaaaa', 'owner-token-bbbbbbbb'];
    const input = { name: 'Дрони', kind: 'context' as const, query: 'дрон', minCount: 3, color: '#e11d48', background: '#101828' };
    const d = await repo.createDashboard({ name: 'A', providers: ['pravda'], isPublic: true }, me);
    const c = (await repo.createCatcher(d.id, input, me, 2))!;
    expect(c).toMatchObject({ ...input, dashboardId: d.id });
    await repo.createCatcher(d.id, { ...input, name: 'Другий' }, me, 2);
    expect(await repo.createCatcher(d.id, input, me, 2)).toBeNull();
    expect(await repo.createCatcher(d.id, input, other, 2)).not.toBeNull();
    expect((await repo.listCatchers(d.id, me)).map(x => x.name)).toEqual(['Дрони', 'Другий']);
    expect(await repo.updateCatcher(c.id, input, other)).toBeNull();
    expect(await repo.updateCatcher(c.id, { ...input, background: null }, me)).toEqual({ ...c, background: null });
    expect(await repo.deleteCatcher(c.id, other)).toBe(false);
    // чужа спроба видалити дашборд ловців не чіпає
    expect(await repo.deleteDashboard(d.id, other)).toBe(false);
    expect(await repo.listCatchers(d.id, me)).toHaveLength(2);
    expect(await repo.deleteDashboard(d.id, me)).toBe(true);
    expect([...await repo.listCatchers(d.id, me), ...await repo.listCatchers(d.id, other)]).toEqual([]);
  });

  it('дашборди: власник, публічність', async () => {
    const d = await repo.createDashboard({ name: 'A', providers: ['pravda'], isPublic: false }, 'owner-token-aaaaaaaa');
    expect(await repo.getDashboard(d.id, 'owner-token-bbbbbbbb')).toBeNull();
    await repo.updateDashboard(d.id, { name: 'A', providers: ['pravda'], isPublic: true }, 'owner-token-aaaaaaaa');
    expect((await repo.listDashboards('owner-token-bbbbbbbb')).map(x => x.id)).toContain(d.id);
    expect(await repo.deleteDashboard(d.id, 'owner-token-bbbbbbbb')).toBe(false);
    expect(await repo.deleteDashboard(d.id, 'owner-token-aaaaaaaa')).toBe(true);
  });
});
