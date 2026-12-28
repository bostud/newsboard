// Сховище: інтерфейс + реалізації для PostgreSQL і для пам'яті (тести).
// Пости і зв’язки пише воркер, API лише читає (крім дашбордів).
import { createHash, randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Dashboard, Post, Provider, ScoredLink } from '@news/core';

export interface ListQuery {
  providerIds?: string[] | null; limit?: number; before?: string | null;
  /** Лише пости, опубліковані від цього часу (ISO) */
  since?: string | null;
  /** Пошук у заголовку або тексті: без урахування регістру; будь-який апостроф збігається з будь-яким */
  q?: string | null;
}

const APOSTROPHES = /['’ʼ`]/g;
/** Шаблон ILIKE: % і _ із запиту — звичайні символи, апостроф — будь-який один символ */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, c => `\\${c}`).replace(APOSTROPHES, '_')}%`;
/** Те саме для сховища в пам’яті */
export const textMatcher = (q: string) => {
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(APOSTROPHES, "['’ʼ`]"), 'iu');
  return (p: Post) => re.test(p.title) || re.test(p.summary);
};
export interface DashboardInput { name: string; providers: string[]; isPublic: boolean; forkedFrom?: string | null }
/** Стан збору джерела: пише воркер, показує API */
export interface ProviderStatus {
  ok: boolean | null; lastRun: string | null; lastError: string | null; ingested: number;
  /** Коли наступне опитування; помилок поспіль (після них опитування рідшає) */
  nextRun: string | null; failures: number;
}
export interface LinkQuery { minScore: number; sameProvider: boolean }
export interface NeighbourQuery extends LinkQuery { providerIds?: string[] | null; limit: number }
/** Споріднений пост для одного з запитаних постів (center) */
export interface Neighbour { center: string; post: Post; score: number }

export interface Repo {
  syncProviders(list: Provider[]): Promise<void>;
  /** Зберігає пости, повертає лише ті, яких ще не було. */
  insertPosts(posts: Post[]): Promise<Post[]>;
  listPosts(q: ListQuery): Promise<Post[]>;
  getPost(id: string): Promise<Post | null>;
  getPosts(ids: string[]): Promise<Post[]>;
  postsSince(iso: string): Promise<Post[]>;
  /** Видаляє старі пости (і їхні зв’язки), повертає їхні id. */
  deleteOlderThan(iso: string): Promise<string[]>;

  /** Зберігає зв’язки (повтори ігноруються) і позначає пости як опрацьовані — однією транзакцією. */
  saveLinks(links: ScoredLink[], linkedIds: string[]): Promise<void>;
  /** id постів від iso, для яких зв’язки ще не пораховано. */
  unlinkedSince(iso: string): Promise<Set<string>>;
  /** До limit найсхожіших споріднених для кожного з ids (найсхожіші першими). */
  neighbours(ids: string[], q: NeighbourQuery): Promise<Neighbour[]>;
  /** Зв’язки між постами набору. */
  linksAmong(ids: string[], q: LinkQuery): Promise<ScoredLink[]>;

  providerStatus(): Promise<Record<string, ProviderStatus>>;
  saveProviderStatus(id: string, s: ProviderStatus): Promise<void>;

  /** Провайдери, що є хоча б в одному збереженому дашборді. */
  dashboardProviderIds(): Promise<string[]>;
  listDashboards(ownerToken: string | null): Promise<Dashboard[]>;
  getDashboard(id: string, ownerToken: string | null): Promise<Dashboard | null>;
  createDashboard(input: DashboardInput, ownerToken: string): Promise<Dashboard>;
  updateDashboard(id: string, input: DashboardInput, ownerToken: string): Promise<Dashboard | null>;
  deleteDashboard(id: string, ownerToken: string): Promise<boolean>;
}

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
const newDashboardId = () => randomUUID().replace(/-/g, '').slice(0, 12);

// ---------- PostgreSQL ----------
const POST_COLS = `id, provider_id, title, summary, url, published_at, ingested_at, lang, categories, locations`;
const toPost = (r: any): Post => ({
  id: r.id, providerId: r.provider_id, title: r.title, summary: r.summary, url: r.url,
  publishedAt: new Date(r.published_at).toISOString(), ingestedAt: new Date(r.ingested_at).toISOString(),
  lang: r.lang, categories: r.categories, locations: r.locations,
});
const P_COLS = POST_COLS.split(', ').map(c => `p.${c}`).join(', ');
const toLink = (r: any): ScoredLink => ({ source: r.source, target: r.target, score: r.score, sameProvider: r.same_provider });
const byScore = (a: { score: number; post: Post }, b: { score: number; post: Post }) => b.score - a.score || a.post.id.localeCompare(b.post.id);
const toDashboard = (r: any, ownerHash: string | null): Dashboard => ({
  id: r.id, name: r.name, providers: r.providers, isPublic: r.is_public, isPreset: false,
  forkedFrom: r.forked_from, createdAt: new Date(r.created_at).toISOString(), mine: ownerHash != null && r.owner_hash === ownerHash,
});

