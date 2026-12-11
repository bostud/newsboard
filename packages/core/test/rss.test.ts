import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFeed, stripHtml, guessLang } from '../src';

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

  it('порожня або чужа XML не ламає розбір', () => {
    expect(parseFeed('<html><body>nope</body></html>', { id: 'x', lang: 'en' })).toEqual([]);
  });
});

describe('текстові допоміжні', () => {
  it('stripHtml і guessLang', () => {
    expect(stripHtml('<p>A&amp;B&#39;s &amp;lt;tag&amp;gt;</p>')).toBe("A&B's &lt;tag&gt;");
    expect(guessLang('Привіт, світ', 'en')).toBe('uk');
    expect(guessLang('Hello world', 'uk')).toBe('en');
  });
});
