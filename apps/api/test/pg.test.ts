// Перевірка PgRepo на справжній PostgreSQL. Запускається, якщо задано TEST_DATABASE_URL.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { providers } from '@news/core';
import { migrate } from '../src/migrate';
import { PgRepo } from '../src/repo';
import { FeedService } from '../src/feed';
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
    const feed = new FeedService(repo);
    const first = await feed.ingest([mkPost('p1', 'pravda', 'У Києві дрони', 30), mkPost('p2', 'nv', 'Дрони у Києві', 20)]);
    expect(first.map(p => p.id)).toEqual(['p1', 'p2']);
    expect(await repo.insertPosts([mkPost('p1', 'pravda', 'У Києві дрони', 30)])).toEqual([]);
    const list = await repo.listPosts({ providerIds: ['nv'] });
    expect(list.map(p => p.id)).toEqual(['p2']);
    expect(list[0].locations).toEqual(['kyiv']);
    await repo.insertPosts([mkPost('old', 'nv', 'Стара', 60 * 24 * 30)]);
    expect(await repo.deleteOlderThan(new Date(Date.now() - 86_400_000).toISOString())).toEqual(['old']);
    const warm = new FeedService(repo);
    await warm.warmUp();
    expect(warm.index.related('p1').map(r => r.post.id)).toEqual(['p2']);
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
