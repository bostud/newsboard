// Перевірка PgRepo на справжній PostgreSQL. Запускається, якщо задано TEST_DATABASE_URL.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import { providers } from '@news/core';
import { migrate } from '../src/migrate';
import { MemoryRepo, PgRepo } from '../src/repo';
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

  it('зв’язки персон: збереження, вибірка, пошук, історія довша за пости, видалення', async () => {
    const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
    await new Ingestor(repo, new MemoryBus()).backfillPersons();
    await repo.insertPosts([
      mkPost('l1', 'pravda', 'Зеленський, Трамп і Путін: переговори про перемир’я', 30),
      mkPost('l2', 'nv', 'Трамп і Путін: телефонна розмова', 120),
      mkPost('l3', 'nv', 'Зеленський виступив', 100),
    ]);
    expect((await repo.postsWithoutPersons(ago(300), 10)).map(p => p.id)).toEqual(['l1', 'l3', 'l2']);
    expect((await repo.postsWithoutPersons(ago(300), 1)).map(p => p.id)).toEqual(['l1']);
    const ingestor = new Ingestor(repo, new MemoryBus());
    expect(await ingestor.backfillPersons()).toBe(3);
    expect(await ingestor.backfillPersons()).toBe(0);

    const ids = async (q: object) => (await repo.linkedPosts({ limit: 10, ...q })).map(p => p.id);
    expect(await ids({})).toEqual(['l1', 'l2']);
    expect(await ids({ limit: 1 })).toEqual(['l1']);
    expect(await ids({ q: 'ПЕРЕГОВОРІВ' })).toEqual(['l1']);
    expect(await ids({ q: 'переговори розмова' })).toEqual([]);
    expect(await ids({ q: "100%_'" })).toEqual([]);
    const topic = (await repo.linkedPosts({ limit: 1 }))[0].topics.find(t => t.name === 'Переговори')!.id;
    expect(await ids({ topic })).toEqual(['l1']);
    expect(await ids({ topic: 'noun:немає' })).toEqual([]);
    expect(await ids({ providerIds: ['nv'] })).toEqual(['l2']);
    expect(await ids({ since: ago(60) })).toEqual(['l1']);
    expect(await ids({ until: ago(60) })).toEqual(['l2']);
    expect(await ids({ person: 'zelensky' })).toEqual(['l1']);
    expect(await ids({ person: 'putin', other: 'trump' })).toEqual(['l1', 'l2']);
    expect(await ids({ person: 'putin', other: 'zelensky' })).toEqual(['l1']);

    // той самий допис, що й у пам’яті: пари, теми, оригінал
    const memory = new MemoryRepo();
    await memory.insertPosts((await repo.listPosts({ since: ago(300) })).filter(p => p.id.startsWith('l')));
    await new Ingestor(memory, new MemoryBus()).backfillPersons();
    expect(await repo.linkedPosts({ limit: 10 })).toEqual(await memory.linkedPosts({ limit: 10 }));
    const byName = (a: { name: string }, b: { name: string }) => (a.name < b.name ? -1 : 1);
    expect((await repo.linkedPersons({})).sort(byName)).toEqual((await memory.linkedPersons({})).sort(byName));
    expect((await repo.linkedPersons({ q: 'переговори' })).every(p => p.posts === 1)).toBe(true);

    // повторне збереження не дублює
    await repo.savePersonLinks(await repo.linkedPosts({ limit: 10 }), []);
    const history = async () => (await pool.query('SELECT person_a, person_b, topic, title, url FROM person_link_history ORDER BY published_at DESC, a_id, b_id')).rows;
    expect(await history()).toHaveLength(4);
    expect((await history())[3]).toMatchObject({ person_a: 'Володимир Путін', person_b: 'Дональд Трамп', title: 'Трамп і Путін: телефонна розмова', url: 'https://x/l2' });

    // пости видалено — історія лишається, доки не мине її власний період
    await pool.query(`DELETE FROM posts WHERE id IN ('l1', 'l2', 'l3')`);
    expect(await ids({})).toEqual(['l1', 'l2']);
    expect(await repo.deletePersonLinksBefore(ago(60))).toBe(1);
    expect(await ids({})).toEqual(['l1']);
    expect(await history()).toHaveLength(3);
    expect(await repo.deletePersonLinksBefore(ago(0))).toBe(1);
    expect((await pool.query('SELECT 1 FROM person_links')).rows).toEqual([]);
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

  it('рейтинги: зірочки, копія, порядок, провайдери, каскадне видалення', async () => {
    const [me, other, third] = ['owner-token-aaaaaaaa', 'owner-token-bbbbbbbb', 'owner-token-cccccccc'];
    const mk = (name: string, list: string[], token: string, extra = {}) => repo.createDashboard({ name, providers: list, isPublic: true, ...extra }, token);
    const low = await mk('Нижчий', ['pravda', 'nv'], me);
    const high = await mk('Вищий', ['nv'], me);
    expect(low.rating).toEqual({ points: 0, votes: 0, copies: 0, mine: null });
    await repo.rateDashboard(low.id, 1, other);
    expect((await repo.rateDashboard(low.id, 3, other))!.rating).toEqual({ points: 0.6, votes: 1, copies: 0, mine: { stars: 3, copied: false } });
    // свій дашборд оцінити не можна
    expect((await repo.rateDashboard(low.id, 5, me))!.rating).toMatchObject({ points: 0.6, votes: 1, mine: null });
    await repo.rateDashboard(high.id, 2, third);
    const copy = await mk('Копія', ['nv'], other, { isPublic: false, forkedFrom: high.id });
    expect(copy).toMatchObject({ name: 'Копія', mine: true, forkedFrom: high.id, rating: { votes: 0 } });
    // після копіювання оцінка лишається 5 зірочок
    expect((await repo.rateDashboard(high.id, 0, other))!.rating).toEqual({ points: 1.4, votes: 2, copies: 1, mine: { stars: 5, copied: true } });
    // оцінку, поставлену раніше, копіювання піднімає до 5
    const copy2 = await mk('Копія 2', ['nv'], third, { isPublic: false, forkedFrom: high.id });
    expect((await repo.topDashboards(null)).map(d => [d.name, d.rating!.points, d.rating!.copies])).toEqual([['Вищий', 2, 2], ['Нижчий', 0.6, 0]]);
    // автор: один ідентифікатор на всі дашборди, приватні копії у вибірку не потрапляють
    expect([low.authorId, high.authorId === low.authorId, copy.authorId === low.authorId]).toEqual([expect.stringMatching(/^[0-9a-f]{12}$/), true, false]);
    expect((await repo.topDashboards(null, low.authorId)).map(d => d.name)).toEqual(['Вищий', 'Нижчий']);
    expect(await repo.topDashboards(other, copy.authorId)).toEqual([]);
    expect(await repo.topProviders()).toEqual([{ id: 'nv', points: 3, dashboards: 4 }, { id: 'pravda', points: 1, dashboards: 1 }]);
    // зміна дашборда рейтинг зберігає
    expect((await repo.updateDashboard(high.id, { name: 'Вищий', providers: ['nv'], isPublic: true }, me))!.rating!.points).toBe(2);
    for (const [d, t] of [[low, me], [high, me], [copy, other], [copy2, third]] as const) expect(await repo.deleteDashboard(d.id, t)).toBe(true);
    expect((await pool.query('SELECT 1 FROM dashboard_ratings')).rows).toEqual([]);
  });

  it('міграція рейтингів зараховує копії, зроблені раніше', async () => {
    const [me, other] = ['owner-token-aaaaaaaa', 'owner-token-bbbbbbbb'];
    const d = await repo.createDashboard({ name: 'A', providers: ['pravda'], isPublic: true }, me);
    const made = [];
    for (const t of [other, other, me]) made.push([await repo.createDashboard({ name: 'B', providers: ['pravda'], isPublic: false, forkedFrom: d.id }, t), t] as const);
    await pool.query(`DROP TABLE dashboard_ratings; DELETE FROM schema_migrations WHERE name = '005_dashboard_ratings.sql'`);
    expect(await migrate(pool)).toEqual(['005_dashboard_ratings.sql']);
    expect((await repo.getDashboard(d.id, other))!.rating).toEqual({ points: 1, votes: 1, copies: 1, mine: { stars: 5, copied: true } });
    for (const [x, t] of [[d, me] as const, ...made]) await repo.deleteDashboard(x.id, t);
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
