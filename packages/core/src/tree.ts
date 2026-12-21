// Дерева для 2D-графа зв’язків: дерево зв’язків допису (у порядку часу публікації) і дерево
// найближчих джерел (максимальне кістякове дерево за близькістю пар провайдерів).
import type { Post, PostLink, ReactionType } from './types';
import { publishedBefore } from './origin';

// ---------- Дерево зв’язків допису ----------

export interface LinkTreeNode {
  post: Post;
  /** Допис, до якого приєднано цей (null — корінь, найраніший допис) */
  parent: string | null;
  /** Схожість із батьківським дописом (для кореня — 1) */
  score: number;
  /** Тип реакції пізнішого допису пари щодо ранішого (для кореня — null) */
  reaction: ReactionType | null;
  /** Кроків від кореня */
  depth: number;
  /** Батько опублікований пізніше: допис пов’язаний із деревом лише через пізніші дописи */
  back: boolean;
}

export interface LinkTree {
  /** Найраніший допис серед пов’язаних з обраним */
  rootId: string;
  /** Вузли в порядку публікації, першим — корінь */
  nodes: LinkTreeNode[];
  /** Зв’язки між вузлами дерева, що не увійшли в нього (додаткові) */
  extra: PostLink[];
}

/**
 * Дерево зв’язків навколо centerId: усі дописи, досяжні від нього зв’язками від minScore.
 * Корінь — найраніший з них; кожен наступний за часом допис приєднується до найсхожішого ранішого
 * допису, що вже є в дереві. Допис, пов’язаний лише з пізнішими, приєднується до найсхожішого з них (back).
 * null — centerId немає серед posts.
 */
export function linkTree(posts: Post[], links: PostLink[], centerId: string, { minScore = 0 } = {}): LinkTree | null {
  const byId = new Map(posts.map(p => [p.id, p]));
  if (!byId.has(centerId)) return null;
  const kept = links.filter(l => l.score >= minScore && l.source !== l.target && byId.has(l.source) && byId.has(l.target));
  const adj = new Map<string, { id: string; link: PostLink }[]>();
  for (const l of kept) {
    adj.set(l.source, [...(adj.get(l.source) ?? []), { id: l.target, link: l }]);
    adj.set(l.target, [...(adj.get(l.target) ?? []), { id: l.source, link: l }]);
  }

  // компонента зв’язності обраного допису
  const comp = new Set([centerId]);
  for (const queue = [centerId]; queue.length;) {
    for (const e of adj.get(queue.shift()!) ?? []) if (!comp.has(e.id)) { comp.add(e.id); queue.push(e.id); }
  }
  const ordered = [...comp].map(id => byId.get(id)!).sort((a, b) => (publishedBefore(a, b) ? -1 : 1));
  const root = ordered[0];

  type Pick = { id: string; link: PostLink };
  const parentOf = new Map<string, Pick | null>([[root.id, null]]);
  /** Найсхожіший сусід у дереві; only — додаткова умова на сусіда */
  const best = (id: string, only: (q: Post) => boolean) => {
    let out: Pick | null = null;
    for (const e of adj.get(id) ?? []) {
      if (!parentOf.has(e.id) || !only(byId.get(e.id)!)) continue;
      if (!out || e.link.score > out.link.score
        || (e.link.score === out.link.score && publishedBefore(byId.get(e.id)!, byId.get(out.id)!))) out = e;
    }
    return out;
  };
  // 1) у порядку часу — до ранішого
  for (const p of ordered.slice(1)) {
    const b = best(p.id, q => publishedBefore(q, p));
    if (b) parentOf.set(p.id, b);
  }
  // 2) ті, що лишились (пов’язані лише з пізнішими), — до будь-якого сусіда в дереві, доки є кого приєднати
  for (let changed = true; changed;) {
    changed = false;
    for (const p of ordered) {
      if (parentOf.has(p.id)) continue;
      const b = best(p.id, () => true);
      if (b) { parentOf.set(p.id, b); changed = true; }
    }
  }

  const depthOf = new Map<string, number>();
  const depth = (id: string): number => {
    if (!depthOf.has(id)) { const pr = parentOf.get(id); depthOf.set(id, pr ? depth(pr.id) + 1 : 0); }
    return depthOf.get(id)!;
  };
  const used = new Set<PostLink>();
  const nodes: LinkTreeNode[] = ordered.map(p => {
    const pr = parentOf.get(p.id) ?? null;
    if (pr) used.add(pr.link);
    return {
      post: p, parent: pr?.id ?? null, score: pr?.link.score ?? 1, reaction: pr?.link.reaction ?? null,
      depth: depth(p.id), back: !!pr && publishedBefore(p, byId.get(pr.id)!),
    };
  });
  const extra = kept.filter(l => !used.has(l) && comp.has(l.source) && comp.has(l.target));
  return { rootId: root.id, nodes, extra };
}

/** Ланцюжок від кореня дерева до id (включно); порожній, якщо id немає в дереві. */
export function treePath(nodes: { id: string; parent: string | null }[], id: string): string[] {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const out: string[] = [];
  for (let n = byId.get(id); n && !out.includes(n.id); n = n.parent ? byId.get(n.parent) : undefined) out.unshift(n.id);
  return out;
}

