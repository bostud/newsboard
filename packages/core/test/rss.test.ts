import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFeed, stripHtml, guessLang, fetchFeedConditional, FeedHttpError, presetDashboards, providers, type Provider } from '../src';

const fx = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('parseFeed', () => {
  it('RSS 2.0: поля, HTML прибрано, дата в ISO, локації', () => {
    const posts = parseFeed(fx('rss.xml'), { id: 't', lang: 'uk' });
    expect(posts).toHaveLength(2);
    expect(posts[0].url).toBe('https://example.ua/news/1');
    expect(posts[0].publishedAt).toBe('2026-12-11T08:00:00.000Z');
    expect(posts[0].summary).not.toContain('<');
    expect(posts[0].lang).toBe('uk');
    expect(posts[0].categories).toEqual(['Новини']);
    expect(posts[0].locations).toEqual(['kyiv']);
  });

  it('Atom і RDF', () => {
    const a = parseFeed(fx('atom.xml'), { id: 'a', lang: 'en' });
    expect(a[0].url).toBe('https://example.com/a/1');
    expect(a[0].lang).toBe('en');
    const r = parseFeed(fx('rdf.xml'), { id: 'r', lang: 'en' });
    expect(r[0].title).toBe('Berlin hosts energy summit');
    expect(r[0].publishedAt).toBe('2026-12-11T07:00:00.000Z');
  });

  it('стабільний id', () => {
    const p = { id: 't', lang: 'uk' };
    expect(parseFeed(fx('rss.xml'), p)[0].id).toBe(parseFeed(fx('rss.xml'), p)[0].id);
  });

  it('стрічка з понад 1000 екранованими HTML-тегами (як у Guardian) розбирається', () => {
    const desc = '&lt;p&gt;Text&lt;/p&gt;'.repeat(30);
    const items = Array.from({ length: 20 }, (_, i) =>
      `<item><title>Story ${i}</title><link>https://example.com/${i}</link><description>${desc}</description></item>`).join('');
    const posts = parseFeed(`<rss version="2.0"><channel>${items}</channel></rss>`, { id: 'g', lang: 'en' });
    expect(posts).toHaveLength(20);
    expect(posts[0].summary).not.toContain('<');
  });

  it('порожня або чужа XML не ламає розбір', () => {
    expect(parseFeed('<html><body>nope</body></html>', { id: 'x', lang: 'en' })).toEqual([]);
  });
});

describe('текстові допоміжні', () => {
  it('stripHtml і guessLang', () => {
    expect(stripHtml('<p>A&amp;B&#39;s &amp;lt;tag&amp;gt;</p>')).toBe("A&B's &lt;tag&gt;");
    // шістнадцяткові й іменовані сутності (так кодує текст стрічка НВ); &#xA0; — нерозривний пробіл
    expect(stripHtml('&#x423;&#xA0;&#x41A;&#x440;&#x435;&#x43C;&#x43B;&#x456; &laquo;&#x442;&#x435;&#x441;&#x442;&raquo; &mdash; &#X49;&#99;')).toBe('У Кремлі «тест» — Ic');
    expect(stripHtml('a &#x110000; b')).toBe('a b');
    expect(guessLang('Привіт, світ', 'en')).toBe('uk');
    expect(guessLang('Hello world', 'uk')).toBe('en');
    expect(guessLang('Neue Gespräche in Berlin', 'de')).toBe('de');
  });
});

describe('fetchFeedConditional', () => {
  const provider = { id: 't', name: 'T', url: 'https://example.ua/rss', site: 'https://example.ua', lang: 'uk', country: 'UA', kind: 'rss' } as Provider;
  // імітація сервера: віддає стрічку з ETag, на збіг If-None-Match — 304; запам’ятовує заголовки запитів
  const server = (opts: { etag?: string; status?: number; retryAfter?: string } = {}) => {
    const seen: Record<string, string>[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const h = init.headers as Record<string, string>;
      seen.push(h);
      if (opts.status) return new Response('busy', { status: opts.status, headers: opts.retryAfter ? { 'retry-after': opts.retryAfter } : {} });
      if (opts.etag && h['if-none-match'] === opts.etag) return new Response(null, { status: 304 });
      return new Response(fx('rss.xml'), { status: 200, headers: opts.etag ? { etag: opts.etag, 'last-modified': 'Fri, 11 Dec 2026 08:00:00 GMT' } : {} });
    }) as unknown as typeof fetch;
    return { seen, fetchImpl };
  };

  it('ETag: другий запит умовний, 304 — без розбору', async () => {
    const s = server({ etag: '"v1"' });
    const first = await fetchFeedConditional(provider, {}, { fetchImpl: s.fetchImpl });
    expect(first.posts).toHaveLength(2);
    expect(first.notModified).toBe(false);
    expect(first.cache.etag).toBe('"v1"');
    const second = await fetchFeedConditional(provider, first.cache, { fetchImpl: s.fetchImpl });
    expect(second).toEqual({ posts: [], notModified: true, cache: first.cache });
    expect(s.seen[1]['if-none-match']).toBe('"v1"');
    expect(s.seen[1]['if-modified-since']).toBe('Fri, 11 Dec 2026 08:00:00 GMT');
  });

  it('без ETag: те саме тіло не розбирається вдруге', async () => {
    const s = server();
    const first = await fetchFeedConditional(provider, {}, { fetchImpl: s.fetchImpl });
    const second = await fetchFeedConditional(provider, first.cache, { fetchImpl: s.fetchImpl });
    expect(second.notModified).toBe(true);
    expect(second.posts).toEqual([]);
    expect(s.seen[1]['if-none-match']).toBeUndefined();
  });

  it('помилка HTTP з Retry-After', async () => {
    const err = await fetchFeedConditional(provider, {}, { fetchImpl: server({ status: 429, retryAfter: '120' }).fetchImpl }).catch(e => e);
    expect(err).toBeInstanceOf(FeedHttpError);
    expect(err.status).toBe(429);
    expect(err.retryAfterMs).toBe(120_000);
    const plain = await fetchFeedConditional(provider, {}, { fetchImpl: server({ status: 500 }).fetchImpl }).catch(e => e);
    expect(plain.retryAfterMs).toBeNull();
    expect(plain.message).toBe('t: HTTP 500');
  });
});

