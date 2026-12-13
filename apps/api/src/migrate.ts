// Мінімальний раннер міграцій: виконує нові *.sql з папки migrations по порядку.
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from './config';

const DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

/** Ключ рекомендаційного блокування: API і воркер стартують одночасно, міграції має виконати лише один. */
const LOCK = 7_310_421;

export async function migrate(pool: pg.Pool): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map(r => r.name));
    for (const file of (await readdir(DIR)).filter(f => f.endsWith('.sql')).sort()) {
      if (done.has(file)) continue;
      try {
        await client.query('BEGIN');
        await client.query(await readFile(DIR + file, 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Міграція ${file} не вдалася: ${(e as Error).message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK]).catch(() => {});
    client.release();
  }
  return applied;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  migrate(pool).then(a => { console.log(a.length ? `Застосовано: ${a.join(', ')}` : 'Схема актуальна'); return pool.end(); })
    .catch(e => { console.error(e.message); process.exit(1); });
}
