import pg from 'pg';
import { config } from './config';
import { migrate } from './migrate';
import { PgRepo } from './repo';
import { FeedService } from './feed';
import { startIngestion, type ProviderStatus } from './ingest';
import { seedDemo } from './demo';
import { buildApp } from './app';

const pool = new pg.Pool({ connectionString: config.databaseUrl });
await migrate(pool);
const repo = new PgRepo(pool, config.dashboards.listLimit);
await repo.syncProviders(config.providers);

const feed = new FeedService(repo, config.retentionHours, config.related);
await feed.warmUp();

let status: Record<string, ProviderStatus> = {};
if (config.demo) {
  await seedDemo(feed, { liveEveryMs: config.demoIntervalSeconds * 1000, providerIds: config.providers.map(p => p.id) });
} else {
  ({ status } = startIngestion(feed, config.providers, {
    intervalMs: config.pollMinutes * 60_000,
    fetch: { timeoutMs: config.fetchTimeoutMs, userAgent: config.userAgent, summaryMaxChars: config.summaryMaxChars },
  }));
}

const app = buildApp({ repo, feed, status, options: config });
await app.listen({ port: config.port, host: config.host });

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => { await app.close(); await pool.end(); process.exit(0); });
}
