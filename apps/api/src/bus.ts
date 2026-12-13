// Канал «з’явилися нові пости» між воркером і API (для лайв-стріму).
// У PostgreSQL — LISTEN/NOTIFY: окремий брокер не потрібен, а кілька копій API отримують ті самі події.
import pg from 'pg';

type Handler = (ids: string[]) => void;

export interface PostBus {
  publish(ids: string[]): Promise<void>;
  subscribe(fn: Handler): () => void;
}

/** Для тестів і запуску в одному процесі. */
export class MemoryBus implements PostBus {
  private handlers = new Set<Handler>();
  async publish(ids: string[]) { if (ids.length) for (const h of this.handlers) h(ids); }
  subscribe(fn: Handler) { this.handlers.add(fn); return () => { this.handlers.delete(fn); }; }
}

const CHANNEL = 'news_posts';
/** NOTIFY приймає до 8000 байт: id відправляємо пачками з запасом */
const MAX_PAYLOAD = 7000;

export function chunkIds(ids: string[], max = MAX_PAYLOAD): string[][] {
  const out: string[][] = [];
  let cur: string[] = [], size = 2;
  for (const id of ids) {
    const add = JSON.stringify(id).length + 1;
    if (cur.length && size + add > max) { out.push(cur); cur = []; size = 2; }
    cur.push(id); size += add;
  }
  if (cur.length) out.push(cur);
  return out;
}

export class PgBus implements PostBus {
  private handlers = new Set<Handler>();
  private client: pg.Client | null = null;
  private closed = false;
  private retryMs = 1000;

  constructor(private pool: pg.Pool, private connectionString: string, private log: Pick<Console, 'info' | 'warn'> = console) {}

  async publish(ids: string[]) {
    for (const part of chunkIds(ids)) await this.pool.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify(part)]);
  }

  subscribe(fn: Handler) { this.handlers.add(fn); return () => { this.handlers.delete(fn); }; }

  /** Слухає канал на окремому з’єднанні; після обриву перепідключається з наростаючою паузою. */
  async listen(): Promise<void> {
    const client = new pg.Client({ connectionString: this.connectionString });
    client.on('notification', msg => {
      if (msg.channel !== CHANNEL || !msg.payload) return;
      try {
        const ids = JSON.parse(msg.payload) as string[];
        for (const h of this.handlers) h(ids);
      } catch (e) { this.log.warn(`[bus] некоректне повідомлення: ${(e as Error).message}`); }
    });
    const reconnect = (why: string) => {
      if (this.closed || this.client !== client) return;
      this.client = null;
      this.log.warn(`[bus] з’єднання втрачено (${why}), повтор через ${this.retryMs / 1000} с`);
      client.end().catch(() => {});
      setTimeout(() => { void this.listen().catch(() => {}); }, this.retryMs).unref();
      this.retryMs = Math.min(this.retryMs * 2, 30_000);
    };
    client.on('error', e => reconnect(e.message));
    client.on('end', () => reconnect('end'));
    this.client = client;
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
      this.retryMs = 1000;
    } catch (e) {
      reconnect((e as Error).message);
      throw e;
    }
  }

  async close() {
    this.closed = true;
    await this.client?.end().catch(() => {});
    this.client = null;
  }
}
