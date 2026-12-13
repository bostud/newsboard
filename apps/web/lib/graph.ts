// Модель графа зв’язків для 3D-вигляду: вузли «за джерелами» або «за постами»,
// шкала кольору за близькістю в часі і підписи вузлів.
import type { Post, PostLink, ReactionType } from './types';

export type GraphMode = 'providers' | 'posts';
export type Palette = 'yellow' | 'spectrum';

export interface GNode {
  id: string;
  kind: GraphMode;
  label: string;
  providerId: string;
  /** Пости для «колеса», найновіші першими */
  posts: Post[];
  /** Час найновішого поста вузла (ISO) — від нього рахується колір */
  latest: string;
  /** Відносний розмір кулі */
  val: number;
  /** Центральний пост графа «Знайти зв’язки» */
  center?: boolean;
}

export interface GLink {
  source: string;
  target: string;
  /** Скільки пар споріднених постів стоїть за зв’язком (у режимі постів — 1) */
  weight: number;
  /** Схожість (середня для зв’язку між джерелами) */
  score: number;
  reaction?: ReactionType;
  /** Обидва пости з одного джерела */
  sameProvider?: boolean;
}

export interface GModel { nodes: GNode[]; links: GLink[] }

export const newestFirst = (a: Post, b: Post) => b.publishedAt.localeCompare(a.publishedAt);

/** Вузол = джерело. Зв’язок = скільки пар постів двох джерел споріднені. */
export function providerModel(posts: Post[], links: PostLink[], nameOf: (providerId: string) => string): GModel {
  const byProvider = new Map<string, Post[]>();
  for (const p of posts) byProvider.set(p.providerId, [...(byProvider.get(p.providerId) ?? []), p]);

  const nodes: GNode[] = [...byProvider].map(([pid, list]) => {
    list.sort(newestFirst);
    return { id: pid, kind: 'providers', label: nameOf(pid), providerId: pid, posts: list, latest: list[0].publishedAt, val: 1 + Math.sqrt(list.length) };
  });

  const providerOf = new Map(posts.map(p => [p.id, p.providerId]));
  const pairs = new Map<string, GLink>();
  for (const l of links) {
    const a = providerOf.get(l.source), b = providerOf.get(l.target);
    if (!a || !b || a === b) continue;
    const [source, target] = a < b ? [a, b] : [b, a];
    const key = `${source}|${target}`;
    const cur = pairs.get(key) ?? { source, target, weight: 0, score: 0 };
    cur.score = (cur.score * cur.weight + l.score) / (cur.weight + 1);
    cur.weight += 1;
    pairs.set(key, cur);
  }
  return { nodes, links: [...pairs.values()] };
}

/**
 * Вузол = пост. Зв’язок = спорідненість двох постів (колір — тип реакції).
 * «Колесо» поста — сам пост і пов’язані з ним, найновіші першими.
 */
export function postModel(posts: Post[], links: PostLink[], { centerId = null as string | null, hideIsolated = false } = {}): GModel {
  const byId = new Map(posts.map(p => [p.id, p]));
  const kept = links.filter(l => byId.has(l.source) && byId.has(l.target));
  const neighbours = new Map<string, Post[]>();
  for (const l of kept) {
    neighbours.set(l.source, [...(neighbours.get(l.source) ?? []), byId.get(l.target)!]);
    neighbours.set(l.target, [...(neighbours.get(l.target) ?? []), byId.get(l.source)!]);
  }
  const nodes: GNode[] = posts
    .filter(p => !hideIsolated || neighbours.has(p.id) || p.id === centerId)
    .map(p => {
      const nb = neighbours.get(p.id) ?? [];
      return {
        id: p.id, kind: 'posts', label: p.title, providerId: p.providerId,
        posts: [p, ...nb].sort(newestFirst), latest: p.publishedAt,
        val: p.id === centerId ? 8 : 1 + nb.length * 0.6, center: p.id === centerId,
      };
    });
  return {
    nodes,
    links: kept.map(l => ({
      source: l.source, target: l.target, weight: 1, score: l.score, reaction: l.reaction,
      sameProvider: byId.get(l.source)!.providerId === byId.get(l.target)!.providerId,
    })),
  };
}

/**
 * Фільтр графа «Знайти зв’язки»: лишає зв’язки зі схожістю від `minScore` і пости, опубліковані
 * не далі ніж `maxDiffMs` від обраного (раніше чи пізніше), а потім — лише досяжні від обраного
 * через уцілілі зв’язки, щоб у графі не лишалося відірваних шматків.
 */