// ---------- Близькість джерел ----------

/** Близькість пари джерел за період: a < b (за id) */
export interface ProviderPair {
  a: string;
  b: string;
  /** Скільки пар споріднених дописів між джерелами */
  links: number;
  /** Скільки дописів джерела a (і b) мають споріднений допис в іншому джерелі пари */
  aLinked: number;
  bLinked: number;
  /** Середня схожість споріднених пар */
  score: number;
  /** У скількох парах допис a опублікований раніше за допис b */
  aFirst: number;
  /** Середнє відставання пізнішого допису пари від ранішого, хв */
  lagMinutes: number;
  /** Близькість 0–1: частка дописів обох джерел, що мають споріднений допис в іншому */
  closeness: number;
}

export interface ProviderAffinity {
  since: string;
  until: string;
  /** Скільки дописів кожного з обраних джерел за період (джерела без дописів — 0) */
  posts: Record<string, number>;
  /** Лише пари, що мають хоч один зв’язок */
  pairs: ProviderPair[];
}

/** Частка дописів обох джерел, що мають споріднений допис в іншому джерелі пари. */
export const pairCloseness = (aLinked: number, bLinked: number, aPosts: number, bPosts: number) =>
  aPosts + bPosts > 0 ? Math.min(1, (aLinked + bLinked) / (aPosts + bPosts)) : 0;

export interface ProviderTreeNode {
  id: string;
  parent: string | null;
  /** Пара з батьківським джерелом (для кореня — null) */
  pair: ProviderPair | null;
  depth: number;
}

export interface ProviderTree {
  /** Корені дерев: першим — дерево з rootId (або з найбільш пов’язаним джерелом) */
  roots: string[];
  /** Вузли всіх дерев (лише джерела, що мають хоч одну пару) */
  nodes: ProviderTreeNode[];
  /** Пари, що не увійшли в дерево */
  extra: ProviderPair[];
  /** Джерела без жодної пари */
  isolated: string[];
}

/**
 * Дерево найближчих джерел: максимальний кістяковий ліс за близькістю (Крускал). Кожну компоненту
 * підвішено за rootId, якщо він у ній, інакше — за джерело з найбільшою сумарною близькістю.
 */
export function providerTree(ids: string[], pairs: ProviderPair[], rootId: string | null = null): ProviderTree {
  const known = new Set(ids);
  const valid = pairs.filter(p => known.has(p.a) && known.has(p.b) && p.a !== p.b);
  const strength = new Map<string, number>();
  for (const p of valid) for (const id of [p.a, p.b]) strength.set(id, (strength.get(id) ?? 0) + p.closeness);

  // Крускал: найближчі пари першими
  const up = new Map(ids.map(id => [id, id]));
  const find = (x: string): string => { while (up.get(x) !== x) { up.set(x, up.get(up.get(x)!)!); x = up.get(x)!; } return x; };
  const inTree = new Set<ProviderPair>();
  const sorted = [...valid].sort((x, y) => y.closeness - x.closeness || y.links - x.links || `${x.a}|${x.b}`.localeCompare(`${y.a}|${y.b}`));
  for (const p of sorted) {
    const [ra, rb] = [find(p.a), find(p.b)];
    if (ra === rb) continue;
    up.set(ra, rb);
    inTree.add(p);
  }

  const adj = new Map<string, { id: string; pair: ProviderPair }[]>();
  for (const p of inTree) {
    adj.set(p.a, [...(adj.get(p.a) ?? []), { id: p.b, pair: p }]);
    adj.set(p.b, [...(adj.get(p.b) ?? []), { id: p.a, pair: p }]);
  }
  const linked = ids.filter(id => strength.has(id));
  const comps = new Map<string, string[]>();
  for (const id of linked) comps.set(find(id), [...(comps.get(find(id)) ?? []), id]);
  const rootOf = (members: string[]) => (rootId && members.includes(rootId) ? rootId
    : [...members].sort((x, y) => strength.get(y)! - strength.get(x)! || x.localeCompare(y))[0]);
  const roots = [...comps.values()].map(rootOf)
    .sort((x, y) => Number(y === rootId) - Number(x === rootId) || strength.get(y)! - strength.get(x)! || x.localeCompare(y));

  const nodes: ProviderTreeNode[] = [];
  for (const r of roots) {
    nodes.push({ id: r, parent: null, pair: null, depth: 0 });
    const seen = new Set([r]);
    for (const queue = [{ id: r, depth: 0 }]; queue.length;) {
      const cur = queue.shift()!;
      for (const e of adj.get(cur.id) ?? []) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        nodes.push({ id: e.id, parent: cur.id, pair: e.pair, depth: cur.depth + 1 });
        queue.push({ id: e.id, depth: cur.depth + 1 });
      }
    }
  }
  return { roots, nodes, extra: valid.filter(p => !inTree.has(p)), isolated: ids.filter(id => !strength.has(id)) };
}
