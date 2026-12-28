// Планувальник збору (у воркері). У кожного джерела власний час наступного опитування:
// після успіху — через інтервал (±jitter, щоб джерела не опитувалися хвилями), після помилки —
// з подвоєнням паузи до maxBackoffMs (або скільки попросив сервер у Retry-After).
// Черга: одночасно обробляється не більше `concurrency` джерел (завантаження, розбір і запис), решта чекає;
// опитуються лише джерела з `active` (додані до дашбордів); незмінені стрічки (304 / те саме тіло) не розбираються.
import { fetchFeedConditional, FeedHttpError, type FeedCache, type FeedResult, type FetchOptions, type Provider } from '@news/core';
import type { Ingestor } from './ingest';
import type { ProviderStatus, Repo } from './repo';

type Log = Pick<Console, 'info' | 'warn'>;

export interface PollOptions {
  intervalMs: number;
  concurrency: number;
  /** Які джерела опитувати зараз (перевіряється кожні activeEveryMs); без функції — усі */
  active?: () => Promise<ReadonlySet<string>>;
  activeEveryMs?: number;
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

/** Інтервал джерела: загальний або власний, якщо той довший. */
export const intervalOf = (p: Pick<Provider, 'pollMinutes'>, intervalMs: number) => Math.max(intervalMs, (p.pollMinutes ?? 0) * 60_000);

/** Виконує fn для кожного елемента, не більше limit одночасно. */
export async function eachLimit<T>(items: T[], limit: number, fn: (x: T) => Promise<void>) {
  let next = 0;
  const worker = async () => { while (next < items.length) await fn(items[next++]); };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
}

export function startPolling(ingestor: Ingestor, repo: Repo, providers: Provider[], opts: PollOptions) {
  const {
    intervalMs, concurrency, maxBackoffMs = 60 * 60_000, jitter = 0.1, activeEveryMs = 15_000, fetch: fetchOpts = {}, log = console,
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
  /** null — ще невідомо, кого опитувати */
  let active: ReadonlySet<string> | null = opts.active ? null : new Set(providers.map(p => p.id));
  let activeTimer: NodeJS.Timeout | undefined;
  let resolveFirst!: () => void;
  const first = new Promise<void>(r => { resolveFirst = r; });
  const isActive = (s: Slot) => !!active?.has(s.p.id);
  const checkFirst = () => { if (active && slots.every(s => s.polled || !isActive(s))) resolveFirst(); };
  checkFirst();

  async function pollOne(s: Slot) {
    s.running = true; running++;
    const every = intervalOf(s.p, intervalMs);
    const st = status[s.p.id];
    st.lastRun = new Date().toISOString();
    try {
      const r = await load(s.p, s.cache);
      s.cache = r.cache;
      const fresh = r.notModified ? [] : await ingestor.ingest(r.posts);
      s.failures = 0;
      s.nextAt = Date.now() + every * (1 + jitter * (Math.random() * 2 - 1));
      st.ok = true; st.lastError = null; st.ingested += fresh.length;
      if (fresh.length) log.info(`[${s.p.id}] +${fresh.length}`);
    } catch (e) {
      s.failures++;
      const wait = backoffMs(s.failures, every, Math.max(maxBackoffMs, every), e instanceof FeedHttpError ? e.retryAfterMs : null);
      s.nextAt = Date.now() + wait;
      st.ok = false; st.lastError = (e as Error).message;
      log.warn(`[${s.p.id}] ${st.lastError}; спроба ${s.failures}, наступна через ${Math.round(wait / 1000)} с`);
    }
    st.failures = s.failures;
    st.nextRun = new Date(s.nextAt).toISOString();
    await repo.saveProviderStatus(s.p.id, st).catch(e => log.warn(`[${s.p.id}] стан не збережено: ${e.message}`));
    s.running = false; running--;
    s.polled = true;
    checkFirst();
    schedule();
  }

  function schedule() {
    if (stopped) return;
    clearTimeout(timer);
    const now = Date.now();
    const due = slots.filter(s => isActive(s) && !s.running && s.nextAt <= now).sort((a, b) => a.nextAt - b.nextAt);
    const free = concurrency - running;
    for (const s of due.slice(0, free)) void pollOne(s);
    // черга не встигає: джерела чекають вільного місця довше за пів інтервалу
    const waiting = due[free];
    if (waiting && now - waiting.nextAt > intervalMs / 2 && now - lastLagWarn > intervalMs) {
      lastLagWarn = now;
      log.warn(`[poll] ${due.length - free} джерел чекають у черзі до ${Math.round((now - waiting.nextAt) / 1000)} с — збільште POLL_MINUTES або, якщо сервер витримає, INGEST_CONCURRENCY`);
    }
    // якщо місця зайняті, наступний запуск зробить завершення поточного опитування
    if (running >= concurrency) return;
    const next = Math.min(...slots.filter(s => isActive(s) && !s.running).map(s => s.nextAt));
    if (Number.isFinite(next)) timer = setTimeout(schedule, Math.max(0, next - now));
  }

  // додане до дашборда джерело потрапляє в чергу одразу після перевірки, прибране — більше не опитується
  async function refreshActive() {
    try {
      const next = await opts.active!();
      const names = (a: ReadonlySet<string>, b: ReadonlySet<string> | null) => slots.map(s => s.p.id).filter(id => a.has(id) && !b?.has(id));
      const added = names(next, active), removed = active ? names(active, next) : [];
      if (added.length) log.info(`[poll] збираємо: ${added.join(', ')}`);
      if (removed.length) log.info(`[poll] більше не збираємо (немає в дашбордах): ${removed.join(', ')}`);
      active = next;
      checkFirst();
      schedule();
    } catch (e) {
      log.warn(`[poll] перелік джерел дашбордів не оновлено: ${(e as Error).message}`);
    }
    if (!stopped) activeTimer = setTimeout(() => { void refreshActive(); }, activeEveryMs);
  }

  // старі пости прибираються окремим таймером, незалежно від розкладу джерел
  const pruneTimer = setInterval(() => { void ingestor.prune().catch(e => log.warn(`[prune] ${e.message}`)); }, intervalMs);
  if (opts.active) void refreshActive(); else schedule();
  return {
    status, first,
    stop: () => { stopped = true; clearTimeout(timer); clearTimeout(activeTimer); clearInterval(pruneTimer); },
  };
}