export function filterPostGraph(posts: Post[], links: PostLink[], centerId: string, { minScore = 0, maxDiffMs = Infinity } = {}) {
  const center = posts.find(p => p.id === centerId);
  if (!center) return { posts, links, hidden: { byTime: 0, byScore: 0 } };
  const t0 = Date.parse(center.publishedAt);
  const inTime = new Set(posts.filter(p => p.id === centerId || Math.abs(Date.parse(p.publishedAt) - t0) <= maxDiffMs).map(p => p.id));
  const kept = links.filter(l => l.score >= minScore && inTime.has(l.source) && inTime.has(l.target));
  const adj = new Map<string, string[]>();
  for (const l of kept) {
    adj.set(l.source, [...(adj.get(l.source) ?? []), l.target]);
    adj.set(l.target, [...(adj.get(l.target) ?? []), l.source]);
  }
  const seen = new Set([centerId]);
  for (const queue = [centerId]; queue.length;) {
    for (const n of adj.get(queue.shift()!) ?? []) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  }
  return {
    posts: posts.filter(p => seen.has(p.id)),
    links: kept.filter(l => seen.has(l.source) && seen.has(l.target)),
    hidden: { byTime: posts.length - inTime.size, byScore: inTime.size - seen.size },
  };
}

// ---------- Колір: близькість у часі ----------
// Найяскравіший колір — найменша різниця в часі: від найновішого поста вузла до «зараз» (граф дашборда)
// або від обраного поста (граф «Знайти зв’язки»). Шкала лінійна в межах обраного діапазону.

/** Опорні кольори шкал: перший — найближче в часі (найяскравіше), останній — на межі діапазону й далі. */
export const PALETTES: Record<Palette, { label: string; stops: string[] }> = {
  yellow: { label: 'Жовта', stops: ['#fff6a3', '#ffe100', '#d4a900', '#8a6f12', '#4a4433'] },
  spectrum: { label: 'Спектр', stops: ['#ffe600', '#ff9f1c', '#f2545b', '#a24bd8', '#3d7bd9', '#4b5563'] },
};

/** Діапазони шкали, хв */
export const RANGES = [1, 5, 15, 30, 60, 360] as const;
export const fmtRange = (min: number) => (min < 60 ? `${min} хв` : `${min / 60} год`);

/** 0 — та сама мить, 1 — на межі діапазону або далі. */
export function rangeFraction(diffMs: number, rangeMs: number): number {
  return Math.min(1, Math.max(0, Math.abs(diffMs) / rangeMs));
}

const hex = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));

function mix(stops: string[], t: number): string {
  const pos = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(pos));
  const f = pos - i;
  const [a, b] = [hex(stops[i]), hex(stops[i + 1])];
  return `#${a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, '0')).join('')}`;
}

export const timeColor = (diffMs: number, palette: Palette, rangeMs: number) => mix(PALETTES[palette].stops, rangeFraction(diffMs, rangeMs));

export function fmtAge(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return 'щойно';
  return `${fmtSpan(s)} тому`;
}

/** Зсув відносно обраного поста: «+5 хв», «−1 год 10 хв», «та сама хвилина». */
export function fmtDelta(ms: number): string {
  const s = Math.round(Math.abs(ms) / 1000);
  if (s < 60) return 'та сама хвилина';
  return `${ms < 0 ? '−' : '+'}${fmtSpan(s)}`;
}

function fmtSpan(s: number): string {
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} хв`;
  const h = Math.floor(m / 60);
  return m % 60 && h < 6 ? `${h} год ${m % 60} хв` : `${h} год`;
}

/** Підпис вузла: «<джерело> | <перші 20 символів найновішого поста>». */
export function caption(providerName: string, n: GNode): string {
  const title = (n.posts[0]?.title ?? '').trim();
  const head = [...title].slice(0, 20).join('');
  return head ? `${providerName} | ${head}${[...title].length > 20 ? '…' : ''}` : providerName;
}

export const REACTION_COLORS: Record<ReactionType, string> = {
  repeat: '#22c55e', retell: '#60a5fa', distortion: '#f59e0b', refute: '#ef4444', reaction: '#c084fc', similar: '#94a3b8',
};
/** Зв’язок двох постів одного джерела */
export const SAME_PROVIDER_COLOR = '#2dd4bf';
