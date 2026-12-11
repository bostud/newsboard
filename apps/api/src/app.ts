// HTTP API на Fastify: провайдери, пости, спорідненість, лайв-стрім (SSE) і дашборди.
import Fastify, { type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { REACTIONS, places, presetDashboards, providerIcon, providers as allProviders, type Dashboard, type Provider } from '@news/core';
import type { Repo } from './repo';
import type { FeedService } from './feed';
import type { ProviderStatus } from './ingest';


const ownerToken = (req: FastifyRequest): string | null => {
  const t = req.headers['x-owner-token'];
  return typeof t === 'string' && /^[A-Za-z0-9-]{16,128}$/.test(t) ? t : null;
};

interface DashboardBody { name: string; providers: string[]; isPublic: boolean; forkedFrom?: string | null }

export interface AppOptions {
  providers: Provider[];
  corsOrigin: string[];
  logLevel: string | false;
  postsDefaultLimit: number;
  postsMaxLimit: number;
  ssePingSeconds: number;
  sseRetrySeconds: number;
  dashboards: { nameMax: number; maxProviders: number };
}

export const defaultAppOptions: AppOptions = {
  providers: allProviders,
  corsOrigin: ['*'],
  logLevel: false,
  postsDefaultLimit: 200,
  postsMaxLimit: 1000,
  ssePingSeconds: 25,
  sseRetrySeconds: 5,
  dashboards: { nameMax: 80, maxProviders: 50 },
};

export function buildApp(deps: { repo: Repo; feed: FeedService; status?: Record<string, ProviderStatus>; options?: Partial<AppOptions> }) {
  const { repo, feed, status = {} } = deps;
  const o: AppOptions = { ...defaultAppOptions, ...deps.options };
  const providers = o.providers;
  const known = new Set(providers.map(p => p.id));
  // готові дашборди показують лише увімкнених провайдерів
  const PRESETS: Dashboard[] = presetDashboards
    .map(d => ({ ...d, providers: d.providers.filter(id => known.has(id)), isPublic: true, isPreset: true, forkedFrom: null, createdAt: '2026-01-01T00:00:00.000Z' }))
    .filter(d => d.providers.length > 0);

  const providerFilter = (raw: unknown): string[] | null =>
    typeof raw !== 'string' || !raw ? null : raw.split(',').filter(id => known.has(id));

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

  const corsOrigin = o.corsOrigin.includes('*') ? '*' : o.corsOrigin;
  const app = Fastify({ logger: o.logLevel ? { level: o.logLevel } : false });
  app.register(cors, { origin: corsOrigin, methods: ['GET', 'POST', 'PUT', 'DELETE'], allowedHeaders: ['content-type', 'x-owner-token'] });

  // SSE пишемо в обхід Fastify, тому CORS-заголовок ставимо самі
  const allowOrigin = (origin: string | undefined) =>
    corsOrigin === '*' ? '*' : origin && corsOrigin.includes(origin) ? origin : corsOrigin[0];

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/providers', async () =>
    providers.map(p => ({ ...p, icon: providerIcon(p), status: status[p.id] ?? null })));

  app.get('/api/meta', async () => ({
    reactions: REACTIONS,
    places: places.map(({ keys, exact, ...p }) => p),
    relatedWindowHours: feed.index.windowHours,
    limits: { dashboardNameMax: o.dashboards.nameMax, dashboardMaxProviders: o.dashboards.maxProviders, postsMaxLimit: o.postsMaxLimit },
  }));

  app.get<{ Querystring: { providers?: string; limit?: string; before?: string } }>('/api/posts', async req => {
    const limit = Math.min(Math.max(Number(req.query.limit) || o.postsDefaultLimit, 1), o.postsMaxLimit);
    const before = req.query.before && !Number.isNaN(Date.parse(req.query.before)) ? req.query.before : null;
    return repo.listPosts({ providerIds: providerFilter(req.query.providers), limit, before });
  });

  app.get<{ Params: { id: string }; Querystring: { providers?: string } }>('/api/posts/:id/related', async (req, reply) => {
    const post = await repo.getPost(req.params.id);
    if (!post) return reply.code(404).send({ error: 'post not found' });
    const filter = providerFilter(req.query.providers);
    return { post, related: feed.index.related(post.id, { providerIds: filter ? new Set(filter) : null }) };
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
    const d = PRESETS.find(p => p.id === req.params.id) ?? await repo.getDashboard(req.params.id, ownerToken(req));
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

  return app;
}
