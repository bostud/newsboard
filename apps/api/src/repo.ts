// Сховище: інтерфейс + реалізації для PostgreSQL і для пам'яті (тести).
// Пости і зв’язки пише воркер, API лише читає (крім дашбордів).
import { createHash, randomUUID } from 'node:crypto';
import type pg from 'pg';
import {
  linkSearchTerms, linkSearchText, mainTopic, matchesLinkSearch,
  type Catcher, type CatcherInput, type Dashboard, type DashboardRating, type LinkedPost, type PersonCount, type Post, type Provider, type ProviderRating, type ScoredLink,
} from '@news/core';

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
/** Період публікації (ISO, межі включно); null — без межі */
export interface Period { since?: string | null; until?: string | null }
export interface NeighbourQuery extends LinkQuery, Period { providerIds?: string[] | null; limit: number }
/** Близькість джерел: зв’язки між дописами різних джерел, обидва опубліковані за період */
export interface AffinityQuery { providerIds: string[] | null; since: string; until: string; minScore: number }
/** Пара джерел (a < b): скільки зв’язків, скільки дописів кожного пов’язано, хто раніше, середнє відставання */
export interface PairRow { a: string; b: string; links: number; aLinked: number; bLinked: number; score: number; aFirst: number; lagMinutes: number }
/** Дописи, що пов’язують персон. person — лише з цією персоною, разом з other — лише ті, де згадано обох */
export interface LinkedPostQuery extends Period {
  providerIds?: string[] | null; person?: string | null; other?: string | null;
  /** Ключові слова: темам, заголовку чи опису мають відповідати всі, у будь-якій формі */
  q?: string | null;
  /** id теми: лише дописи з нею */
  topic?: string | null;
}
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
  /** Кількість дописів кожного джерела за період і зведення зв’язків між парами джерел. */
  providerAffinity(q: AffinityQuery): Promise<{ posts: Record<string, number>; pairs: PairRow[] }>;

  /** Зберігає пари персон разом із дописами (повтори ігноруються) і позначає пости doneIds як розібрані — однією транзакцією. */
  savePersonLinks(found: LinkedPost[], doneIds: string[]): Promise<void>;
  /** До limit постів від iso, у яких персон ще не шукали. */
  postsWithoutPersons(iso: string, limit: number): Promise<Post[]>;
  /** Видаляє історію зв’язків персон, старішу за iso; повертає, скількох дописів. */
  deletePersonLinksBefore(iso: string): Promise<number>;
  /** Дописи, що пов’язують персон, найновіші першими. */
  linkedPosts(q: LinkedPostQuery & { limit: number }): Promise<LinkedPost[]>;
  /** Усі персони вибірки: кожен запис імені окремо, зі скількох він дописів. */
  linkedPersons(q: LinkedPostQuery): Promise<PersonCount[]>;

  providerStatus(): Promise<Record<string, ProviderStatus>>;
  saveProviderStatus(id: string, s: ProviderStatus): Promise<void>;

  /** Провайдери, що є хоча б в одному збереженому дашборді. */
  dashboardProviderIds(): Promise<string[]>;
  listDashboards(ownerToken: string | null): Promise<Dashboard[]>;
  getDashboard(id: string, ownerToken: string | null): Promise<Dashboard | null>;
  /** Копія чужого публічного дашборда (forkedFrom) одразу дає йому 5 зірочок від того, хто копіює. */
  createDashboard(input: DashboardInput, ownerToken: string): Promise<Dashboard>;
  updateDashboard(id: string, input: DashboardInput, ownerToken: string): Promise<Dashboard | null>;
  /** Разом із дашбордом зникають і всі його ловці та оцінки. */
  deleteDashboard(id: string, ownerToken: string): Promise<boolean>;

  /** Публічні дашборди користувачів, найвищий рейтинг першим; author — лише цього автора (Dashboard.authorId). */
  topDashboards(ownerToken: string | null, author?: string | null): Promise<Dashboard[]>;
  /** Оцінка чужого публічного дашборда (0–5 зірочок); оцінку того, хто вже скопіював, не змінює. */
  rateDashboard(id: string, stars: number, ownerToken: string): Promise<Dashboard | null>;
  /** Провайдери, додані до дашбордів користувачів, найвищий рейтинг першим. */
  topProviders(): Promise<ProviderRating[]>;

  /** Ловці власника токена на цьому дашборді, у порядку створення. */
  listCatchers(dashboardId: string, ownerToken: string): Promise<Catcher[]>;
  /** null — на дашборді вже max ловців цього власника. */
  createCatcher(dashboardId: string, input: CatcherInput, ownerToken: string, max: number): Promise<Catcher | null>;
  updateCatcher(id: string, input: CatcherInput, ownerToken: string): Promise<Catcher | null>;
  deleteCatcher(id: string, ownerToken: string): Promise<boolean>;
}

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
/** Публічний ідентифікатор автора — початок хешу його токена: токен із нього не відновити, прав він не дає. */
const AUTHOR_ID_LENGTH = 12;
const authorId = (ownerHash: string) => ownerHash.slice(0, AUTHOR_ID_LENGTH);
/** 5 зірочок = 1 бал */
export const MAX_STARS = 5;
const newId = () => randomUUID().replace(/-/g, '').slice(0, 12);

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
  authorId: authorId(r.owner_hash),
  rating: { points: r.stars_sum / MAX_STARS, votes: r.votes, copies: r.copies, mine: r.my_stars == null ? null : { stars: r.my_stars, copied: r.my_copied } },
});
/** Дашборди (d) з рейтингом і оцінкою того, хто запитує; $1 — його хеш або null */
const DASHBOARDS = `SELECT d.*, r.stars_sum, r.votes, r.copies, m.stars AS my_stars, m.copied AS my_copied
  FROM dashboards d
  CROSS JOIN LATERAL (SELECT coalesce(sum(stars), 0)::int AS stars_sum, count(*)::int AS votes, (count(*) FILTER (WHERE copied))::int AS copies
                      FROM dashboard_ratings WHERE dashboard_id = d.id) r
  LEFT JOIN dashboard_ratings m ON m.dashboard_id = d.id AND m.owner_hash = $1::text`;

