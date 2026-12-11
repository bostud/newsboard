// Сховище: інтерфейс + реалізації для PostgreSQL і для пам'яті (тести, демо без БД).
import { createHash, randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Dashboard, Post, Provider } from '@news/core';

export interface ListQuery { providerIds?: string[] | null; limit?: number; before?: string | null }
export interface DashboardInput { name: string; providers: string[]; isPublic: boolean; forkedFrom?: string | null }

export interface Repo {
  syncProviders(list: Provider[]): Promise<void>;
  /** Зберігає пости, повертає лише ті, яких ще не було. */
  insertPosts(posts: Post[]): Promise<Post[]>;
  listPosts(q: ListQuery): Promise<Post[]>;
  getPost(id: string): Promise<Post | null>;
  postsSince(iso: string): Promise<Post[]>;
  deleteOlderThan(iso: string): Promise<string[]>;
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

  async listPosts({ providerIds = null, limit = 200, before = null }: ListQuery) {
    const { rows } = await this.pool.query(
      `SELECT ${POST_COLS} FROM posts
       WHERE ($1::text[] IS NULL OR provider_id = ANY($1)) AND ($2::timestamptz IS NULL OR published_at < $2)
       ORDER BY published_at DESC LIMIT $3`,
      [providerIds, before, limit]);
    return rows.map(toPost);
  }

  async getPost(id: string) {
    const { rows } = await this.pool.query(`SELECT ${POST_COLS} FROM posts WHERE id = $1`, [id]);
    return rows[0] ? toPost(rows[0]) : null;
  }

  async postsSince(iso: string) {
    const { rows } = await this.pool.query(`SELECT ${POST_COLS} FROM posts WHERE published_at >= $1 ORDER BY published_at`, [iso]);
    return rows.map(toPost);
  }

  async deleteOlderThan(iso: string) {
    const { rows } = await this.pool.query('DELETE FROM posts WHERE published_at < $1 RETURNING id', [iso]);
    return rows.map(r => r.id);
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

  async syncProviders() {}

  async insertPosts(posts: Post[]) {
    const fresh = posts.filter(p => !this.posts.has(p.id));
    for (const p of fresh) this.posts.set(p.id, p);
    return fresh.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  }

  async listPosts({ providerIds = null, limit = 200, before = null }: ListQuery) {
    return [...this.posts.values()]
      .filter(p => (!providerIds || providerIds.includes(p.providerId)) && (!before || p.publishedAt < before))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, limit);
  }

  async getPost(id: string) { return this.posts.get(id) ?? null; }

  async postsSince(iso: string) {
    return [...this.posts.values()].filter(p => p.publishedAt >= iso).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  }

  async deleteOlderThan(iso: string) {
    const old = [...this.posts.values()].filter(p => p.publishedAt < iso).map(p => p.id);
    old.forEach(id => this.posts.delete(id));
    return old;
  }

  private view(d: StoredDashboard, h: string | null): Dashboard {
    const { ownerHash, ...rest } = d;
    return { ...rest, mine: h != null && ownerHash === h };
  }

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
