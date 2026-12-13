// API: лише читає (пости, зв’язки, стан збору) і пише дашборди. Збір і підрахунок зв’язків — у воркері (src/worker.ts).
import pg from 'pg';
import { config } from './config';
import { migrate } from './migrate';
import { PgRepo } from './repo';
import { PgBus } from './bus';
import { FeedService } from './feed';
import { buildApp } from './app';

const pool = new pg.Pool({ connectionString: config.databaseUrl });
await migrate(pool);
const repo = new PgRepo(pool, config.dashboards.listLimit);
const bus = new PgBus(pool, config.databaseUrl);
await bus.listen();
const feed = new FeedService(repo, bus, config.related);

const app = buildApp({ repo, feed, options: config });
await app.listen({ port: config.port, host: config.host });

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => { await app.close(); await bus.close(); await pool.end(); process.exit(0); });
}
