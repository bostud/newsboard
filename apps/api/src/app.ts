// HTTP API на Fastify: провайдери, пости, спорідненість, лайв-стрім (SSE) і дашборди.
import Fastify, { type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import {
  CATCHER_COUNT_MAX, CATCHER_QUERY_MAX, ORIGINAL_MAX_SCORE, REACTIONS, findPersons, isCatcherQuery, linkSearchTerms, personGraph, places, presetDashboards, providerIcon, providers as allProviders,
  type CatcherInput, type Dashboard, type PostGraph, type Provider,
} from '@news/core';
import { MAX_STARS, type LinkedPostQuery, type Repo } from './repo';
import type { FeedService } from './feed';
import { activeProviderIds } from './active';


const ownerToken = (req: FastifyRequest): string | null => {
  const t = req.headers['x-owner-token'];
  return typeof t === 'string' && /^[A-Za-z0-9-]{16,128}$/.test(t) ? t : null;
};

interface DashboardBody { name: string; providers: string[]; isPublic: boolean; forkedFrom?: string | null }

const HEX = '^#[0-9a-fA-F]{6}$';

export interface AppOptions {
  providers: Provider[];
  corsOrigin: string[];
  logLevel: string | false;
  postsDefaultLimit: number;
  postsMaxLimit: number;
  /** Найдовший період (хв) для since, якщо обрано не одне джерело: довші — лише для одного */
  postsMultiRangeMinutes: number;
  ssePingSeconds: number;
  sseRetrySeconds: number;
  dashboards: { nameMax: number; maxProviders: number };
  /** Найбільше ловців одного користувача на дашборді */
  catchersMax: number;
  /** Граф зв’язків: ліміт постів для /api/graph, глибина і ліміт вузлів для графа навколо поста */
  graph: { maxPosts: number; depth: number; maxNodes: number };
  /** Карта, персони, події: найдовший період (год) і ліміт постів для /api/recent */
  recent: { maxHours: number; maxPosts: number };
  /** Зв’язки персон: скільки днів історії (0 — без обмеження), скільки найновіших дописів зводити в граф */
  persons: { retentionDays: number; maxPosts: number };
  /** Воркер збирає всіх провайдерів, а не лише доданих до дашбордів */
  pollAll: boolean;
  /** Найбільше id в одному запиті /api/spread/sizes */
  spreadSizesMax: number;
}

export const defaultAppOptions: AppOptions = {
  providers: allProviders,
  corsOrigin: ['*'],
  logLevel: false,
  postsDefaultLimit: 200,
  postsMaxLimit: 1000,
  postsMultiRangeMinutes: 30,
  ssePingSeconds: 25,
  sseRetrySeconds: 5,
  dashboards: { nameMax: 80, maxProviders: 50 },
  catchersMax: 30,
  graph: { maxPosts: 400, depth: 2, maxNodes: 150 },
  recent: { maxHours: 48, maxPosts: 5000 },
  persons: { retentionDays: 14, maxPosts: 5000 },
  pollAll: false,
  spreadSizesMax: 100,
};

export function buildApp(deps: { repo: Repo; feed: FeedService; options?: Partial<AppOptions> }) {
  const { repo, feed } = deps;
  const o: AppOptions = { ...defaultAppOptions, ...deps.options };
  const providers = o.providers;
  const known = new Set(providers.map(p => p.id));
  // готові дашборди показують лише увімкнених провайдерів
  const PRESETS: Dashboard[] = presetDashboards
    .map(d => ({ ...d, providers: d.providers.filter(id => known.has(id)), isPublic: true, isPreset: true, forkedFrom: null, createdAt: '2026-01-01T00:00:00.000Z', authorId: null, rating: null }))
    .filter(d => d.providers.length > 0);

  const providerFilter = (raw: unknown): string[] | null =>
    typeof raw !== 'string' || !raw ? null : raw.split(',').filter(id => known.has(id));
  /** Межа періоду: ISO-час або null, якщо не задано чи не розібрано */
  const instant = (raw: unknown): string | null => {
    const ms = typeof raw === 'string' && raw ? Date.parse(raw) : NaN;
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  };

  const dashboardBody = {
    type: 'object',
    required: ['name', 'providers'],
    additionalProperties: false,
    properties: {
      name: { type: 'string', minLength: 1, maxLength: o.dashboards.nameMax },
      providers: { type: 'array', minItems: 1, maxItems: o.dashboards.maxProviders, uniqueItems: true, items: { type: 'string', enum: [...known] } },
      isPublic: { type: 'boolean', default: false },
      forkedFrom: { type: ['string', 'null'], maxLength: 64 },
    },
  } as const;

  const catcherBody = {
    type: 'object',
    required: ['name', 'kind', 'query', 'color'],
    additionalProperties: false,
    properties: {
      name: { type: 'string', minLength: 1, maxLength: o.dashboards.nameMax },
      kind: { type: 'string', enum: ['pattern', 'phrase', 'context'] },
      query: { type: 'string', minLength: 1, maxLength: CATCHER_QUERY_MAX },
      minCount: { type: 'integer', minimum: 0, maximum: CATCHER_COUNT_MAX, default: 0 },
      color: { type: 'string', pattern: HEX },
      background: { type: ['string', 'null'], pattern: HEX, default: null },
    },
  } as const;
  const ratingBody = {
    type: 'object',
    required: ['stars'],
    additionalProperties: false,
    properties: { stars: { type: 'integer', minimum: 0, maximum: MAX_STARS } },
  } as const;
  /** Поріг згадувань має лише контекстний фільтр */
  const catcherInput = (b: CatcherInput): CatcherInput => ({ ...b, minCount: b.kind === 'context' ? b.minCount : 0 });
  const findDashboard = async (id: string, token: string | null) => PRESETS.find(p => p.id === id) ?? await repo.getDashboard(id, token);

  const corsOrigin = o.corsOrigin.includes('*') ? '*' : o.corsOrigin;
  const app = Fastify({ logger: o.logLevel ? { level: o.logLevel } : false });
  app.register(cors, { origin: corsOrigin, methods: ['GET', 'POST', 'PUT', 'DELETE'], allowedHeaders: ['content-type', 'x-owner-token'] });

  // SSE пишемо в обхід Fastify, тому CORS-заголовок ставимо самі
  const allowOrigin = (origin: string | undefined) =>
    corsOrigin === '*' ? '*' : origin && corsOrigin.includes(origin) ? origin : corsOrigin[0];

  app.get('/api/health', async () => ({ ok: true }));

  // стан збору пише воркер
  app.get('/api/providers', async () => {
    const [status, active] = await Promise.all([repo.providerStatus(), activeProviderIds(repo)]);
    // active — чи збирає воркер цього провайдера
    return providers.map(p => ({ ...p, icon: providerIcon(p), active: o.pollAll || active.has(p.id), status: status[p.id] ?? null }));
  });

  app.get('/api/meta', async () => ({
    reactions: REACTIONS,
    places: places.map(({ keys, exact, ...p }) => p),
    relatedWindowHours: feed.windowHours,
    limits: { dashboardNameMax: o.dashboards.nameMax, dashboardMaxProviders: o.dashboards.maxProviders, catchersMax: o.catchersMax, postsMaxLimit: o.postsMaxLimit, postsMultiRangeMinutes: o.postsMultiRangeMinutes, personLinksDays: o.persons.retentionDays },
  }));

  // since — лише пости від цього часу; q — пошук у заголовку або тексті.
  // Період, довший за postsMultiRangeMinutes, — лише для одного джерела: інакше вибірка росте з кількістю джерел.
  app.get<{ Querystring: { providers?: string; limit?: string; before?: string; since?: string; q?: string } }>('/api/posts', async (req, reply) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || o.postsDefaultLimit, 1), o.postsMaxLimit);
    const before = req.query.before && !Number.isNaN(Date.parse(req.query.before)) ? req.query.before : null;
    const providerIds = providerFilter(req.query.providers);
    const sinceMs = req.query.since ? Date.parse(req.query.since) : NaN;
    const since = Number.isNaN(sinceMs) ? null : new Date(sinceMs).toISOString();
    // хвилина запасу на розбіжність годинників клієнта і сервера
    if (since && providerIds?.length !== 1 && sinceMs < Date.now() - (o.postsMultiRangeMinutes + 1) * 60_000) {
      return reply.code(400).send({ error: `since older than ${o.postsMultiRangeMinutes} min requires exactly one provider` });
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
    return repo.listPosts({ providerIds, limit, before, since, q: q || null });
  });

  // Усі пости за останні hours годин для карти, персон і подій: період довший, ніж у /api/posts, але з власним лімітом.
  app.get<{ Querystring: { providers?: string; hours?: string } }>('/api/recent', async req => {
    const hours = Math.min(Math.max(Number(req.query.hours) || o.recent.maxHours, 1), o.recent.maxHours);
    const posts = await repo.listPosts({
      providerIds: providerFilter(req.query.providers), limit: o.recent.maxPosts + 1,
      since: new Date(Date.now() - hours * 3_600_000).toISOString(),
    });
    return { posts: posts.slice(0, o.recent.maxPosts), truncated: posts.length > o.recent.maxPosts };
  });

  app.get<{ Params: { id: string }; Querystring: { providers?: string } }>('/api/posts/:id/related', async (req, reply) => {
    const post = await repo.getPost(req.params.id);
    if (!post) return reply.code(404).send({ error: 'post not found' });
    return { post, related: await feed.related(post, { providerIds: providerFilter(req.query.providers) }) };
  });

  // Граф зв’язків дашборда: найновіші пости обраних провайдерів і споріднення між ними.
  app.get<{ Querystring: { providers?: string; limit?: string } }>('/api/graph', async (req): Promise<PostGraph> => {
    const limit = Math.min(Math.max(Number(req.query.limit) || o.graph.maxPosts, 1), o.graph.maxPosts);
    const posts = await repo.listPosts({ providerIds: providerFilter(req.query.providers), limit, before: null });
    return { posts, links: await feed.links(posts) };
  });

  // Близькість джерел за період [since, until] (типово — останні 24 год): зведення зв’язків між дописами пар джерел.
  // min — поріг схожості зв’язку (0–1), типово RELATED_MIN_SCORE.
  app.get<{ Querystring: { providers?: string; since?: string; until?: string; min?: string } }>('/api/graph/providers', async (req, reply) => {
    const until = instant(req.query.until) ?? new Date().toISOString();
    const since = instant(req.query.since) ?? new Date(Date.parse(until) - 24 * 3_600_000).toISOString();
    if (since > until) return reply.code(400).send({ error: 'since must not be later than until' });
    const min = Number(req.query.min);
    const minScore = req.query.min !== undefined && Number.isFinite(min) ? Math.min(Math.max(min, 0), 1) : undefined;
    return feed.providerAffinity({ providerIds: providerFilter(req.query.providers), since, until, minScore });
  });

  // Граф навколо поста: споріднені, їхні споріднені… (для графа зв’язків допису).
  // Типово враховує й пости того самого джерела (оновлення історії); same=0 — лише інші джерела; min — поріг схожості;
  // since/until — лише дописи, опубліковані за цей період (сам пост — завжди).
  app.get<{ Params: { id: string }; Querystring: { providers?: string; depth?: string; same?: string; min?: string; since?: string; until?: string } }>('/api/posts/:id/graph', async (req, reply) => {
    const post = await repo.getPost(req.params.id);
    if (!post) return reply.code(404).send({ error: 'post not found' });
    const depth = Math.min(Math.max(Number(req.query.depth) || o.graph.depth, 1), o.graph.depth);
    const sameProvider = req.query.same !== '0';
    // min — мінімальна схожість для зв’язків графа (0–1); типово — поріг спорідненості RELATED_MIN_SCORE
    const min = Number(req.query.min);
    const minScore = req.query.min !== undefined && Number.isFinite(min) ? Math.min(Math.max(min, 0), 1) : undefined;
    const g = await feed.neighborhood(post, {
      depth, maxNodes: o.graph.maxNodes, providerIds: providerFilter(req.query.providers), sameProvider, minScore,
      since: instant(req.query.since), until: instant(req.query.until),
    });
    return { center: post.id, ...g };
  });

  // Поширення історії поста: оригінал, дерево поширення і його розміри для стрічки.
  // min — поріг схожості тієї самої історії (0.05–1), типово STORY_MIN_SCORE.
  const storyScore = (raw: string | undefined) => {
    const v = Number(raw);
    return raw !== undefined && Number.isFinite(v) ? Math.min(Math.max(v, ORIGINAL_MAX_SCORE), 1) : undefined;
  };
  const spreadQuery = (min?: string) => ({ storyScore: storyScore(min), depth: o.graph.depth, maxNodes: o.graph.maxNodes });

  app.get<{ Params: { id: string }; Querystring: { min?: string } }>('/api/posts/:id/origin', async (req, reply) => {
    const post = await repo.getPost(req.params.id);
    if (!post) return reply.code(404).send({ error: 'post not found' });
    return feed.origin(post, spreadQuery(req.query.min));
  });

  app.get<{ Params: { id: string }; Querystring: { min?: string } }>('/api/posts/:id/spread', async (req, reply) => {
    const post = await repo.getPost(req.params.id);
    if (!post) return reply.code(404).send({ error: 'post not found' });
    return feed.cachedSpread(post, spreadQuery(req.query.min));
  });

  // Розміри поширення для кількох постів одразу (лейбли у стрічці вкладки «Поширення»); невідомі id пропускаються.
  app.get<{ Querystring: { ids?: string; min?: string } }>('/api/spread/sizes', async (req, reply) => {
    const ids = [...new Set((req.query.ids ?? '').split(',').map(x => x.trim()).filter(Boolean))];
    if (ids.length > o.spreadSizesMax) return reply.code(400).send({ error: `at most ${o.spreadSizesMax} ids` });
    const posts = ids.length ? await repo.getPosts(ids) : [];
    return { sizes: await feed.spreadSizes(posts, spreadQuery(req.query.min)) };
  });

  // ---------- Зв’язки персон ----------
  // Вершини — персони (у спорті й команди), згадані в одному дописі, ребра — теми, що їх об’єднують. Історію накопичує воркер.
  // Фільтри спільні: providers, since/until, q — ключові слова на ребрах (теми, іменники) і в тексті допису, person — id персони, topic — id теми.
  interface PersonsQuery { providers?: string; since?: string; until?: string; q?: string; person?: string; other?: string; topic?: string; limit?: string }
  const text = (raw: unknown) => (typeof raw === 'string' ? raw.trim().slice(0, 200) : '');
  const linkedQuery = (r: PersonsQuery): LinkedPostQuery => ({
    providerIds: providerFilter(r.providers), since: instant(r.since), until: instant(r.until),
    q: text(r.q) || null, person: text(r.person) || null, other: text(r.other) || null, topic: text(r.topic) || null,
  });
  const clamp = (raw: unknown, def: number, max: number) => Math.min(Math.max(Math.floor(Number(raw)) || def, 1), max);

  // Пошук персони за іменем серед тих, хто має зв’язки за період
  app.get<{ Querystring: PersonsQuery & { name?: string } }>('/api/persons', async req => {
    const name = text(req.query.name);
    const q = { ...linkedQuery(req.query), person: null, other: null };
    return findPersons(await repo.linkedPersons(q), name, clamp(req.query.limit, 12, 50));
  });

  // Граф: усі зв’язки вибірки або, з person, — від цієї персони; limit — найбільше вершин; topics=all — усі теми кожного ребра;
  // mark — ключові слова, які не відсіюють, а позначають ребра, що мають їх в описі
  app.get<{ Querystring: PersonsQuery & { mark?: string; topics?: string } }>('/api/persons/graph', async req => {
    const q = linkedQuery(req.query);
    const posts = await repo.linkedPosts({ ...q, other: null, limit: o.persons.maxPosts + 1 });
    // одна вершина ребра не дасть
    const maxPersons = Math.max(2, clamp(req.query.limit, 40, 200));
    return {
      ...personGraph(posts.slice(0, o.persons.maxPosts), { center: q.person, maxPersons, maxLinks: maxPersons * 3, allTopics: req.query.topics === 'all', mark: linkSearchTerms(text(req.query.mark)) }),
      truncated: posts.length > o.persons.maxPosts,
    };
  });

  // Історія: дописи з парами персон, темами й оригіналом; person + other — лише спільні дописи цих двох
  app.get<{ Querystring: PersonsQuery }>('/api/persons/links', async req => {
    const limit = clamp(req.query.limit, 50, 500);
    const posts = await repo.linkedPosts({ ...linkedQuery(req.query), limit: limit + 1 });
    return { posts: posts.slice(0, limit), truncated: posts.length > limit };
  });

  // Лайв-стрім: Server-Sent Events з новими постами обраних провайдерів.
  app.get<{ Querystring: { providers?: string } }>('/api/stream', (req, reply) => {
    const filter = providerFilter(req.query.providers);
    const allow = filter ? new Set(filter) : null;
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'access-control-allow-origin': allowOrigin(req.headers.origin),
      vary: 'Origin',
    });
    res.write(`retry: ${o.sseRetrySeconds * 1000}\n\n`);
    const unsubscribe = feed.subscribe(posts => {
      for (const p of posts) if (!allow || allow.has(p.providerId)) res.write(`event: post\ndata: ${JSON.stringify(p)}\n\n`);
    });
    const ping = setInterval(() => res.write(': ping\n\n'), o.ssePingSeconds * 1000);
    req.raw.on('close', () => { clearInterval(ping); unsubscribe(); });
  });

  // ---------- Дашборди ----------
  app.get('/api/dashboards', async req => {
    const list = await repo.listDashboards(ownerToken(req));
    return { presets: PRESETS, mine: list.filter(d => d.mine), community: list.filter(d => !d.mine) };
  });

  app.get<{ Params: { id: string } }>('/api/dashboards/:id', async (req, reply) => {
    const d = await findDashboard(req.params.id, ownerToken(req));
    return d ?? reply.code(404).send({ error: 'dashboard not found' });
  });

  app.post<{ Body: DashboardBody }>('/api/dashboards', { schema: { body: dashboardBody } }, async (req, reply) => {
    const token = ownerToken(req);
    if (!token) return reply.code(401).send({ error: 'x-owner-token required' });
    return reply.code(201).send(await repo.createDashboard(req.body, token));
  });

  app.put<{ Params: { id: string }; Body: DashboardBody }>('/api/dashboards/:id', { schema: { body: dashboardBody } }, async (req, reply) => {
    const token = ownerToken(req);
    if (!token) return reply.code(401).send({ error: 'x-owner-token required' });
    const d = await repo.updateDashboard(req.params.id, req.body, token);
    return d ?? reply.code(404).send({ error: 'dashboard not found' });
  });

  app.delete<{ Params: { id: string } }>('/api/dashboards/:id', async (req, reply) => {
    const token = ownerToken(req);
    if (!token) return reply.code(401).send({ error: 'x-owner-token required' });
    return (await repo.deleteDashboard(req.params.id, token)) ? reply.code(204).send() : reply.code(404).send({ error: 'dashboard not found' });
  });

  // ---------- Рейтинги ----------
  // Дашборд: сума балів користувачів, кожен дає від 0 до 1 (0–5 зірочок); копіювання — завжди 5 зірочок (repo.createDashboard).
  // Провайдер: скільки користувачів додали його до своїх дашбордів.
  // author — лише публічні дашборди цього автора (Dashboard.authorId)
  app.get<{ Querystring: { author?: string } }>('/api/ratings/dashboards', async req =>
    repo.topDashboards(ownerToken(req), typeof req.query.author === 'string' && req.query.author ? req.query.author : null));
  app.get('/api/ratings/providers', async () => (await repo.topProviders()).filter(p => known.has(p.id)));

  app.put<{ Params: { id: string }; Body: { stars: number } }>('/api/dashboards/:id/rating', { schema: { body: ratingBody } }, async (req, reply) => {
    const token = ownerToken(req);
    if (!token) return reply.code(401).send({ error: 'x-owner-token required' });
    // готових дашбордів у сховищі немає, тож їх оцінити не можна
    const d = await repo.getDashboard(req.params.id, token);
    if (!d) return reply.code(404).send({ error: 'dashboard not found' });
    if (d.mine) return reply.code(403).send({ error: 'own dashboard cannot be rated' });
    if (d.rating?.mine?.copied) return reply.code(409).send({ error: `copied dashboard always has ${MAX_STARS} stars` });
    return await repo.rateDashboard(d.id, req.body.stars, token) ?? reply.code(404).send({ error: 'dashboard not found' });
  });

  // ---------- Персональний моніторинг: ловці ----------
  // Ловці прив’язані до пари «дашборд + власник токена»: на готовому чи чужому публічному дашборді кожен має свої.
  // Збіги рахує клієнт на дописах вибраного періоду (packages/core/src/catchers.ts).
  app.get<{ Params: { id: string } }>('/api/dashboards/:id/catchers', async (req, reply) => {
    const token = ownerToken(req);
    if (!token) return reply.code(401).send({ error: 'x-owner-token required' });
    if (!await findDashboard(req.params.id, token)) return reply.code(404).send({ error: 'dashboard not found' });
    return repo.listCatchers(req.params.id, token);
  });

  app.post<{ Params: { id: string }; Body: CatcherInput }>('/api/dashboards/:id/catchers', { schema: { body: catcherBody } }, async (req, reply) => {
    const token = ownerToken(req);
    if (!token) return reply.code(401).send({ error: 'x-owner-token required' });
    if (!await findDashboard(req.params.id, token)) return reply.code(404).send({ error: 'dashboard not found' });
    if (!isCatcherQuery(req.body)) return reply.code(400).send({ error: 'query has nothing to search for' });
    const c = await repo.createCatcher(req.params.id, catcherInput(req.body), token, o.catchersMax);
    return c ? reply.code(201).send(c) : reply.code(409).send({ error: `at most ${o.catchersMax} catchers per dashboard` });
  });

  app.put<{ Params: { id: string }; Body: CatcherInput }>('/api/catchers/:id', { schema: { body: catcherBody } }, async (req, reply) => {
    const token = ownerToken(req);
    if (!token) return reply.code(401).send({ error: 'x-owner-token required' });
    if (!isCatcherQuery(req.body)) return reply.code(400).send({ error: 'query has nothing to search for' });
    const c = await repo.updateCatcher(req.params.id, catcherInput(req.body), token);
    return c ?? reply.code(404).send({ error: 'catcher not found' });
  });

  app.delete<{ Params: { id: string } }>('/api/catchers/:id', async (req, reply) => {
    const token = ownerToken(req);
    if (!token) return reply.code(401).send({ error: 'x-owner-token required' });
    return (await repo.deleteCatcher(req.params.id, token)) ? reply.code(204).send() : reply.code(404).send({ error: 'catcher not found' });
  });

  return app;
}
