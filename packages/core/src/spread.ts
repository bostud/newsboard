// Дерево поширення новини: від оригіналу в порядку часу публікації. Кожен допис приєднується до
// найсхожішого ранішого допису, що вже є в дереві (зв’язком від storyScore), — так видно, з якого
// ресурсу на який і коли перейшла історія.
import type { Post, PostLink } from './types';
import { publishedBefore, STORY_MIN_SCORE } from './origin';

export interface SpreadNode {
  post: Post;
  /** Допис, від якого цей поширився (null — оригінал) */
  parent: string | null;
  /** Схожість із батьківським дописом (для оригіналу — 1) */
  score: number;
  /** Кроків від оригіналу */
  depth: number;
}

/** Поширення навколо обраного допису: оригінал, обраний і дерево в порядку публікації */
export interface PostSpread { rootId: string; selectedId: string; nodes: SpreadNode[] }

/** Вузли дерева в порядку публікації, першим — оригінал rootId; дописи, не пов’язані з ним, відкидаються. */
export function spreadTree(posts: Post[], links: PostLink[], rootId: string, { storyScore = STORY_MIN_SCORE } = {}): SpreadNode[] {
  const byId = new Map(posts.map(p => [p.id, p]));
  const root = byId.get(rootId);
  if (!root) return [];
  const adj = new Map<string, { id: string; score: number }[]>();
  for (const l of links) {
    if (l.score < storyScore || !byId.has(l.source) || !byId.has(l.target) || l.source === l.target) continue;
    adj.set(l.source, [...(adj.get(l.source) ?? []), { id: l.target, score: l.score }]);
    adj.set(l.target, [...(adj.get(l.target) ?? []), { id: l.source, score: l.score }]);
  }
  const tree = new Map<string, SpreadNode>([[rootId, { post: root, parent: null, score: 1, depth: 0 }]]);
  const later = posts.filter(p => p.id !== rootId && publishedBefore(root, p)).sort((a, b) => (publishedBefore(a, b) ? -1 : 1));
  for (const p of later) {
    let best: { id: string; score: number } | null = null;
    for (const e of adj.get(p.id) ?? []) {
      const q = tree.get(e.id);
      if (!q || !publishedBefore(q.post, p)) continue;
      if (!best || e.score > best.score || (e.score === best.score && publishedBefore(q.post, tree.get(best.id)!.post))) best = e;
    }
    if (best) tree.set(p.id, { post: p, parent: best.id, score: best.score, depth: tree.get(best.id)!.depth + 1 });
  }
  return [...tree.values()];
}

/** Ланцюжок від оригіналу до id (включно); порожній, якщо id немає в дереві. */
export function chainTo(nodes: SpreadNode[], id: string): string[] {
  const byId = new Map(nodes.map(n => [n.post.id, n]));
  const out: string[] = [];
  for (let n = byId.get(id); n; n = n.parent ? byId.get(n.parent) : undefined) out.unshift(n.post.id);
  return out;
}

/** Усі дописи, що поширилися від id (його нащадки, без нього самого). */
export function spreadFrom(nodes: SpreadNode[], id: string): Set<string> {
  const out = new Set<string>();
  // вузли впорядковані за часом, тож батько завжди трапляється раніше за нащадка
  for (const n of nodes) if (n.parent && (n.parent === id || out.has(n.parent))) out.add(n.post.id);
  return out;
}
