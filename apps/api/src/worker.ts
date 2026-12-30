// Воркер: опитує RSS (або генерує демо-пости), зберігає нові пости, рахує їхні зв’язки один раз
// і повідомляє API через PostgreSQL NOTIFY. Працює окремим процесом від API: важка робота
// не блокує відповіді користувачам. Запускайте одну копію: індекс спорідненості живе в її пам’яті.
import pg from 'pg';
import { config } from './config';
import { migrate } from './migrate';
import { PgRepo } from './repo';
import { PgBus } from './bus';
import { Ingestor } from './ingest';
import { startPolling } from './poller';
import { seedDemo } from './demo';
import { activeProviderIds } from './active';

const pool = new pg.Pool({ connectionString: config.databaseUrl });
await migrate(pool);
const repo = new PgRepo(pool, config.dashboards.listLimit);
await repo.syncProviders(config.providers);
const bus = new PgBus(pool, config.databaseUrl);

const ingestor = new Ingestor(repo, bus, { retentionHours: config.retentionHours, personLinksDays: config.persons.retentionDays, related: config.related });
const t0 = Date.now();
const warm = await ingestor.warmUp();
console.info(`[worker] в індексі ${warm.indexed} постів, дораховано зв’язки для ${warm.linked}, ${((Date.now() - t0) / 1000).toFixed(1)} с`);
const t1 = Date.now();
const scanned = await ingestor.backfillPersons();
if (scanned) console.info(`[worker] персон шукали в ${scanned} збережених постах, ${((Date.now() - t1) / 1000).toFixed(1)} с`);

let stop = () => {};
if (config.demo) {
  stop = await seedDemo(ingestor, { liveEveryMs: config.demoIntervalSeconds * 1000, providerIds: config.providers.map(p => p.id) });
} else {
  ({ stop } = startPolling(ingestor, repo, config.providers, {
    intervalMs: config.pollMinutes * 60_000,
    concurrency: config.ingestConcurrency,
    active: config.pollAll ? undefined : () => activeProviderIds(repo),
    maxBackoffMs: config.pollMaxBackoffMinutes * 60_000,
    fetch: { timeoutMs: config.fetchTimeoutMs, userAgent: config.userAgent, summaryMaxChars: config.summaryMaxChars },
  }));
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => { stop(); await pool.end(); process.exit(0); });
}
