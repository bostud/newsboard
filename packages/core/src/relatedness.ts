// Спорідненість новин для MVP: TF-IDF + косинусна схожість між постами різних джерел
// у часовому вікні, бонус за спільну локацію і прості правила для типу реакції.
// На етапі 2 схожість рахуватимуть багатомовні ембединги (pgvector), а інтерфейс лишиться тим самим.
import type { Post, ReactionType, RelatedPost } from './types';
import { numbers, tokens } from './text';

export const REACTIONS: Record<ReactionType, string> = {
  repeat: 'Повтор',
  retell: 'Переказ',
  distortion: 'Можливе викривлення',
  refute: 'Спростування',
  reaction: 'Реакція / коментар',
  similar: 'Схожа тема',
};

const REFUTE = /(спростов|фейк|неправд|не відповіда\S* дійсн|недостовірн|опровер|debunk|false claim|fake|denie[sd]|refute|no evidence)/iu;
const REACT = /(відреагув|реагу|прокоментув|коментар|заяв[аиу]|засуди|закликал|відповів|reacts?|responded|condemn|comment(ed|s)?|statement)/iu;

interface Doc { post: Post; tf: Map<string, number> }

export interface ReactionThresholds { repeat: number; retell: number; distortion: number }
export const DEFAULT_THRESHOLDS: ReactionThresholds = { repeat: 0.6, retell: 0.3, distortion: 0.2 };

export interface RelatednessOptions {
  /** Часове вікно пошуку споріднених постів, год */
  windowHours?: number;
  /** Мінімальна схожість, щоб пост вважався спорідненим (0–1) */
  minScore?: number;
  /** Надбавка до схожості за спільну згадану локацію */
  locationBonus?: number;
  /** Скільки споріднених постів повертати за замовчуванням */
  limit?: number;
  thresholds?: ReactionThresholds;
}

export class RelatednessIndex {
  readonly docs = new Map<string, Doc>();
  readonly df = new Map<string, number>();
  readonly windowHours: number;
  private windowMs: number;
  private minScore: number;
  private locationBonus: number;
  private defaultLimit: number;
  private thresholds: ReactionThresholds;

  constructor({ windowHours = 48, minScore = 0.18, locationBonus = 0.1, limit = 30, thresholds = DEFAULT_THRESHOLDS }: RelatednessOptions = {}) {
    this.windowHours = windowHours;
    this.windowMs = windowHours * 3_600_000;
    this.minScore = minScore;
    this.locationBonus = locationBonus;
    this.defaultLimit = limit;
    this.thresholds = thresholds;
  }

  add(post: Post): void {
    if (this.docs.has(post.id)) return;
    const tf = new Map<string, number>();
    // заголовок важить удвічі більше за опис
    for (const t of tokens(`${post.title} ${post.title} ${post.summary}`)) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.docs.set(post.id, { post, tf });
  }

  remove(id: string): void {
    const d = this.docs.get(id);
    if (!d) return;
    for (const t of d.tf.keys()) {
      const n = (this.df.get(t) ?? 1) - 1;
      if (n <= 0) this.df.delete(t); else this.df.set(t, n);
    }
    this.docs.delete(id);
  }

  private idf(t: string): number {
    return Math.log(1 + this.docs.size / (1 + (this.df.get(t) ?? 0)));
  }

  private vector(tf: Map<string, number>) {
    const v = new Map<string, number>();
    let norm = 0;
    for (const [t, c] of tf) {
      const w = (1 + Math.log(c)) * this.idf(t);
      v.set(t, w);
      norm += w * w;
    }
    return { v, norm: Math.sqrt(norm) || 1 };
  }

  similarity(a: Doc, b: Doc): number {
    const va = this.vector(a.tf), vb = this.vector(b.tf);
    const [small, big] = va.v.size < vb.v.size ? [va.v, vb.v] : [vb.v, va.v];
    let dot = 0;
    for (const [t, w] of small) { const o = big.get(t); if (o) dot += w * o; }
    return dot / (va.norm * vb.norm);
  }

  /** Споріднені пости інших джерел, найсхожіші першими. */
  related(postId: string, { limit = this.defaultLimit, providerIds = null as Set<string> | null } = {}): RelatedPost[] {
    const base = this.docs.get(postId);
    if (!base) return [];
    const t0 = Date.parse(base.post.publishedAt);
    const out: RelatedPost[] = [];
    for (const d of this.docs.values()) {
      const p = d.post;
      if (p.id === postId || p.providerId === base.post.providerId) continue;
      if (providerIds && !providerIds.has(p.providerId)) continue;
      const dt = Date.parse(p.publishedAt) - t0;
      if (Math.abs(dt) > this.windowMs) continue;
      const sharedPlace = base.post.locations.some(l => p.locations.includes(l));
      const score = Math.min(1, this.similarity(base, d) + (sharedPlace ? this.locationBonus : 0));
      if (score < this.minScore) continue;
      out.push({ post: p, score: Number(score.toFixed(3)), delayMinutes: Math.round(dt / 60_000), reaction: classify(base.post, p, score, this.thresholds) });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

/** Навмисно примітивна класифікація типу реакції з обмеженим набором правил. */
export function classify(
  base: Pick<Post, 'title' | 'summary'>,
  other: Pick<Post, 'title' | 'summary'>,
  score: number,
  t: ReactionThresholds = DEFAULT_THRESHOLDS,
): ReactionType {
  const baseText = `${base.title} ${base.summary}`;
  const otherText = `${other.title} ${other.summary}`;
  if (REFUTE.test(otherText) && !REFUTE.test(baseText)) return 'refute';
  if (score >= t.repeat) return 'repeat';
  if (score >= t.distortion) {
    const na = numbers(baseText), nb = numbers(otherText);
    const shared = [...na].filter(n => nb.has(n)).length;
    if (na.size && nb.size && shared === 0) return 'distortion';
  }
  if (REACT.test(otherText) && !REACT.test(baseText)) return 'reaction';
  if (score >= t.retell) return 'retell';
  return 'similar';
}
