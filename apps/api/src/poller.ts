// Планувальник збору (у воркері). У кожного джерела власний час наступного опитування:
// після успіху — через інтервал (±jitter, щоб джерела не опитувалися хвилями), після помилки —
// з подвоєнням паузи до maxBackoffMs (або скільки попросив сервер у Retry-After).
// Одночасно — не більше `concurrency` завантажень; незмінені стрічки (304 / те саме тіло) не розбираються.
import { fetchFeedConditional, FeedHttpError, type FeedCache, type FeedResult, type FetchOptions, type Provider } from '@news/core';
import type { Ingestor } from './ingest';
import type { ProviderStatus, Repo } from './repo';

type Log = Pick<Console, 'info' | 'warn'>;

export interface PollOptions {
  intervalMs: number;
  concurrency: number;
  /** Найдовша пауза між спробами для джерела, що постійно падає */
  maxBackoffMs?: number;
  /** Розкид інтервалу: 0.1 — ±10% */
  jitter?: number;
  fetch?: FetchOptions;
  log?: Log;
  /** Заміна завантаження стрічки (для тестів) */
  load?: (p: Provider, cache: FeedCache) => Promise<FeedResult>;
}

interface Slot { p: Provider; nextAt: number; failures: number; cache: FeedCache; running: boolean; polled: boolean }

/** Пауза після n-ї поспіль помилки: інтервал, 2×, 4×… до max; не менша, ніж просив сервер. */
export function backoffMs(failures: number, intervalMs: number, maxMs: number, retryAfterMs: number | null = null): number {
  const exp = intervalMs * 2 ** Math.max(0, failures - 1);
  return Math.min(Math.max(exp, retryAfterMs ?? 0), maxMs);
}

/** Виконує fn для кожного елемента, не більше limit одночасно. */
export async function eachLimit<T>(items: T[], limit: number, fn: (x: T) => Promise<void>) {
  let next = 0;
  const worker = async () => { while (next < items.length) await fn(items[next++]); };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
}

export function startPolling(ingestor: Ingestor, repo: Repo, providers: Provider[], opts: PollOptions) {
  const {
    intervalMs, concurrency, maxBackoffMs = 60 * 60_000, jitter = 0.1, fetch: fetchOpts = {}, log = console,
    load = (p: Provider, cache: FeedCache) => fetchFeedConditional(p, cache, fetchOpts),
  } = opts;
  const status: Record<string, ProviderStatus> = Object.fromEntries(providers.map(p => [p.id, {
    ok: null, lastRun: null, lastError: null, ingested: 0, nextRun: null, failures: 0,
  }]));
  const now0 = Date.now();
  // перше коло — одразу (паралельність однаково обмежена), далі кожне джерело йде своїм розкладом
  const slots: Slot[] = providers.map(p => ({ p, nextAt: now0, failures: 0, cache: {}, running: false, polled: false }));
  let running = 0;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let lastLagWarn = 0;
  let firstLeft = slots.length;
  let resolveFirst!: () => void;
  const first = new Promise<void>(r => { resolveFirst = r; });
  if (!firstLeft) resolveFirst();

  async function pollOne(s: Slot) {
    s.running = true; running++;
    const st = status[s.p.id];
    st.lastRun = new Date().toISOString();
    try {
      const r = await load(s.p, s.cache);
      s.cache = r.cache;
      const fresh = r.notModified ? [] : await ingestor.ingest(r.posts);
      s.failures = 0;
      s.nextAt = Date.now() + intervalMs * (1 + jitter * (Math.random() * 2 - 1));
      st.ok = true; st.lastError = null; st.ingested += fresh.length;
      if (fresh.length) log.info(`[${s.p.id}] +${fresh.length}`);
    } catch (e) {
      s.failures++;
      const wait = backoffMs(s.failures, intervalMs, maxBackoffMs, e instanceof FeedHttpError ? e.retryAfterMs : null);
      s.nextAt = Date.now() + wait;
      st.ok = false; st.lastError = (e as Error).message;
      log.warn(`[${s.p.id}] ${st.lastError}; спроба ${s.failures}, наступна через ${Math.round(wait / 1000)} с`);
    }
    st.failures = s.failures;
    st.nextRun = new Date(s.nextAt).toISOString();
    await repo.saveProviderStatus(s.p.id, st).catch(e => log.warn(`[${s.p.id}] стан не збережено: ${e.message}`));
    s.running = false; running--;
    if (!s.polled) { s.polled = true; if (--firstLeft === 0) resolveFirst(); }
    schedule();
  }

  function schedule() {
    if (stopped) return;
    clearTimeout(timer);
    const now = Date.now();
    const due = slots.filter(s => !s.running && s.nextAt <= now).sort((a, b) => a.nextAt - b.nextAt);
    const free = concurrency - running;
    for (const s of due.slice(0, free)) void pollOne(s);
    // черга не встигає: джерела чекають вільного місця довше за пів інтервалу
    const waiting = due[free];
    if (waiting && now - waiting.nextAt > intervalMs / 2 && now - lastLagWarn > intervalMs) {
      lastLagWarn = now;
      log.warn(`[poll] ${due.length - free} джерел чекають у черзі до ${Math.round((now - waiting.nextAt) / 1000)} с — збільште INGEST_CONCURRENCY або POLL_MINUTES`);
    }
    // якщо місця зайняті, наступний запуск зробить завершення поточного опитування
    if (running >= concurrency) return;
    const next = Math.min(...slots.filter(s => !s.running).map(s => s.nextAt));
    if (Number.isFinite(next)) timer = setTimeout(schedule, Math.max(0, next - now));
  }

  // старі пости прибираються окремим таймером, незалежно від розкладу джерел
  const pruneTimer = setInterval(() => { void ingestor.prune().catch(e => log.warn(`[prune] ${e.message}`)); }, intervalMs);
  schedule();
  return {
    status, first,
    stop: () => { stopped = true; clearTimeout(timer); clearInterval(pruneTimer); },
  };
}
