// RSS-рушій: розбирає RSS 2.0 / Atom / RDF і нормалізує в єдиний формат поста.
import { XMLParser } from 'fast-xml-parser';
import { createHash } from 'node:crypto';
import type { Post, Provider } from './types';
import { guessLang, stripHtml } from './text';
import { extractLocations } from './locations';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  removeNSPrefix: true,
  trimValues: true,
  // Типовий ліміт у 1000 розкриттів рахує й звичайні &lt;/&gt; з HTML в описах:
  // стрічка Guardian World має їх понад 1000 і падала. Піднімаємо лише цей лічильник,
  // а захист від «entity bomb» (DOCTYPE-сутності: розмір, глибина, довжина) лишаємо.
  processEntities: {
    maxTotalExpansions: 100_000,
    maxExpansionDepth: 10,
    maxEntitySize: 10_000,
    maxExpandedLength: 100_000,
  },
});

type Node = any; // структура XML довільна
const asArray = (v: Node): Node[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

function text(v: Node): string {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (typeof v === 'object' && '#text' in v) return String(v['#text']);
  return '';
}

function atomLink(link: Node): string {
  const links = asArray(link);
  const alt = links.find(l => typeof l === 'object' && (!l['@rel'] || l['@rel'] === 'alternate'));
  if (alt) return alt['@href'];
  const first = links[0];
  return typeof first === 'string' ? first : first?.['@href'] ?? '';
}

function toIso(d: string): string | null {
  const t = Date.parse(d);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function postId(providerId: string, externalId: string): string {
  return createHash('sha1').update(`${providerId}|${externalId}`).digest('hex').slice(0, 16);
}

export interface ParseOptions {
  now?: Date;
  summaryMaxChars?: number;
  /** Час для поста без дати в стрічці (типово — час завантаження) */
  undatedAt?: (id: string) => string;
}

export function parseFeed(xml: string, provider: Pick<Provider, 'id' | 'lang'>, { now = new Date(), summaryMaxChars = 600, undatedAt }: ParseOptions = {}): Post[] {
  const doc = parser.parse(xml);
  const isAtom = !!doc.feed;
  const items: Node[] = doc.rss ? asArray(doc.rss.channel?.item) : isAtom ? asArray(doc.feed.entry) : doc.RDF ? asArray(doc.RDF.item) : [];
  const fetchedAt = now.toISOString();

  return items
    .map((it): Post => {
      const title = stripHtml(text(it.title));
      // порожній <description/> (Економічна правда) не має перекривати текст у content:encoded
      const summary = ([it.description, it.summary, it.content, it.encoded].map(v => stripHtml(text(v))).find(Boolean) ?? '').slice(0, summaryMaxChars);
      const url = isAtom ? atomLink(it.link) : text(it.link) || text(it.guid);
      const externalId = text(it.guid ?? it.id) || url || title;
      const id = postId(provider.id, externalId);
      const dated = toIso(text(it.pubDate ?? it.published ?? it.updated ?? it.date));
      return {
        id,
        providerId: provider.id,
        title,
        summary,
        url,
        // дата з майбутнього (помилка часового поясу, завтрашній номер газети) тримала б пост угорі стрічки
        publishedAt: !dated ? undatedAt?.(id) ?? fetchedAt : dated > fetchedAt ? fetchedAt : dated,
        ingestedAt: fetchedAt,
        lang: guessLang(`${title} ${summary}`, provider.lang),
        categories: asArray(it.category).map(c => text(c) || c?.['@term']).filter(Boolean),
        locations: extractLocations(`${title} ${summary}`),
      };
    })
    .filter(p => p.title || p.summary);
}

export interface FetchOptions { timeoutMs?: number; userAgent?: string; summaryMaxChars?: number; fetchImpl?: typeof fetch }

/** Що запам’ятати про стрічку між опитуваннями, щоб не завантажувати й не розбирати її знову без змін */
export interface FeedCache {
  etag?: string | null; lastModified?: string | null; bodyHash?: string | null;
  /** Коли вперше побачено пости без дати (id → ISO): інакше після очищення старих вони поверталися б як нові */
  undated?: Record<string, string>;
}
export interface FeedResult {
  posts: Post[];
  /** Стрічка не змінилася: 304 від сервера або те саме тіло, що й минулого разу */
  notModified: boolean;
  cache: FeedCache;
}

/** Помилка HTTP; retryAfterMs — якщо сервер попросив почекати (429/503 з Retry-After) */
export class FeedHttpError extends Error {
  constructor(readonly status: number, readonly retryAfterMs: number | null, providerId: string) {
    super(`${providerId}: HTTP ${status}`);
  }
}

function retryAfter(v: string | null, now = Date.now()): number | null {
  if (!v) return null;
  const s = Number(v);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : Math.max(0, t - now);
}

/** Текст стрічки в її кодуванні: з Content-Type, інакше з XML-декларації, інакше UTF-8. */
function decodeBody(body: ArrayBuffer, contentType: string | null): string {
  const head = new TextDecoder('latin1').decode(body.slice(0, 200));
  const label = /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1] ?? /^[^>]*\bencoding=["']([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
  try { return new TextDecoder(label).decode(body); } catch { return new TextDecoder().decode(body); }
}

/**
 * Умовне завантаження: надсилає збережені ETag / Last-Modified; на 304 нічого не завантажує.
 * Якщо сервер їх не підтримує, а тіло не змінилося, — не розбирає його вдруге.
 */
export async function fetchFeedConditional(provider: Provider, cache: FeedCache = {}, opts: FetchOptions = {}): Promise<FeedResult> {
  const { timeoutMs = 15_000, userAgent = 'news-portal/0.1 (+rss reader)', summaryMaxChars, fetchImpl = fetch } = opts;
  const headers: Record<string, string> = { 'user-agent': userAgent, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' };
  if (cache.etag) headers['if-none-match'] = cache.etag;
  if (cache.lastModified) headers['if-modified-since'] = cache.lastModified;
  const res = await fetchImpl(provider.url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  if (res.status === 304) return { posts: [], notModified: true, cache };
  if (!res.ok) throw new FeedHttpError(res.status, retryAfter(res.headers.get('retry-after')), provider.id);
  const body = decodeBody(await res.arrayBuffer(), res.headers.get('content-type'));
  const next: FeedCache = {
    etag: res.headers.get('etag'),
    lastModified: res.headers.get('last-modified'),
    bodyHash: createHash('sha1').update(body).digest('hex'),
  };
  if (next.bodyHash === cache.bodyHash) return { posts: [], notModified: true, cache: { ...next, undated: cache.undated } };
  const now = new Date();
  const undated: Record<string, string> = {};
  const posts = parseFeed(body, provider, { now, summaryMaxChars, undatedAt: id => (undated[id] = cache.undated?.[id] ?? now.toISOString()) });
  return { posts, notModified: false, cache: { ...next, undated } };
}

export async function fetchFeed(provider: Provider, opts: FetchOptions = {}): Promise<Post[]> {
  return (await fetchFeedConditional(provider, {}, opts)).posts;
}