export class PgRepo implements Repo {
  constructor(private pool: pg.Pool, private dashboardsLimit = 200) {}

  async syncProviders(list: Provider[]) {
    for (const p of list) {
      await this.pool.query(
        `INSERT INTO providers (id, name, kind, url, site, lang, country) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET name=$2, kind=$3, url=$4, site=$5, lang=$6, country=$7, updated_at=now()`,
        [p.id, p.name, p.kind, p.url, p.site, p.lang, p.country]);
    }
  }

  async insertPosts(posts: Post[]) {
    if (!posts.length) return [];
    const { rows } = await this.pool.query(
      `INSERT INTO posts (${POST_COLS})
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(id text, provider_id text, title text, summary text, url text,
         published_at timestamptz, ingested_at timestamptz, lang text, categories text[], locations text[])
       ON CONFLICT (id) DO NOTHING
       RETURNING ${POST_COLS}`,
      [JSON.stringify(posts.map(p => ({
        id: p.id, provider_id: p.providerId, title: p.title, summary: p.summary, url: p.url,
        published_at: p.publishedAt, ingested_at: p.ingestedAt, lang: p.lang, categories: p.categories, locations: p.locations,
      })))]);
    return rows.map(toPost).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  }

  async listPosts({ providerIds = null, limit = 200, before = null, since = null, q = null }: ListQuery) {
    const { rows } = await this.pool.query(
      `SELECT ${POST_COLS} FROM posts
       WHERE ($1::text[] IS NULL OR provider_id = ANY($1)) AND ($2::timestamptz IS NULL OR published_at < $2)
         AND ($4::timestamptz IS NULL OR published_at >= $4)
         AND ($5::text IS NULL OR title ILIKE $5 OR summary ILIKE $5)
       ORDER BY published_at DESC LIMIT $3`,
      [providerIds, before, limit, since, q ? likePattern(q) : null]);
    return rows.map(toPost);
  }

  async getPost(id: string) {
    const { rows } = await this.pool.query(`SELECT ${POST_COLS} FROM posts WHERE id = $1`, [id]);
    return rows[0] ? toPost(rows[0]) : null;
  }

  async getPosts(ids: string[]) {
    if (!ids.length) return [];
    const { rows } = await this.pool.query(`SELECT ${POST_COLS} FROM posts WHERE id = ANY($1)`, [ids]);
    return rows.map(toPost);
  }

  async postsSince(iso: string) {
    const { rows } = await this.pool.query(`SELECT ${POST_COLS} FROM posts WHERE published_at >= $1 ORDER BY published_at`, [iso]);
    return rows.map(toPost);
  }

