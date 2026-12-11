// Планувальник збору: періодично опитує RSS-провайдерів.
import { fetchFeed, type FetchOptions, type Provider } from '@news/core';
import type { FeedService } from './feed';

export interface ProviderStatus { ok: boolean | null; lastRun: string | null; lastError: string | null; ingested: number }

export function startIngestion(feed: FeedService, providers: Provider[], opts: { intervalMs: number; fetch?: FetchOptions; log?: Pick<Console, 'info' | 'warn'> }) {
  const { intervalMs, fetch: fetchOpts = {}, log = console } = opts;
  const status: Record<string, ProviderStatus> = Object.fromEntries(providers.map(p => [p.id, { ok: null, lastRun: null, lastError: null, ingested: 0 }]));

  async function pollOne(p: Provider) {
    const s = status[p.id];
    s.lastRun = new Date().toISOString();
    try {
      const fresh = await feed.ingest(await fetchFeed(p, fetchOpts));
      s.ok = true; s.lastError = null; s.ingested += fresh.length;
      if (fresh.length) log.info(`[${p.id}] +${fresh.length}`);
    } catch (e) {
      s.ok = false; s.lastError = (e as Error).message;
      log.warn(`[${p.id}] ${s.lastError}`);
    }
  }

  const runAll = async () => { await Promise.allSettled(providers.map(pollOne)); await feed.prune(); };
  const first = runAll();
  const timer = setInterval(runAll, intervalMs);
  timer.unref();
  return { status, first, runAll, stop: () => clearInterval(timer) };
}