const toLinkedPost = (r: any): LinkedPost => ({
  id: r.id, providerId: r.provider_id, title: r.title, summary: r.summary, url: r.url, lang: r.lang,
  publishedAt: new Date(r.published_at).toISOString(), topics: r.topics, pairs: r.pairs,
});
/** Умови LinkedPostQuery для person_posts p: параметри $1–$7 (linkedPostParams) */
const LINKED_POSTS = `($1::text[] IS NULL OR p.provider_id = ANY($1))
  AND ($2::timestamptz IS NULL OR p.published_at >= $2) AND ($3::timestamptz IS NULL OR p.published_at <= $3)
  AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM person_links l WHERE l.post_id = p.id AND $4 IN (l.a_id, l.b_id) AND ($5::text IS NULL OR $5 IN (l.a_id, l.b_id))))
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements($6::jsonb) word
                  WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(word) form WHERE strpos(p.search, form) > 0))
  AND ($7::text IS NULL OR p.topics @> jsonb_build_array(jsonb_build_object('id', $7::text)))`;
const linkedPostParams = ({ providerIds = null, since = null, until = null, person = null, other = null, q = null, topic = null }: LinkedPostQuery) =>
  [providerIds, since, until, person, other, JSON.stringify(linkSearchTerms(q ?? '')), topic];

