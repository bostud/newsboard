import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { buildApp } from '../src/app';
import { MemoryRepo } from '../src/repo';
import { FeedService } from '../src/feed';
import { mkPost } from './helpers';
import { providers } from '@news/core';

const repo = new MemoryRepo();
const feed = new FeedService(repo);
const app = buildApp({ repo, feed });
const limited = buildApp({ repo, feed, options: { providers: providers.filter(p => ['pravda', 'nv'].includes(p.id)), postsMaxLimit: 1 } });
const TOKEN = 'test-owner-token-0001';
const OTHER = 'test-owner-token-0002';

beforeAll(async () => {
  await feed.ingest([
    mkPost('aa01', 'pravda', 'У Києві дрони атакували енергетичний об’єкт', 30),
    mkPost('aa02', 'suspilne', 'Дрони атакували енергетичний об’єкт у Києві', 20),
    mkPost('aa03', 'bbc-world', 'Markets rally in London', 10, 'en'),
    mkPost('old1', 'nv', 'Стара новина', 60 * 24 * 10),
  ]);
});
afterAll(async () => { await app.close(); await limited.close(); });

describe('пости', () => {
  it('провайдери з іконками', async () => {
    const res = await app.inject('/api/providers');
    const list = res.json();
    expect(list.length).toBeGreaterThanOrEqual(10);
    expect(list.every((p: any) => p.url.startsWith('https://') && p.icon)).toBe(true);
  });

  it('стара новина за межами вікна не зберігається', async () => {
    expect(await repo.getPost('old1')).toBeNull();
  });

  it('фільтр провайдерів, найновіші першими', async () => {
    expect((await app.inject('/api/posts')).json().map((p: any) => p.id)).toEqual(['aa03', 'aa02', 'aa01']);
    const ua = (await app.inject('/api/posts?providers=pravda,suspilne,unknown')).json();
    expect(ua.map((p: any) => p.id)).toEqual(['aa02', 'aa01']);
    expect(ua[0].locations).toEqual(['kyiv']);
  });

  it('спорідненість', async () => {
    const r = (await app.inject('/api/posts/aa01/related')).json();
    expect(r.related.map((x: any) => x.post.id)).toEqual(['aa02']);
    expect((await app.inject('/api/posts/ffff/related')).statusCode).toBe(404);
  });

  it('meta не віддає внутрішні ключі довідника', async () => {
    const m = (await app.inject('/api/meta')).json();
    expect(m.reactions.refute).toBe('Спростування');
    expect(m.places[0]).not.toHaveProperty('keys');
  });
});

describe('налаштування', () => {
  it('обмежений перелік провайдерів і ліміт стрічки', async () => {
    expect((await limited.inject('/api/providers')).json().map((p: any) => p.id)).toEqual(['pravda', 'nv']);
    expect((await limited.inject('/api/posts')).json()).toHaveLength(1);
    const presets = (await limited.inject('/api/dashboards')).json().presets;
    expect(presets.every((d: any) => d.providers.every((id: string) => ['pravda', 'nv'].includes(id)))).toBe(true);
    const meta = (await limited.inject('/api/meta')).json();
    expect(meta.relatedWindowHours).toBe(48);
    expect(meta.limits.dashboardNameMax).toBe(80);
  });
});

describe('лайв-стрім', () => {
  it('надсилає нові пости лише обраних провайдерів', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/stream?providers=nv`, { signal: ctrl.signal });
    const reader = res.body!.getReader();
    await reader.read();
    await feed.ingest([mkPost('bb00', 'pravda', 'Інший провайдер', 0), mkPost('bb01', 'nv', 'Новий пост', 0)]);
    let text = '';
    while (!text.includes('bb01')) text += new TextDecoder().decode((await reader.read()).value);
    expect(text).toMatch(/event: post/);
    expect(text).not.toContain('bb00');
    ctrl.abort();
  });
});

describe('дашборди', () => {
  const h = (t: string) => ({ 'x-owner-token': t });
  let id = '';

  it('готові дашборди видно без токена', async () => {
    const r = (await app.inject('/api/dashboards')).json();
    expect(r.presets.length).toBe(3);
    expect((await app.inject('/api/dashboards/preset-ua')).json().providers).toContain('pravda');
  });

  it('створення вимагає токен і валідні провайдери', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/dashboards', payload: { name: 'X', providers: ['pravda'] } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/dashboards', headers: h(TOKEN), payload: { name: 'X', providers: ['nope'] } })).statusCode).toBe(400);
    const r = await app.inject({ method: 'POST', url: '/api/dashboards', headers: h(TOKEN), payload: { name: 'Енергетика', providers: ['pravda', 'nv'], isPublic: false } });
    expect(r.statusCode).toBe(201);
    id = r.json().id;
    expect(r.json().mine).toBe(true);
  });

  it('приватний дашборд бачить лише власник', async () => {
    expect((await app.inject({ url: `/api/dashboards/${id}`, headers: h(OTHER) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/dashboards/${id}`, headers: h(TOKEN) })).statusCode).toBe(200);
  });

  it('публічний дашборд з’являється в спільноті інших; чужий не можна змінити', async () => {
    await app.inject({ method: 'PUT', url: `/api/dashboards/${id}`, headers: h(TOKEN), payload: { name: 'Енергетика', providers: ['pravda'], isPublic: true } });
    const other = (await app.inject({ url: '/api/dashboards', headers: h(OTHER) })).json();
    expect(other.community.map((d: any) => d.id)).toContain(id);
    expect(other.mine).toEqual([]);
    expect((await app.inject({ method: 'PUT', url: `/api/dashboards/${id}`, headers: h(OTHER), payload: { name: 'Зламав', providers: ['pravda'] } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/dashboards/${id}`, headers: h(OTHER) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/dashboards/${id}`, headers: h(TOKEN) })).statusCode).toBe(204);
  });
});
