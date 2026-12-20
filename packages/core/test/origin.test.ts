import { describe, expect, it } from 'vitest';
import { traceOrigin, type Post, type PostLink } from '../src';

const post = (id: string, min: number): Post => ({
  id, providerId: `p-${id}`, title: id, summary: '', url: `https://x/${id}`,
  publishedAt: new Date(Date.UTC(2026, 11, 20, 10, min)).toISOString(), ingestedAt: '', lang: 'uk', categories: [], locations: [],
});
const link = (source: string, target: string, score: number): PostLink => ({ source, target, score, reaction: 'similar' });

describe('traceOrigin', () => {
  const posts = [post('o', 0), post('a', 10), post('b', 20), post('c', 30), post('late', 40)];

  it('без зв’язків від 5% — оригінал без схожих', () => {
    expect(traceOrigin(posts, [link('o', 'a', 0.04)], 'a')).toEqual({ kind: 'original', alone: true, later: 0 });
  });

  it('усі споріднені пізніші — пост перший у ланцюжку', () => {
    expect(traceOrigin(posts, [link('o', 'a', 0.5), link('o', 'b', 0.3), link('a', 'b', 0.4)], 'o'))
      .toEqual({ kind: 'original', alone: false, later: 2 });
  });

  it('кожен крок — до найсхожішого ранішого поста тієї самої історії', () => {
    const links = [link('b', 'c', 0.6), link('a', 'c', 0.35), link('a', 'b', 0.5), link('o', 'a', 0.4), link('o', 'b', 0.31), link('c', 'late', 0.9)];
    const t = traceOrigin(posts, links, 'c');
    expect(t?.kind).toBe('copy');
    if (t?.kind !== 'copy') return;
    expect(t.origin.id).toBe('o');
    expect(t.path.map(s => [s.post.id, s.score])).toEqual([['b', 0.6], ['a', 0.5], ['o', 0.4]]);
  });

  it('раніші пости лише слабко схожі — пост вважається оригіналом історії', () => {
    expect(traceOrigin(posts, [link('o', 'c', 0.2), link('c', 'late', 0.5)], 'c')).toEqual({ kind: 'original', alone: false, later: 1 });
    expect(traceOrigin(posts, [link('o', 'c', 0.2)], 'c', { storyScore: 0.1 })?.kind).toBe('copy');
  });

  it('напрям — за часом публікації, навіть якщо source у зв’язку пізніший', () => {
    const t = traceOrigin(posts, [link('b', 'o', 0.7)], 'b');
    expect(t?.kind === 'copy' && t.origin.id).toBe('o');
  });

  it('невідомий пост — null', () => {
    expect(traceOrigin(posts, [], 'nope')).toBeNull();
  });
});
