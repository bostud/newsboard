// Уся конфігурація API береться зі змінних оточення. Жодна не обов'язкова:
// без них сервер стартує з типовими значеннями нижче (див. також .env.example).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { providers as defaultProviders, type Provider } from '@news/core';
import { loadEnvFiles } from '@news/core/env-file';

type Env = Record<string, string | undefined>;

function num(env: Env, name: string, def: number, { min = -Infinity, max = Infinity } = {}): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return def;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    console.warn(`[config] ${name}="${raw}" некоректне, використовую ${def}`);
    return def;
  }
  return n;
}

const str = (env: Env, name: string, def: string) => (env[name]?.trim() ? env[name]!.trim() : def);
const bool = (env: Env, name: string, def = false) => {
  const v = env[name]?.trim().toLowerCase();
  return v ? ['1', 'true', 'yes', 'on'].includes(v) : def;
};
const list = (env: Env, name: string) => (env[name] ?? '').split(',').map(s => s.trim()).filter(Boolean);

/** Провайдери: PROVIDERS_FILE (JSON-масив) замінює вбудований перелік, PROVIDERS обмежує його за id. */
function loadProviders(env: Env): Provider[] {
  let all = defaultProviders;
  const file = env.PROVIDERS_FILE?.trim();
  if (file) {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<Provider>[];
    all = parsed.map(p => {
      if (!p.id || !p.name || !p.url) throw new Error(`[config] у ${file} провайдер без id, name або url`);
      return { kind: 'rss', lang: 'uk', country: '', site: new URL(p.url).origin, ...p } as Provider;
    });
  }
  const only = list(env, 'PROVIDERS');
  return only.length ? all.filter(p => only.includes(p.id)) : all;
}

export function loadConfig(env: Env = process.env) {
  return {
    port: num(env, 'PORT', 4000, { min: 0, max: 65535 }),
    host: str(env, 'HOST', '0.0.0.0'),
    databaseUrl: str(env, 'DATABASE_URL', 'postgres://postgres:postgres@localhost:5432/news'),
    corsOrigin: list(env, 'CORS_ORIGIN').length ? list(env, 'CORS_ORIGIN') : ['http://localhost:3000'],
    logLevel: str(env, 'LOG_LEVEL', 'info'),

    providers: loadProviders(env),
    pollMinutes: num(env, 'POLL_MINUTES', 3, { min: 0.1 }),
    // типово збираються лише провайдери, додані хоча б до одного дашборда
    pollAll: bool(env, 'POLL_ALL'),
    // черга збору: скільки провайдерів обробляється одночасно (завантаження, розбір і запис), решта чекає
    ingestConcurrency: num(env, 'INGEST_CONCURRENCY', 15, { min: 1, max: 1000 }),
    // джерело з помилками опитується рідше: пауза подвоюється до цієї межі
    pollMaxBackoffMinutes: num(env, 'POLL_MAX_BACKOFF_MINUTES', 60, { min: 1 }),
    fetchTimeoutMs: num(env, 'FETCH_TIMEOUT_SECONDS', 15, { min: 1 }) * 1000,
    userAgent: str(env, 'USER_AGENT', 'news-portal/0.1 (+rss reader)'),
    summaryMaxChars: num(env, 'SUMMARY_MAX_CHARS', 600, { min: 0 }),
    retentionHours: num(env, 'RETENTION_HOURS', 72, { min: 1 }),

    related: {
      windowHours: num(env, 'RELATED_WINDOW_HOURS', 48, { min: 1 }),
      minScore: num(env, 'RELATED_MIN_SCORE', 0.18, { min: 0, max: 1 }),
      locationBonus: num(env, 'RELATED_LOCATION_BONUS', 0.1, { min: 0, max: 1 }),
      limit: num(env, 'RELATED_LIMIT', 30, { min: 1 }),
      // пошук зв’язків у воркері: слова, частіші за maxTermDf постів вікна, кандидатів не дають;
      // не більше maxCandidates порівнянь і maxLinks збережених зв’язків на новий пост
      maxTermDf: num(env, 'RELATED_MAX_TERM_DF', 2000, { min: 1 }),
      maxCandidates: num(env, 'RELATED_MAX_CANDIDATES', 2000, { min: 1 }),
      maxLinks: num(env, 'RELATED_MAX_LINKS', 50, { min: 1 }),
      thresholds: {
        repeat: num(env, 'REACTION_REPEAT_SCORE', 0.6, { min: 0, max: 1 }),
        retell: num(env, 'REACTION_RETELL_SCORE', 0.3, { min: 0, max: 1 }),
        distortion: num(env, 'REACTION_DISTORTION_SCORE', 0.2, { min: 0, max: 1 }),
      },
    },

    postsDefaultLimit: num(env, 'POSTS_DEFAULT_LIMIT', 200, { min: 1 }),
    postsMaxLimit: num(env, 'POSTS_MAX_LIMIT', 1000, { min: 1 }),
    // фільтр «за останні N хв» для кількох джерел; довші періоди — лише для одного джерела
    postsMultiRangeMinutes: num(env, 'POSTS_MULTI_RANGE_MINUTES', 30, { min: 1 }),
    ssePingSeconds: num(env, 'SSE_PING_SECONDS', 25, { min: 1 }),
    sseRetrySeconds: num(env, 'SSE_RETRY_SECONDS', 5, { min: 1 }),

    dashboards: {
      nameMax: num(env, 'DASHBOARD_NAME_MAX', 80, { min: 1 }),
      maxProviders: num(env, 'DASHBOARD_MAX_PROVIDERS', 50, { min: 1 }),
      listLimit: num(env, 'DASHBOARDS_LIST_LIMIT', 200, { min: 1 }),
    },

    // персональний моніторинг: ловців одного користувача на дашборді
    catchersMax: num(env, 'CATCHERS_MAX', 30, { min: 1, max: 200 }),

    recent: { maxHours: 48, maxPosts: num(env, 'RECENT_MAX_POSTS', 5000, { min: 1, max: 10_000 }) },
    graph: {
      // граф дашборда віддає пости разом зі зв’язками між ними, тож його розмір обмежено окремо від стрічки
      maxPosts: num(env, 'GRAPH_MAX_POSTS', 400, { min: 1, max: 2000 }),
      depth: num(env, 'GRAPH_DEPTH', 2, { min: 1, max: 4 }),
      maxNodes: num(env, 'GRAPH_MAX_NODES', 150, { min: 1, max: 1000 }),
    },

    // зв’язки персон: скільки днів зберігати історію (0 — без обмеження) і скільки найновіших дописів зводити в один граф
    persons: {
      retentionDays: num(env, 'PERSON_LINKS_RETENTION_DAYS', 14, { min: 0 }),
      maxPosts: num(env, 'PERSON_GRAPH_MAX_POSTS', 5000, { min: 1, max: 50_000 }),
    },

    demo: bool(env, 'DEMO'),
    demoIntervalSeconds: num(env, 'DEMO_INTERVAL_SECONDS', 20, { min: 1 }),
  };
}

export type Config = ReturnType<typeof loadConfig>;
// apps/api/.env має пріоритет над кореневим .env; обидва необов'язкові
loadEnvFiles([new URL('../.env', import.meta.url), new URL('../../../.env', import.meta.url)].map(u => fileURLToPath(u)));
export const config = loadConfig();
