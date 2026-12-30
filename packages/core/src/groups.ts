import type { Post } from './types';

/** Згадка персони або події в тексті */
export interface Mention {
  id: string;
  name: string;
  /** Назва точно в називному відмінку: такій віддаємо перевагу як назві групи */
  sure: boolean;
}

export interface PostGroup { id: string; name: string; posts: Post[] }

/** Група дописів без жодної згадки */
export const GENERAL_GROUP = 'general';

/**
 * Групує дописи за згадками в заголовку й описі. Допис потрапляє в кожну зі своїх груп, без згадок — у «Загальне».
 * Групи — від найбільшої (за рівності — з найновішим дописом), «Загальне» — завжди остання; дописи — найновіші першими.
 */
export function groupByMentions(posts: Post[], mentionsOf: (p: Post) => Mention[]): PostGroup[] {
  const groups = new Map<string, PostGroup & { names: Map<string, number> }>();
  const general: Post[] = [];
  for (const p of [...posts].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))) {
    const mentions = mentionsOf(p);
    if (!mentions.length) general.push(p);
    for (const m of mentions) {
      const g = groups.get(m.id) ?? { id: m.id, name: m.name, posts: [], names: new Map<string, number>() };
      groups.set(m.id, g);
      if (g.posts[g.posts.length - 1] !== p) g.posts.push(p);
      // точна назва переважує будь-яку кількість неточних
      g.names.set(m.name, (g.names.get(m.name) ?? 0) + (m.sure ? 10_000 : 1));
    }
  }
  const out = [...groups.values()]
    .map(({ id, posts, names }) => ({ id, posts, name: [...names].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.posts.length - a.posts.length || b.posts[0].publishedAt.localeCompare(a.posts[0].publishedAt) || a.id.localeCompare(b.id));
  if (general.length) out.push({ id: GENERAL_GROUP, name: 'Загальне', posts: general });
  return out;
}

export interface MentionShare { id: string; posts: number; share: number }

/** Скільки з цих дописів згадують кожного чи кожне: найчастіші першими. */
export function mentionShares(posts: Post[], mentionsOf: (p: Post) => Mention[]): MentionShare[] {
  const n = new Map<string, number>();
  for (const p of posts) for (const id of new Set(mentionsOf(p).map(m => m.id))) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n].map(([id, count]) => ({ id, posts: count, share: count / posts.length })).sort((a, b) => b.posts - a.posts || a.id.localeCompare(b.id));
}

export interface HourRow {
  /** Початок години за місцевим часом, мс */
  start: number;
  total: number;
  /** Дописи кожного джерела за цю годину, найновіші першими */
  byProvider: Record<string, Post[]>;
}

const HOUR = 3_600_000;
const hourOf = (iso: string) => new Date(iso).setMinutes(0, 0, 0);

/** Дописи за годиною публікації, найновіша година перша; години без дописів між ними теж є в переліку. */
export function groupByHour(posts: Post[]): HourRow[] {
  const rows = new Map<number, HourRow>();
  for (const p of [...posts].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))) {
    const start = hourOf(p.publishedAt);
    const row = rows.get(start) ?? { start, total: 0, byProvider: {} };
    rows.set(start, row);
    row.total++;
    (row.byProvider[p.providerId] ??= []).push(p);
  }
  const found = [...rows.keys()];
  if (!found.length) return [];
  const out: HourRow[] = [];
  for (let t = found[0]; t >= found[found.length - 1]; t -= HOUR) out.push(rows.get(t) ?? { start: t, total: 0, byProvider: {} });
  return out;
}
