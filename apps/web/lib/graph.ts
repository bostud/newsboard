// Спільне для 2D-графа зв’язків: період, розкладка дерева, часова шкала, формати часу, кольори реакцій.
import type { Post, ReactionType } from './types';

export const newestFirst = (a: Post, b: Post) => b.publishedAt.localeCompare(a.publishedAt);

/** Посилання на граф зв’язків поза дашбордом: /graph#post=<id>&providers=a,b */
export function connectionsUrl(postId: string, providers?: string[]) {
  const qs = new URLSearchParams({ post: postId });
  if (providers?.length) qs.set('providers', providers.join(','));
  return `/graph#${qs}`;
}

// ---------- Період ----------

/** Тривалості періоду, год. Для графа допису період — навколо нього (±половина), для джерел — останні N год. */
export const PERIOD_HOURS = [1, 6, 24, 48] as const;

export interface Range { since: number; until: number }

/** Період: власний (from/to), навколо часу допису або останні hours годин до now. */
export function periodRange(hours: number, custom: Range | null, center: number | null, now: number): Range {
  if (custom) return custom;
  const ms = hours * 3_600_000;
  return center === null ? { since: now - ms, until: now } : { since: center - ms / 2, until: center + ms / 2 };
}

/** Значення для <input type="datetime-local"> у місцевому часі */
export function toLocalInput(ms: number) {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const fmtRange = (min: number) => (min < 60 ? `${min} хв` : `${min / 60} год`);
export const fmtPeriod = (hours: number, around: boolean) => (around ? `±${fmtRange((hours * 60) / 2)}` : fmtRange(hours * 60));

// ---------- Розкладка дерева ----------

/**
 * Рядки дерева: перша дитина продовжує рядок батька, кожна наступна починає новий рядок під
 * усіма рядками попередніх гілок. Діти — у порядку childrenOf. Повертає рядок вузла і кількість рядків.
 */
export function treeRows(roots: string[], childrenOf: (id: string) => string[]) {
  const rows = new Map<string, number>();
  let last = -1;
  const visit = (id: string, row: number) => {
    rows.set(id, row);
    last = Math.max(last, row);
    childrenOf(id).forEach((c, i) => { if (!rows.has(c)) visit(c, i === 0 ? row : last + 1); });
  };
  for (const r of roots) if (!rows.has(r)) visit(r, last + 1);
  return { rows, count: last + 1 };
}

/** Розмір піддерева кожного вузла (разом із ним) */
export function subtreeSizes(ids: string[], childrenOf: (id: string) => string[]) {
  const size = new Map<string, number>();
  const calc = (id: string): number => {
    if (!size.has(id)) { size.set(id, 1); size.set(id, 1 + childrenOf(id).reduce((s, c) => s + calc(c), 0)); }
    return size.get(id)!;
  };
  ids.forEach(calc);
  return size;
}

/** Діти кожного вузла за полем parent */
export function childrenMap<T extends { parent: string | null }>(nodes: T[], idOf: (n: T) => string) {
  const kids = new Map<string, string[]>();
  for (const n of nodes) if (n.parent) kids.set(n.parent, [...(kids.get(n.parent) ?? []), idOf(n)]);
  return (id: string) => kids.get(id) ?? [];
}

// ---------- Часова шкала ----------

const STEPS_MIN = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880];

/** Поділки осі часу: не більше ~maxTicks у проміжку [t0, t1] */
export function timeTicks(t0: number, t1: number, maxTicks = 7) {
  const span = Math.max(t1 - t0, 60_000);
  const stepMin = STEPS_MIN.find(m => span / 60_000 / m <= maxTicks) ?? STEPS_MIN[STEPS_MIN.length - 1];
  const step = stepMin * 60_000;
  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks.push(t);
  if (!ticks.length) ticks.push(t0);
  const multiDay = new Date(t0).toDateString() !== new Date(t1).toDateString();
  const fmt = (t: number) => new Date(t).toLocaleString('uk-UA', multiDay
    ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });
  return { ticks, fmt };
}

// ---------- Формати часу ----------

/** Зсув відносно обраного поста: «+5 хв», «−1 год 10 хв», «та сама хвилина». */
export function fmtDelta(ms: number): string {
  const s = Math.round(Math.abs(ms) / 1000);
  if (s < 60) return 'та сама хвилина';
  return `${ms < 0 ? '−' : '+'}${fmtSpan(s)}`;
}

/** Тривалість у хвилинах: «12 хв», «2 год 5 хв» */
export const fmtMinutes = (min: number) => (min < 1 ? 'менше хвилини' : fmtSpan(Math.round(min * 60)));

function fmtSpan(s: number): string {
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} хв`;
  const h = Math.floor(m / 60);
  return m % 60 && h < 6 ? `${h} год ${m % 60} хв` : `${h} год`;
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;

export const REACTION_COLORS: Record<ReactionType, string> = {
  repeat: '#22c55e', retell: '#60a5fa', distortion: '#f59e0b', refute: '#ef4444', reaction: '#c084fc', similar: '#94a3b8',
};
