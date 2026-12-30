import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { providers } from '@news/core';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('без змінних оточення — типові значення', () => {
    const c = loadConfig({});
    expect(c.port).toBe(4000);
    expect(c.pollMinutes).toBe(3);
    expect(c.retentionHours).toBe(72);
    expect(c.corsOrigin).toEqual(['http://localhost:3000']);
    expect(c.providers).toHaveLength(providers.length);
    expect(c.related).toEqual({ windowHours: 48, minScore: 0.18, locationBonus: 0.1, limit: 30, maxTermDf: 2000, maxCandidates: 2000, maxLinks: 50, thresholds: { repeat: 0.6, retell: 0.3, distortion: 0.2 } });
    expect(c.persons).toEqual({ retentionDays: 14, maxPosts: 5000 });
    expect(c.ingestConcurrency).toBe(15);
    expect(c.pollAll).toBe(false);
    expect(c.demo).toBe(false);
  });

  it('читає значення, некоректні замінює типовими', () => {
    const c = loadConfig({ PORT: '8080', POLL_MINUTES: 'abc', RELATED_MIN_SCORE: '2', CORS_ORIGIN: 'https://a.ua, https://b.ua', DEMO: 'true', PROVIDERS: 'pravda,nv' });
    expect(c.port).toBe(8080);
    expect(c.pollMinutes).toBe(3);
    expect(c.related.minScore).toBe(0.18);
    expect(c.corsOrigin).toEqual(['https://a.ua', 'https://b.ua']);
    expect(c.demo).toBe(true);
    expect(c.providers.map(p => p.id)).toEqual(['pravda', 'nv']);
  });

  it('зв’язки персон: період зберігання можна змінити, 0 — без обмеження', () => {
    expect(loadConfig({ PERSON_LINKS_RETENTION_DAYS: '90' }).persons.retentionDays).toBe(90);
    expect(loadConfig({ PERSON_LINKS_RETENTION_DAYS: '0' }).persons.retentionDays).toBe(0);
    expect(loadConfig({ PERSON_LINKS_RETENTION_DAYS: '-1' }).persons.retentionDays).toBe(14);
  });

  it('PROVIDERS_FILE замінює вбудований перелік', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'prov-')), 'p.json');
    writeFileSync(file, JSON.stringify([{ id: 'x', name: 'X', url: 'https://x.example/rss' }]));
    const c = loadConfig({ PROVIDERS_FILE: file });
    expect(c.providers).toEqual([{ id: 'x', name: 'X', url: 'https://x.example/rss', site: 'https://x.example', kind: 'rss', lang: 'uk', country: '' }]);
  });
});
