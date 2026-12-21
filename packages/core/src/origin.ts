// Пошук оригіналу новини: від поста крок за кроком до найсхожішого ранішого допису тієї самої історії,
// доки раніших не лишиться. Напрям визначає час публікації.
import type { Post, PostLink } from './types';

/** Схожість, нижче якої зв’язок не вважається спорідненням: пост без таких зв’язків — оригінал. */
export const ORIGINAL_MAX_SCORE = 0.05;
/**
 * Схожість, від якої раніший пост вважаємо тією самою історією: шлях до оригіналу і дерево поширення
 * йдуть лише такими зв’язками. Слабші (на живих даних — уже 30%) склеюють різні події зі спільною
 * лексикою: типові зведення про обстріли різних міст виглядали б однією історією.
 */
export const STORY_MIN_SCORE = 0.4;

/** Крок шляху до оригіналу: пост і схожість зв’язку, яким до нього дійшли. */
export interface OriginStep { post: Post; score: number }

export type OriginTrace =
  /** Немає жодного зв’язку від minScore: схожих публікацій немає */
  | { kind: 'original'; alone: true; later: 0 }
  /** Раніших постів тієї самої історії немає: later — скільки пізніших споріднених пов’язані з ним напряму */
  | { kind: 'original'; alone: false; later: number }
  /** origin — оригінал, path — кроки від поста до нього (без самого поста), кожен — до ранішого */
  | { kind: 'copy'; origin: Post; path: OriginStep[] };

/** Чи опубліковано a раніше за b (за однакового часу — менший id). */
export const publishedBefore = (a: Post, b: Post) => a.publishedAt < b.publishedAt || (a.publishedAt === b.publishedAt && a.id < b.id);

/**
 * Шлях від поста fromId до його оригіналу в графі posts/links. Кожен крок — до найсхожішого ранішого поста
 * (зв’язком від storyScore), доки раніших не лишиться; останній — оригінал.
 */
export function traceOrigin(
  posts: Post[], links: PostLink[], fromId: string,
  { minScore = ORIGINAL_MAX_SCORE, storyScore = STORY_MIN_SCORE } = {},
): OriginTrace | null {
  const byId = new Map(posts.map(p => [p.id, p]));
  if (!byId.has(fromId)) return null;
  const back = new Map<string, { id: string; score: number }[]>();
  let touching = 0, later = 0;
  for (const l of links) {
    const [a, b] = [byId.get(l.source), byId.get(l.target)];
    if (!a || !b || l.score < minScore) continue;
    // напрям визначаємо за часом, а не за порядком у зв’язку
    const [old, young] = publishedBefore(a, b) ? [a, b] : [b, a];
    if (a.id === fromId || b.id === fromId) { touching++; if (old.id === fromId) later++; }
    if (l.score >= storyScore) back.set(young.id, [...(back.get(young.id) ?? []), { id: old.id, score: l.score }]);
  }
  if (touching === 0) return { kind: 'original', alone: true, later: 0 };

  const path: OriginStep[] = [];
  const seen = new Set([fromId]);
  for (let cur = fromId; ;) {
    const next = (back.get(cur) ?? []).filter(e => !seen.has(e.id))
      .sort((x, y) => y.score - x.score || (publishedBefore(byId.get(x.id)!, byId.get(y.id)!) ? -1 : 1))[0];
    if (!next) break;
    seen.add(next.id);
    path.push({ post: byId.get(next.id)!, score: next.score });
    cur = next.id;
  }
  if (path.length === 0) return { kind: 'original', alone: false, later };
  return { kind: 'copy', origin: path[path.length - 1].post, path };
}