  async saveLinks(links: ScoredLink[], linkedIds: string[]) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (links.length) {
        // пост міг зникнути (очищення старих) між підрахунком і збереженням: такі пари пропускаємо
        await client.query(
          `INSERT INTO post_links (source, target, score, same_provider)
           SELECT x.source, x.target, x.score, x.same_provider
           FROM jsonb_to_recordset($1::jsonb) AS x(source text, target text, score real, same_provider boolean)
           WHERE EXISTS (SELECT 1 FROM posts WHERE id = x.source) AND EXISTS (SELECT 1 FROM posts WHERE id = x.target)
           ON CONFLICT (source, target) DO NOTHING`,
          [JSON.stringify(links.map(l => ({ source: l.source, target: l.target, score: l.score, same_provider: l.sameProvider })))]);
      }
      if (linkedIds.length) await client.query('UPDATE posts SET linked_at = now() WHERE id = ANY($1) AND linked_at IS NULL', [linkedIds]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  async unlinkedSince(iso: string) {
    const { rows } = await this.pool.query('SELECT id FROM posts WHERE linked_at IS NULL AND published_at >= $1', [iso]);
    return new Set<string>(rows.map(r => r.id));
  }

  async neighbours(ids: string[], { minScore, sameProvider, providerIds = null, limit }: NeighbourQuery) {
    if (!ids.length) return [];
    const { rows } = await this.pool.query(
      `WITH l AS (
         SELECT source AS center, target AS other, score, same_provider FROM post_links WHERE source = ANY($1) AND score >= $2
         UNION ALL
         SELECT target, source, score, same_provider FROM post_links WHERE target = ANY($1) AND score >= $2
       ), r AS (
         SELECT l.center, l.score, ${P_COLS}, row_number() OVER (PARTITION BY l.center ORDER BY l.score DESC, p.id) AS rn
         FROM l JOIN posts p ON p.id = l.other
         WHERE ($3 OR NOT l.same_provider) AND ($4::text[] IS NULL OR p.provider_id = ANY($4))
       )
       SELECT * FROM r WHERE rn <= $5 ORDER BY center, rn`,
      [ids, minScore, sameProvider, providerIds, limit]);
    return rows.map(r => ({ center: r.center, post: toPost(r), score: r.score }));
  }

  async linksAmong(ids: string[], { minScore, sameProvider }: LinkQuery) {
    if (ids.length < 2) return [];
    const { rows } = await this.pool.query(
      `SELECT source, target, score, same_provider FROM post_links
       WHERE source = ANY($1) AND target = ANY($1) AND score >= $2 AND ($3 OR NOT same_provider)`,
      [ids, minScore, sameProvider]);
    return rows.map(toLink);
  }

  async providerStatus() {
    const { rows } = await this.pool.query(
      `SELECT id, status_ok, status_last_run, status_error, status_ingested, status_next_run, status_failures
       FROM providers WHERE status_last_run IS NOT NULL`);
    return Object.fromEntries(rows.map(r => [r.id, {
      ok: r.status_ok, lastRun: new Date(r.status_last_run).toISOString(), lastError: r.status_error, ingested: r.status_ingested,
      nextRun: r.status_next_run ? new Date(r.status_next_run).toISOString() : null, failures: r.status_failures,
    }]));
  }

  async saveProviderStatus(id: string, s: ProviderStatus) {
    await this.pool.query(
      `UPDATE providers SET status_ok = $2, status_last_run = $3, status_error = $4, status_ingested = $5,
         status_next_run = $6, status_failures = $7 WHERE id = $1`,
      [id, s.ok, s.lastRun, s.lastError, s.ingested, s.nextRun, s.failures]);
  }

  async deleteOlderThan(iso: string) {
    const { rows } = await this.pool.query('DELETE FROM posts WHERE published_at < $1 RETURNING id', [iso]);
    return rows.map(r => r.id);
  }

  async dashboardProviderIds() {
    const { rows } = await this.pool.query('SELECT DISTINCT unnest(providers) AS id FROM dashboards');
    return rows.map(r => r.id as string);
  }

  async listDashboards(ownerToken: string | null) {
    const h = ownerToken ? hashToken(ownerToken) : null;
    const { rows } = await this.pool.query(
      `SELECT * FROM dashboards WHERE is_public OR owner_hash = $1 ORDER BY created_at DESC LIMIT $2`, [h, this.dashboardsLimit]);
    return rows.map(r => toDashboard(r, h));
  }

  async getDashboard(id: string, ownerToken: string | null) {
    const h = ownerToken ? hashToken(ownerToken) : null;
    const { rows } = await this.pool.query(`SELECT * FROM dashboards WHERE id = $1 AND (is_public OR owner_hash = $2)`, [id, h]);
    return rows[0] ? toDashboard(rows[0], h) : null;
  }

  async createDashboard(input: DashboardInput, ownerToken: string) {
    const h = hashToken(ownerToken);
    const { rows } = await this.pool.query(
      `INSERT INTO dashboards (id, name, providers, is_public, owner_hash, forked_from) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [newDashboardId(), input.name, input.providers, input.isPublic, h, input.forkedFrom ?? null]);
    return toDashboard(rows[0], h);
  }

  async updateDashboard(id: string, input: DashboardInput, ownerToken: string) {
    const h = hashToken(ownerToken);
    const { rows } = await this.pool.query(
      `UPDATE dashboards SET name=$3, providers=$4, is_public=$5, updated_at=now() WHERE id=$1 AND owner_hash=$2 RETURNING *`,
      [id, h, input.name, input.providers, input.isPublic]);
    return rows[0] ? toDashboard(rows[0], h) : null;
  }

  async deleteDashboard(id: string, ownerToken: string) {
    const r = await this.pool.query('DELETE FROM dashboards WHERE id=$1 AND owner_hash=$2', [id, hashToken(ownerToken)]);
    return (r.rowCount ?? 0) > 0;
  }
}

// ---------- У пам'яті ----------
interface StoredDashboard extends Dashboard { ownerHash: string }

export class MemoryRepo implements Repo {
  posts = new Map<string, Post>();
  dashboards = new Map<string, StoredDashboard>();
  links = new Map<string, ScoredLink>();
  linked = new Set<string>();
  status: Record<string, ProviderStatus> = {};

  async syncProviders() {}

  async insertPosts(posts: Post[]) {
    const fresh = posts.filter(p => !this.posts.has(p.id));
    for (const p of fresh) this.posts.set(p.id, p);
    return fresh.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  }

  async listPosts({ providerIds = null, limit = 200, before = null, since = null, q = null }: ListQuery) {
    const match = q ? textMatcher(q) : null;
    return [...this.posts.values()]
      .filter(p => (!providerIds || providerIds.includes(p.providerId)) && (!before || p.publishedAt < before)
        && (!since || p.publishedAt >= since) && (!match || match(p)))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, limit);
  }

  async getPost(id: string) { return this.posts.get(id) ?? null; }

  async getPosts(ids: string[]) { return ids.map(id => this.posts.get(id)).filter((p): p is Post => !!p); }

  async postsSince(iso: string) {
    return [...this.posts.values()].filter(p => p.publishedAt >= iso).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  }

  async deleteOlderThan(iso: string) {
    const old = new Set([...this.posts.values()].filter(p => p.publishedAt < iso).map(p => p.id));
    old.forEach(id => { this.posts.delete(id); this.linked.delete(id); });
    for (const [k, l] of this.links) if (old.has(l.source) || old.has(l.target)) this.links.delete(k);
    return [...old];
  }

  async saveLinks(links: ScoredLink[], linkedIds: string[]) {
    for (const l of links) {
      const k = `${l.source}|${l.target}`;
      if (!this.links.has(k) && this.posts.has(l.source) && this.posts.has(l.target)) this.links.set(k, l);
    }
    linkedIds.forEach(id => this.posts.has(id) && this.linked.add(id));
  }

  async unlinkedSince(iso: string) {
    return new Set([...this.posts.values()].filter(p => p.publishedAt >= iso && !this.linked.has(p.id)).map(p => p.id));
  }

  async neighbours(ids: string[], { minScore, sameProvider, providerIds = null, limit }: NeighbourQuery) {
    const want = new Set(ids);
    const by = new Map<string, { score: number; post: Post }[]>();
    for (const l of this.links.values()) {
      if (l.score < minScore || (!sameProvider && l.sameProvider)) continue;
      for (const [center, other] of [[l.source, l.target], [l.target, l.source]]) {
        const post = this.posts.get(other);
        if (!want.has(center) || !post || (providerIds && !providerIds.includes(post.providerId))) continue;
        by.set(center, [...(by.get(center) ?? []), { score: l.score, post }]);
      }
    }
    return [...by.keys()].sort().flatMap(center => by.get(center)!.sort(byScore).slice(0, limit).map(r => ({ center, ...r })));
  }

  async linksAmong(ids: string[], { minScore, sameProvider }: LinkQuery) {
    const want = new Set(ids);
    return [...this.links.values()].filter(l => want.has(l.source) && want.has(l.target) && l.score >= minScore && (sameProvider || !l.sameProvider));
  }

  async providerStatus() { return { ...this.status }; }

  async saveProviderStatus(id: string, s: ProviderStatus) { this.status[id] = { ...s }; }

  private view(d: StoredDashboard, h: string | null): Dashboard {
    const { ownerHash, ...rest } = d;
    return { ...rest, mine: h != null && ownerHash === h };
  }

  async dashboardProviderIds() { return [...new Set([...this.dashboards.values()].flatMap(d => d.providers))]; }

  async listDashboards(ownerToken: string | null) {
    const h = ownerToken ? hashToken(ownerToken) : null;
    return [...this.dashboards.values()].filter(d => d.isPublic || d.ownerHash === h)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(d => this.view(d, h));
  }

  async getDashboard(id: string, ownerToken: string | null) {
    const h = ownerToken ? hashToken(ownerToken) : null;
    const d = this.dashboards.get(id);
    return d && (d.isPublic || d.ownerHash === h) ? this.view(d, h) : null;
  }

  async createDashboard(input: DashboardInput, ownerToken: string) {
    const h = hashToken(ownerToken);
    const d: StoredDashboard = { id: newDashboardId(), name: input.name, providers: input.providers, isPublic: input.isPublic,
      isPreset: false, forkedFrom: input.forkedFrom ?? null, createdAt: new Date().toISOString(), ownerHash: h };
    this.dashboards.set(d.id, d);
    return this.view(d, h);
  }

  async updateDashboard(id: string, input: DashboardInput, ownerToken: string) {
    const h = hashToken(ownerToken);
    const d = this.dashboards.get(id);
    if (!d || d.ownerHash !== h) return null;
    Object.assign(d, { name: input.name, providers: input.providers, isPublic: input.isPublic });
    return this.view(d, h);
  }

  async deleteDashboard(id: string, ownerToken: string) {
    const d = this.dashboards.get(id);
    if (!d || d.ownerHash !== hashToken(ownerToken)) return false;
    return this.dashboards.delete(id);
  }
}