describe('порожній опис', () => {
  it('береться текст із content:encoded', () => {
    const feed = (d: string) => `<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item><title>Т</title><link>https://x/1</link>${d}<content:encoded>Повний текст</content:encoded></item></channel></rss>`;
    const summary = (d: string) => parseFeed(feed(d), { id: 'epravda', lang: 'uk' })[0].summary;
    expect(summary('<description/>')).toBe('Повний текст');
    expect(summary('<description>  </description>')).toBe('Повний текст');
    expect(summary('<description>Короткий</description>')).toBe('Короткий');
  });
});

describe('кодування і дати', () => {
  const provider = { id: 't', name: 'T', url: 'https://example.ua/rss', site: 'https://example.ua', lang: 'uk', country: 'UA', kind: 'rss' } as Provider;
  const feed = (items: string, encoding = 'utf-8') => `<?xml version="1.0" encoding="${encoding}"?><rss version="2.0"><channel>${items}</channel></rss>`;
  const load = (body: Uint8Array | string, cache = {}, type = 'application/xml') =>
    fetchFeedConditional(provider, cache, { fetchImpl: (async () => new Response(body as BodyInit, { headers: { 'content-type': type } })) as unknown as typeof fetch });
  // «Одеса» у windows-1251
  const cp1251 = (encoding: string) => {
    const [a, b] = feed('<item><title>@</title><link>https://x/1</link></item>', encoding).split('@');
    return Buffer.concat([Buffer.from(a), Buffer.from([0xce, 0xe4, 0xe5, 0xf1, 0xe0]), Buffer.from(b)]);
  };

  it('windows-1251 — з XML-декларації або з Content-Type; невідоме кодування — як UTF-8', async () => {
    expect((await load(cp1251('windows-1251'))).posts[0].title).toBe('Одеса');
    expect((await load(cp1251('utf-8'), {}, 'text/xml; charset=windows-1251')).posts[0].title).toBe('Одеса');
    expect((await load(feed('<item><title>Київ</title></item>', 'nope-1'))).posts[0].title).toBe('Київ');
  });

  it('дата з майбутнього обмежується часом завантаження', () => {
    const now = new Date('2026-12-11T10:00:00Z');
    const at = (d: string) => parseFeed(feed(`<item><title>Т</title><pubDate>${d}</pubDate></item>`), provider, { now })[0].publishedAt;
    expect(at('Fri, 11 Dec 2026 18:00:00 GMT')).toBe(now.toISOString());
    expect(at('Fri, 11 Dec 2026 09:00:00 GMT')).toBe('2026-12-11T09:00:00.000Z');
  });

  it('пост без дати зберігає час першої появи, поки він є в стрічці', async () => {
    const item = (n: number) => `<item><title>Т${n}</title><link>https://x/${n}</link></item>`;
    const first = await load(feed(item(1)));
    const cache = { ...first.cache, undated: Object.fromEntries(Object.keys(first.cache.undated!).map(id => [id, '2026-12-01T00:00:00.000Z'])) };
    const second = await load(feed(item(2) + item(1)), cache);
    expect(second.posts.find(p => p.title === 'Т1')!.publishedAt).toBe('2026-12-01T00:00:00.000Z');
    expect(second.posts.find(p => p.title === 'Т2')!.publishedAt > '2026-12-01').toBe(true);
    // без змін — пам’ять зберігається; пости, що зникли зі стрічки, забуваються
    expect((await load(feed(item(2) + item(1)), second.cache)).cache.undated).toEqual(second.cache.undated);
    expect(Object.keys((await load(feed(item(2)), second.cache)).cache.undated!)).toHaveLength(1);
  });
});

describe('перелік провайдерів', () => {
  it('id і адреси стрічок не повторюються, поля заповнені', () => {
    for (const key of ['id', 'url', 'name'] as const) expect(new Set(providers.map(p => p[key])).size).toBe(providers.length);
    expect(providers.every(p => /^[a-z0-9-]+$/.test(p.id) && /^https?:/.test(p.url) && /^https?:/.test(p.site) && /^[A-Z]{2}$/.test(p.country) && /^[a-z]{2}$/.test(p.lang))).toBe(true);
    expect(presetDashboards.flatMap(d => d.providers).every(id => providers.some(p => p.id === id))).toBe(true);
  });
});
