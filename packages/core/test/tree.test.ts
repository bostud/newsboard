import { describe, expect, it } from 'vitest';
import { linkTree, pairCloseness, providerTree, treePath, type Post, type PostLink, type ProviderPair } from '../src';

const post = (id: string, min: number, providerId = `p-${id}`): Post => ({
  id, providerId, title: id, summary: '', url: `https://x/${id}`,
  publishedAt: new Date(Date.UTC(2026, 11, 20, 10, min)).toISOString(), ingestedAt: '', lang: 'uk', categories: [], locations: [],
});
const link = (source: string, target: string, score: number): PostLink => ({ source, target, score, reaction: 'retell' });

describe('linkTree', () => {
  // o(0) → a(10) → b(20); a → c(30); e(5) пов’язаний лише з пізнішим b; z — окремо
  const posts = [post('o', 0), post('a', 10), post('b', 20), post('c', 30), post('e', 5), post('z', 15)];
  const links = [link('o', 'a', 0.7), link('a', 'b', 0.6), link('o', 'b', 0.5), link('a', 'c', 0.4), link('e', 'b', 0.3)];

  it('корінь — найраніший пов’язаний допис; кожен — до найсхожішого ранішого в дереві', () => {
    const t = linkTree(posts, links, 'b')!;
    expect(t.rootId).toBe('o');
    expect(t.nodes.map(n => [n.post.id, n.parent, n.score, n.depth, n.back])).toEqual([
      ['o', null, 1, 0, false], ['e', 'b', 0.3, 3, true], ['a', 'o', 0.7, 1, false], ['b', 'a', 0.6, 2, false], ['c', 'a', 0.4, 2, false],
    ]);
    expect(t.nodes[2].reaction).toBe('retell');
    expect(t.extra.map(l => `${l.source}>${l.target}`)).toEqual(['o>b']);
  });

  it('поріг схожості відрізає слабкі гілки; невідомий допис — null', () => {
    expect(linkTree(posts, links, 'b', { minScore: 0.45 })!.nodes.map(n => n.post.id)).toEqual(['o', 'a', 'b']);
    expect(linkTree(posts, links, 'z')!.nodes.map(n => n.post.id)).toEqual(['z']);
    expect(linkTree(posts, links, 'nope')).toBeNull();
  });

  it('шлях від кореня', () => {
    const nodes = linkTree(posts, links, 'b')!.nodes.map(n => ({ id: n.post.id, parent: n.parent }));
    expect(treePath(nodes, 'e')).toEqual(['o', 'a', 'b', 'e']);
    expect(treePath(nodes, 'nope')).toEqual([]);
  });
});

describe('providerTree', () => {
  const pair = (a: string, b: string, closeness: number): ProviderPair =>
    ({ a, b, links: 1, aLinked: 1, bLinked: 1, score: 0.5, aFirst: 1, lagMinutes: 5, closeness });
  const pairs = [pair('a', 'b', 0.5), pair('b', 'c', 0.4), pair('a', 'c', 0.3), pair('c', 'd', 0.1), pair('x', 'y', 0.2)];
  const ids = ['a', 'b', 'c', 'd', 'x', 'y', 'lonely'];

  it('максимальний кістяковий ліс: найближчі пари, корінь — найбільш пов’язане джерело', () => {
    const t = providerTree(ids, pairs);
    expect(t.roots).toEqual(['b', 'x']);
    expect(t.nodes.map(n => [n.id, n.parent, n.depth])).toEqual([
      ['b', null, 0], ['a', 'b', 1], ['c', 'b', 1], ['d', 'c', 2], ['x', null, 0], ['y', 'x', 1],
    ]);
    expect(t.extra.map(p => `${p.a}-${p.b}`)).toEqual(['a-c']);
    expect(t.isolated).toEqual(['lonely']);
  });

  it('обраний корінь іде першим', () => {
    const t = providerTree(ids, pairs, 'y');
    expect(t.roots).toEqual(['y', 'b']);
    expect(t.nodes.find(n => n.id === 'x')!.parent).toBe('y');
  });

  it('близькість — частка дописів пари зі спорідненими', () => {
    expect(pairCloseness(2, 3, 10, 10)).toBe(0.25);
    expect(pairCloseness(0, 0, 0, 0)).toBe(0);
  });
});
