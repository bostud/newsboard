import { describe, expect, it } from 'vitest';
import { chainTo, spreadFrom, spreadTree, type Post, type PostLink } from '../src';

const post = (id: string, min: number, providerId = `p-${id}`): Post => ({
  id, providerId, title: id, summary: '', url: `https://x/${id}`,
  publishedAt: new Date(Date.UTC(2026, 11, 20, 10, min)).toISOString(), ingestedAt: '', lang: 'uk', categories: [], locations: [],
});
const link = (source: string, target: string, score: number): PostLink => ({ source, target, score, reaction: 'similar' });

describe('spreadTree', () => {
  // o(0) → a(10) → b(20) → c(30); a → d(25); e(5) пов’язаний лише слабко; x — раніший за оригінал
  const posts = [post('o', 0), post('a', 10), post('b', 20), post('c', 30), post('d', 25), post('e', 5), post('x', -5)];
  const links = [
    link('o', 'a', 0.7), link('a', 'b', 0.6), link('o', 'b', 0.4), link('b', 'c', 0.5), link('a', 'c', 0.45),
    link('a', 'd', 0.8), link('o', 'e', 0.1), link('x', 'o', 0.9), link('x', 'a', 0.95),
  ];
  const nodes = spreadTree(posts, links, 'o');

  it('будує дерево в порядку часу: кожен допис — від найсхожішого ранішого в дереві', () => {
    expect(nodes.map(n => [n.post.id, n.parent, n.score, n.depth])).toEqual([
      ['o', null, 1, 0], ['a', 'o', 0.7, 1], ['b', 'a', 0.6, 2], ['d', 'a', 0.8, 2], ['c', 'b', 0.5, 3],
    ]);
  });

  it('ланцюжок від оригіналу і продовження після допису', () => {
    expect(chainTo(nodes, 'c')).toEqual(['o', 'a', 'b', 'c']);
    expect([...spreadFrom(nodes, 'a')].sort()).toEqual(['b', 'c', 'd']);
    expect(spreadFrom(nodes, 'c').size).toBe(0);
    expect(chainTo(nodes, 'e')).toEqual([]);
  });

  it('поріг схожості обрізає слабкі гілки; невідомий оригінал — порожньо', () => {
    expect(spreadTree(posts, links, 'o', { storyScore: 0.65 }).map(n => n.post.id)).toEqual(['o', 'a', 'd']);
    expect(spreadTree(posts, links, 'nope')).toEqual([]);
  });
});