const toCatcher = (r: any): Catcher => ({
  id: r.id, dashboardId: r.dashboard_id, name: r.name, kind: r.kind, query: r.query, minCount: r.min_count,
  color: r.color, background: r.background, createdAt: new Date(r.created_at).toISOString(),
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

  async neighbours(ids: string[], { minScore, sameProvider, providerIds = null, limit, since = null, until = null }: NeighbourQuery) {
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
           AND ($6::timestamptz IS NULL OR p.published_at >= $6) AND ($7::timestamptz IS NULL OR p.published_at <= $7)
       )
       SELECT * FROM r WHERE rn <= $5 ORDER BY center, rn`,
      [ids, minScore, sameProvider, providerIds, limit, since, until]);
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

  async providerAffinity({ providerIds, since, until, minScore }: AffinityQuery) {
    const period = `published_at >= $1 AND published_at <= $2 AND ($3::text[] IS NULL OR provider_id = ANY($3))`;
    const [counts, pairs] = await Promise.all([
      this.pool.query(`SELECT provider_id, count(*)::int AS n FROM posts WHERE ${period} GROUP BY provider_id`, [since, until, providerIds]),
      // source зв’язку — раніший допис; пару нормалізуємо так, щоб a < b
      this.pool.query(
        `WITH p AS (SELECT id, provider_id, published_at FROM posts WHERE ${period}),
         e AS (
           SELECT l.score, ps.provider_id AS sp, pt.provider_id AS tp, ps.id AS sid, pt.id AS tid,
                  extract(epoch FROM pt.published_at - ps.published_at) AS lag
           FROM post_links l JOIN p ps ON ps.id = l.source JOIN p pt ON pt.id = l.target
           WHERE l.score >= $4 AND ps.provider_id <> pt.provider_id
         ),
         n AS (
           SELECT score, lag, LEAST(sp, tp) AS a, GREATEST(sp, tp) AS b,
                  CASE WHEN sp < tp THEN sid ELSE tid END AS aid, CASE WHEN sp < tp THEN tid ELSE sid END AS bid,
                  CASE WHEN sp < tp THEN lag >= 0 ELSE lag <= 0 END AS a_first
           FROM e
         )
         SELECT a, b, count(*)::int AS links, count(DISTINCT aid)::int AS a_linked, count(DISTINCT bid)::int AS b_linked,
                avg(score)::float8 AS score, sum(a_first::int)::int AS a_first, (avg(abs(lag)) / 60)::float8 AS lag_minutes
         FROM n GROUP BY a, b ORDER BY a, b`,
        [since, until, providerIds, minScore]),
    ]);
    return {
      posts: Object.fromEntries(counts.rows.map(r => [r.provider_id, r.n])),
      pairs: pairs.rows.map(r => ({
        a: r.a, b: r.b, links: r.links, aLinked: r.a_linked, bLinked: r.b_linked, score: r.score, aFirst: r.a_first, lagMinutes: r.lag_minutes,
      })),
    };
  }

  async savePersonLinks(found: LinkedPost[], doneIds: string[]) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (found.length) {
        await client.query(
          `INSERT INTO person_posts (id, provider_id, title, summary, url, lang, published_at, topic, topics, search)
           SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(id text, provider_id text, title text, summary text, url text, lang text,
             published_at timestamptz, topic text, topics jsonb, search text)
           ON CONFLICT (id) DO NOTHING`,
          [JSON.stringify(found.map(p => ({
            id: p.id, provider_id: p.providerId, title: p.title, summary: p.summary, url: p.url, lang: p.lang, published_at: p.publishedAt,
            topic: mainTopic(p.topics), topics: p.topics, search: linkSearchText(p),
          })))]);
        await client.query(
          `INSERT INTO person_links (post_id, a_id, a_name, a_kind, b_id, b_name, b_kind)
           SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(post_id text, a_id text, a_name text, a_kind text, b_id text, b_name text, b_kind text)
           ON CONFLICT (post_id, a_id, b_id) DO NOTHING`,
          [JSON.stringify(found.flatMap(p => p.pairs.map(({ a, b }) => ({
            post_id: p.id, a_id: a.id, a_name: a.name, a_kind: a.kind, b_id: b.id, b_name: b.name, b_kind: b.kind,
          }))))]);
      }
      if (doneIds.length) await client.query('UPDATE posts SET persons_at = now() WHERE id = ANY($1) AND persons_at IS NULL', [doneIds]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  async postsWithoutPersons(iso: string, limit: number) {
    const { rows } = await this.pool.query(
      `SELECT ${POST_COLS} FROM posts WHERE persons_at IS NULL AND published_at >= $1 ORDER BY published_at DESC LIMIT $2`, [iso, limit]);
    return rows.map(toPost);
  }

  async deletePersonLinksBefore(iso: string) {
    const r = await this.pool.query('DELETE FROM person_posts WHERE published_at < $1', [iso]);
    return r.rowCount ?? 0;
  }

  async linkedPosts({ limit, ...q }: LinkedPostQuery & { limit: number }) {
    const { rows } = await this.pool.query(
      `SELECT p.id, p.provider_id, p.title, p.summary, p.url, p.lang, p.published_at, p.topics,
              (SELECT json_agg(json_build_object('a', json_build_object('id', l.a_id, 'name', l.a_name, 'kind', l.a_kind),
                                                 'b', json_build_object('id', l.b_id, 'name', l.b_name, 'kind', l.b_kind)) ORDER BY l.a_id COLLATE "C", l.b_id COLLATE "C")
               FROM person_links l WHERE l.post_id = p.id) AS pairs
       FROM person_posts p WHERE ${LINKED_POSTS} ORDER BY p.published_at DESC, p.id LIMIT $8`,
      [...linkedPostParams(q), limit]);
    return rows.map(toLinkedPost);
  }

  async linkedPersons(q: LinkedPostQuery) {
    const { rows } = await this.pool.query(
      `SELECT x.id, x.name, x.kind, count(DISTINCT p.id)::int AS posts
       FROM person_posts p JOIN person_links l ON l.post_id = p.id
       CROSS JOIN LATERAL (VALUES (l.a_id, l.a_name, l.a_kind), (l.b_id, l.b_name, l.b_kind)) AS x(id, name, kind)
       WHERE ${LINKED_POSTS} GROUP BY x.id, x.name, x.kind ORDER BY x.id, x.name`, linkedPostParams(q));
    return rows.map((r): PersonCount => ({ id: r.id, name: r.name, kind: r.kind, posts: r.posts }));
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
      `${DASHBOARDS} WHERE d.is_public OR d.owner_hash = $1 ORDER BY d.created_at DESC LIMIT $2`, [h, this.dashboardsLimit]);
    return rows.map(r => toDashboard(r, h));
  }

  async getDashboard(id: string, ownerToken: string | null) {
    const h = ownerToken ? hashToken(ownerToken) : null;
    const { rows } = await this.pool.query(`${DASHBOARDS} WHERE d.id = $2 AND (d.is_public OR d.owner_hash = $1)`, [h, id]);
    return rows[0] ? toDashboard(rows[0], h) : null;
  }

  async createDashboard(input: DashboardInput, ownerToken: string) {
    const id = newId();
    await this.pool.query(
      `WITH d AS (INSERT INTO dashboards (id, name, providers, is_public, owner_hash, forked_from) VALUES ($1,$2,$3,$4,$5::text,$6::text))
       INSERT INTO dashboard_ratings (dashboard_id, owner_hash, stars, copied)
       SELECT id, $5::text, ${MAX_STARS}, true FROM dashboards WHERE id = $6::text AND is_public AND owner_hash <> $5::text
       ON CONFLICT (dashboard_id, owner_hash) DO UPDATE SET stars = ${MAX_STARS}, copied = true, updated_at = now()`,
      [id, input.name, input.providers, input.isPublic, hashToken(ownerToken), input.forkedFrom ?? null]);
    return (await this.getDashboard(id, ownerToken))!;
  }

  async updateDashboard(id: string, input: DashboardInput, ownerToken: string) {
    const { rowCount } = await this.pool.query(
      `UPDATE dashboards SET name=$3, providers=$4, is_public=$5, updated_at=now() WHERE id=$1 AND owner_hash=$2`,
      [id, hashToken(ownerToken), input.name, input.providers, input.isPublic]);
    return rowCount ? this.getDashboard(id, ownerToken) : null;
  }

  async deleteDashboard(id: string, ownerToken: string) {
    const { rows } = await this.pool.query(
      `WITH d AS (DELETE FROM dashboards WHERE id=$1 AND owner_hash=$2 RETURNING id),
            c AS (DELETE FROM catchers WHERE dashboard_id IN (SELECT id FROM d))
       SELECT id FROM d`, [id, hashToken(ownerToken)]);
    return rows.length > 0;
  }

  async topDashboards(ownerToken: string | null, author: string | null = null) {
    const h = ownerToken ? hashToken(ownerToken) : null;
    const { rows } = await this.pool.query(
      `${DASHBOARDS} WHERE d.is_public AND ($3::text IS NULL OR left(d.owner_hash, ${AUTHOR_ID_LENGTH}) = $3)
       ORDER BY r.stars_sum DESC, r.copies DESC, d.created_at DESC LIMIT $2`, [h, this.dashboardsLimit, author]);
    return rows.map(r => toDashboard(r, h));
  }

  async rateDashboard(id: string, stars: number, ownerToken: string) {
    await this.pool.query(
      `INSERT INTO dashboard_ratings (dashboard_id, owner_hash, stars)
       SELECT id, $2::text, $3::smallint FROM dashboards WHERE id = $1 AND is_public AND owner_hash <> $2::text
       ON CONFLICT (dashboard_id, owner_hash) DO UPDATE SET stars = excluded.stars, updated_at = now() WHERE NOT dashboard_ratings.copied`,
      [id, hashToken(ownerToken), stars]);
    return this.getDashboard(id, ownerToken);
  }

  async topProviders() {
    const { rows } = await this.pool.query(
      `SELECT p.id, count(DISTINCT d.owner_hash)::int AS points, count(DISTINCT d.id)::int AS dashboards
       FROM dashboards d, unnest(d.providers) AS p(id) GROUP BY p.id ORDER BY points DESC, dashboards DESC, p.id`);
    return rows.map((r): ProviderRating => ({ id: r.id, points: r.points, dashboards: r.dashboards }));
  }

  async listCatchers(dashboardId: string, ownerToken: string) {
    const { rows } = await this.pool.query(
      'SELECT * FROM catchers WHERE dashboard_id = $1 AND owner_hash = $2 ORDER BY created_at, id', [dashboardId, hashToken(ownerToken)]);
    return rows.map(toCatcher);
  }

  async createCatcher(dashboardId: string, c: CatcherInput, ownerToken: string, max: number) {
    const { rows } = await this.pool.query(
      `INSERT INTO catchers (id, dashboard_id, owner_hash, name, kind, query, min_count, color, background)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9 WHERE (SELECT count(*) FROM catchers WHERE dashboard_id=$2 AND owner_hash=$3) < $10
       RETURNING *`,
      [newId(), dashboardId, hashToken(ownerToken), c.name, c.kind, c.query, c.minCount, c.color, c.background, max]);
    return rows[0] ? toCatcher(rows[0]) : null;
  }

  async updateCatcher(id: string, c: CatcherInput, ownerToken: string) {
    const { rows } = await this.pool.query(
      `UPDATE catchers SET name=$3, kind=$4, query=$5, min_count=$6, color=$7, background=$8, updated_at=now()
       WHERE id=$1 AND owner_hash=$2 RETURNING *`,
      [id, hashToken(ownerToken), c.name, c.kind, c.query, c.minCount, c.color, c.background]);
    return rows[0] ? toCatcher(rows[0]) : null;
  }

  async deleteCatcher(id: string, ownerToken: string) {
    const r = await this.pool.query('DELETE FROM catchers WHERE id=$1 AND owner_hash=$2', [id, hashToken(ownerToken)]);
    return (r.rowCount ?? 0) > 0;
  }
}

// ---------- У пам'яті ----------
interface StoredDashboard extends Omit<Dashboard, 'rating' | 'authorId'> { ownerHash: string }
interface StoredCatcher extends Catcher { ownerHash: string }
interface Vote { stars: number; copied: boolean }
const viewCatcher = ({ ownerHash, ...c }: StoredCatcher): Catcher => c;

export class MemoryRepo implements Repo {
  posts = new Map<string, Post>();
  dashboards = new Map<string, StoredDashboard>();
  catchers = new Map<string, StoredCatcher>();
  /** id дашборда → хеш власника токена → оцінка */
  ratings = new Map<string, Map<string, Vote>>();
  links = new Map<string, ScoredLink>();
  linked = new Set<string>();
  personPosts = new Map<string, LinkedPost>();
  /** id постів, у яких персон уже шукали */
  personsDone = new Set<string>();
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
    old.forEach(id => { this.posts.delete(id); this.linked.delete(id); this.personsDone.delete(id); });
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

  async neighbours(ids: string[], { minScore, sameProvider, providerIds = null, limit, since = null, until = null }: NeighbourQuery) {
    const want = new Set(ids);
    const inPeriod = (p: Post) => (!since || Date.parse(p.publishedAt) >= Date.parse(since)) && (!until || Date.parse(p.publishedAt) <= Date.parse(until));
    const by = new Map<string, { score: number; post: Post }[]>();
    for (const l of this.links.values()) {
      if (l.score < minScore || (!sameProvider && l.sameProvider)) continue;
      for (const [center, other] of [[l.source, l.target], [l.target, l.source]]) {
        const post = this.posts.get(other);
        if (!want.has(center) || !post || (providerIds && !providerIds.includes(post.providerId)) || !inPeriod(post)) continue;
        by.set(center, [...(by.get(center) ?? []), { score: l.score, post }]);
      }
    }
    return [...by.keys()].sort().flatMap(center => by.get(center)!.sort(byScore).slice(0, limit).map(r => ({ center, ...r })));
  }

  async linksAmong(ids: string[], { minScore, sameProvider }: LinkQuery) {
    const want = new Set(ids);
    return [...this.links.values()].filter(l => want.has(l.source) && want.has(l.target) && l.score >= minScore && (sameProvider || !l.sameProvider));
  }

  async providerAffinity({ providerIds, since, until, minScore }: AffinityQuery) {
    const [t0, t1] = [Date.parse(since), Date.parse(until)];
    const inPeriod = (p: Post | undefined): p is Post => !!p && (!providerIds || providerIds.includes(p.providerId))
      && Date.parse(p.publishedAt) >= t0 && Date.parse(p.publishedAt) <= t1;
    const posts: Record<string, number> = {};
    for (const p of this.posts.values()) if (inPeriod(p)) posts[p.providerId] = (posts[p.providerId] ?? 0) + 1;
    const acc = new Map<string, { row: PairRow; aIds: Set<string>; bIds: Set<string>; scoreSum: number; lagSum: number }>();
    for (const l of this.links.values()) {
      const s = this.posts.get(l.source), t = this.posts.get(l.target);
      if (l.score < minScore || !inPeriod(s) || !inPeriod(t) || s.providerId === t.providerId) continue;
      const [ap, bp] = s.providerId < t.providerId ? [s, t] : [t, s];
      const lag = Date.parse(bp.publishedAt) - Date.parse(ap.publishedAt);
      const key = `${ap.providerId}|${bp.providerId}`;
      const cur = acc.get(key) ?? {
        row: { a: ap.providerId, b: bp.providerId, links: 0, aLinked: 0, bLinked: 0, score: 0, aFirst: 0, lagMinutes: 0 },
        aIds: new Set<string>(), bIds: new Set<string>(), scoreSum: 0, lagSum: 0,
      };
      cur.row.links++;
      cur.aIds.add(ap.id); cur.bIds.add(bp.id);
      cur.scoreSum += l.score; cur.lagSum += Math.abs(lag) / 60_000;
      if (lag >= 0) cur.row.aFirst++;
      acc.set(key, cur);
    }
    const pairs = [...acc.keys()].sort().map(k => {
      const { row, aIds, bIds, scoreSum, lagSum } = acc.get(k)!;
      return { ...row, aLinked: aIds.size, bLinked: bIds.size, score: scoreSum / row.links, lagMinutes: lagSum / row.links };
    });
    return { posts, pairs };
  }

  async savePersonLinks(found: LinkedPost[], doneIds: string[]) {
    for (const p of found) if (!this.personPosts.has(p.id)) this.personPosts.set(p.id, p);
    doneIds.forEach(id => this.posts.has(id) && this.personsDone.add(id));
  }

  async postsWithoutPersons(iso: string, limit: number) {
    return (await this.postsSince(iso)).filter(p => !this.personsDone.has(p.id)).reverse().slice(0, limit);
  }

  async deletePersonLinksBefore(iso: string) {
    const old = [...this.personPosts.values()].filter(p => p.publishedAt < iso);
    old.forEach(p => this.personPosts.delete(p.id));
    return old.length;
  }

  private selectLinked({ providerIds = null, since = null, until = null, person = null, other = null, q = null, topic = null }: LinkedPostQuery) {
    const terms = linkSearchTerms(q ?? '');
    return [...this.personPosts.values()]
      .filter(p => (!providerIds || providerIds.includes(p.providerId)) && (!since || p.publishedAt >= since) && (!until || p.publishedAt <= until)
        && (!person || p.pairs.some(({ a, b }) => [a.id, b.id].includes(person) && (!other || [a.id, b.id].includes(other))))
        && (!topic || p.topics.some(t => t.id === topic)) && matchesLinkSearch(linkSearchText(p), terms))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
  }

  async linkedPosts({ limit, ...q }: LinkedPostQuery & { limit: number }) { return this.selectLinked(q).slice(0, limit); }

  async linkedPersons(q: LinkedPostQuery) {
    const out = new Map<string, PersonCount>();
    for (const p of this.selectLinked(q)) {
      const people = new Map(p.pairs.flatMap(({ a, b }) => [a, b]).map(x => [`${x.id}|${x.name}`, x]));
      for (const [key, x] of people) out.set(key, { ...x, posts: (out.get(key)?.posts ?? 0) + 1 });
    }
    return [...out.values()];
  }

  async providerStatus() { return { ...this.status }; }

  async saveProviderStatus(id: string, s: ProviderStatus) { this.status[id] = { ...s }; }

  private view(d: StoredDashboard, h: string | null): Dashboard {
    const { ownerHash, ...rest } = d;
    return { ...rest, mine: h != null && ownerHash === h, authorId: authorId(ownerHash), rating: this.rating(d.id, h) };
  }

  private rating(id: string, h: string | null): DashboardRating {
    const votes = this.ratings.get(id) ?? new Map<string, Vote>();
    const all = [...votes.values()];
    const mine = h != null ? votes.get(h) : undefined;
    return {
      points: all.reduce((sum, v) => sum + v.stars, 0) / MAX_STARS, votes: all.length, copies: all.filter(v => v.copied).length,
      mine: mine ? { ...mine } : null,
    };
  }

  /** Чужий публічний дашборд: лише такі можна оцінити */
  private vote(id: string, h: string, v: Vote) {
    const d = this.dashboards.get(id);
    if (!d?.isPublic || d.ownerHash === h) return;
    const votes = this.ratings.get(id) ?? new Map<string, Vote>();
    if (v.copied || !votes.get(h)?.copied) votes.set(h, v);
    this.ratings.set(id, votes);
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
    const d: StoredDashboard = { id: newId(), name: input.name, providers: input.providers, isPublic: input.isPublic,
      isPreset: false, forkedFrom: input.forkedFrom ?? null, createdAt: new Date().toISOString(), ownerHash: h };
    this.dashboards.set(d.id, d);
    if (d.forkedFrom) this.vote(d.forkedFrom, h, { stars: MAX_STARS, copied: true });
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
    for (const c of this.catchers.values()) if (c.dashboardId === id) this.catchers.delete(c.id);
    this.ratings.delete(id);
    return this.dashboards.delete(id);
  }

  async topDashboards(ownerToken: string | null, author: string | null = null) {
    const h = ownerToken ? hashToken(ownerToken) : null;
    return [...this.dashboards.values()].filter(d => d.isPublic && (author === null || authorId(d.ownerHash) === author)).map(d => ({ ...this.view(d, h), rating: this.rating(d.id, h) }))
      .sort((a, b) => b.rating.points - a.rating.points || b.rating.copies - a.rating.copies || b.createdAt.localeCompare(a.createdAt));
  }

  async rateDashboard(id: string, stars: number, ownerToken: string) {
    this.vote(id, hashToken(ownerToken), { stars, copied: false });
    return this.getDashboard(id, ownerToken);
  }

  async topProviders() {
    const acc = new Map<string, { owners: Set<string>; dashboards: number }>();
    for (const d of this.dashboards.values()) for (const id of d.providers) {
      const cur = acc.get(id) ?? { owners: new Set<string>(), dashboards: 0 };
      cur.owners.add(d.ownerHash); cur.dashboards++;
      acc.set(id, cur);
    }
    return [...acc].map(([id, a]): ProviderRating => ({ id, points: a.owners.size, dashboards: a.dashboards }))
      .sort((a, b) => b.points - a.points || b.dashboards - a.dashboards || a.id.localeCompare(b.id));
  }

  async listCatchers(dashboardId: string, ownerToken: string) {
    const h = hashToken(ownerToken);
    return [...this.catchers.values()].filter(c => c.dashboardId === dashboardId && c.ownerHash === h).map(viewCatcher);
  }

  async createCatcher(dashboardId: string, input: CatcherInput, ownerToken: string, max: number) {
    if ((await this.listCatchers(dashboardId, ownerToken)).length >= max) return null;
    const c: StoredCatcher = { ...input, id: newId(), dashboardId, createdAt: new Date().toISOString(), ownerHash: hashToken(ownerToken) };
    this.catchers.set(c.id, c);
    return viewCatcher(c);
  }

  async updateCatcher(id: string, input: CatcherInput, ownerToken: string) {
    const c = this.catchers.get(id);
    if (!c || c.ownerHash !== hashToken(ownerToken)) return null;
    return viewCatcher(Object.assign(c, input));
  }

  async deleteCatcher(id: string, ownerToken: string) {
    return this.catchers.get(id)?.ownerHash === hashToken(ownerToken) && this.catchers.delete(id);
  }
}
