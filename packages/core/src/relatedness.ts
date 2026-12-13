// Спорідненість новин для MVP: TF-IDF + косинусна схожість між постами у часовому вікні,
// бонус за спільну локацію і прості правила для типу реакції.
// Зв’язки рахує воркер один раз — коли пост надходить (див. RelatednessIndex.link), і зберігає їх;
// API лише читає збережені зв’язки. На етапі 2 схожість рахуватимуть багатомовні ембединги (pgvector).
import type { Post, ReactionType, ScoredLink } from './types';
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

/** norm кешується: idf (а з ним і довжина вектора) повільно дрейфує з розміром індексу, див. normOf */
interface Doc { post: Post; t: number; tf: Map<string, number>; norm?: number; normAt?: number }

export interface ReactionThresholds { repeat: number; retell: number; distortion: number }
export const DEFAULT_THRESHOLDS: ReactionThresholds = { repeat: 0.6, retell: 0.3, distortion: 0.2 };

export interface RelatednessOptions {
  /** Часове вікно пошуку споріднених постів, год */
  windowHours?: number;
  /** Мінімальна схожість, щоб зв’язок зберігся (0–1); нижчих порогів читання вже не дасть */
  minScore?: number;
  /** Надбавка до схожості за спільну згадану локацію */
  locationBonus?: number;
  /**
   * Кандидатів для порівняння дають лише слова, що трапляються не більше ніж у стількох постах вікна:
   * пара, у якої спільні тільки дуже поширені слова, майже ніколи не проходить поріг, а порівнювати її дорого.
   */
  maxTermDf?: number;
  /** Найбільше кандидатів на один новий пост (спершу ті, з ким спільні найрідкісніші слова) */
  maxCandidates?: number;
  /**
   * Найбільше зв’язків, що зберігає один новий пост (найсхожіші): велику історію, яку переказали сотні
   * джерел, інакше довелося б зберігати десятки тисяч пар. Пізніші пости додають власні зв’язки до нього.
   */
  maxLinks?: number;
}

/** Порядок у зв’язку: раніший пост — source; за однакового часу — менший id. */
export function orient(a: Post, b: Post): [Post, Post] {
  return a.publishedAt < b.publishedAt || (a.publishedAt === b.publishedAt && a.id < b.id) ? [a, b] : [b, a];
}

/**
 * Індекс воркера: пости часового вікна з частотами слів і списками «слово → пости».
 * Новий пост порівнюється лише з тими, з ким має спільні рідкісні слова, тож вартість
 * не росте пропорційно розміру вікна, як у повному переборі.
 */
export class RelatednessIndex {
  readonly docs = new Map<string, Doc>();
  readonly df = new Map<string, number>();
  private postings = new Map<string, Set<string>>();
  readonly windowHours: number;
  readonly minScore: number;
  private windowMs: number;
  private locationBonus: number;
  private maxTermDf: number;
  private maxCandidates: number;
  private maxLinks: number;

  constructor({ windowHours = 48, minScore = 0.18, locationBonus = 0.1, maxTermDf = 2000, maxCandidates = 2000, maxLinks = 50 }: RelatednessOptions = {}) {
    this.windowHours = windowHours;
    this.windowMs = windowHours * 3_600_000;
    this.minScore = minScore;
    this.locationBonus = locationBonus;
    this.maxTermDf = maxTermDf;
    this.maxCandidates = maxCandidates;
    this.maxLinks = maxLinks;
  }

  get size() { return this.docs.size; }
  has(id: string) { return this.docs.has(id); }

  /** Додає пост в індекс без пошуку зв’язків (пости, зв’язки яких уже збережено). */
  add(post: Post): void {
    if (this.docs.has(post.id)) return;
    const tf = new Map<string, number>();
    // заголовок важить удвічі більше за опис
    for (const t of tokens(`${post.title} ${post.title} ${post.summary}`)) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) {
      this.df.set(t, (this.df.get(t) ?? 0) + 1);
      let ids = this.postings.get(t);
      if (!ids) this.postings.set(t, (ids = new Set()));
      ids.add(post.id);
    }
    this.docs.set(post.id, { post, t: Date.parse(post.publishedAt), tf });
  }

  /**
   * Додає новий пост і повертає його зв’язки з постами індексу (і того самого джерела — з позначкою).
   * Кожна пара рахується один раз: коли надходить другий з двох постів.
   */
  link(post: Post): ScoredLink[] {
    if (this.docs.has(post.id)) return [];
    this.add(post);
    return this.scoreAgainst(post.id);
  }

  /** Зв’язки поста, що вже є в індексі, з усіма іншими (для повторної спроби, якщо зберегти не вдалося). */
  scoreAgainst(id: string): ScoredLink[] {
    const base = this.docs.get(id);
    if (!base) return [];
    // ваги нового поста рахуються один раз; для кандидата — лише спільні слова і кешована довжина вектора
    const terms = [...base.tf].map(([t, c]) => { const idf = this.idf(t); return { t, idf, w: (1 + Math.log(c)) * idf }; });
    const nb = Math.sqrt(terms.reduce((s, x) => s + x.w * x.w, 0)) || 1;
    const out: ScoredLink[] = [];
    for (const cid of this.candidates(base)) {
      const d = this.docs.get(cid)!;
      if (Math.abs(d.t - base.t) > this.windowMs) continue;
      let dot = 0;
      for (const x of terms) { const c = d.tf.get(x.t); if (c) dot += x.w * (1 + Math.log(c)) * x.idf; }
      if (dot === 0) continue;
      const sharedPlace = base.post.locations.some(l => d.post.locations.includes(l));
      const score = Math.min(1, dot / (nb * this.normOf(d)) + (sharedPlace ? this.locationBonus : 0));
      if (score < this.minScore) continue;
      const [first, second] = orient(base.post, d.post);
      out.push({ source: first.id, target: second.id, score: Number(score.toFixed(3)), sameProvider: first.providerId === second.providerId });
    }
    return out.length > this.maxLinks ? out.sort((a, b) => b.score - a.score).slice(0, this.maxLinks) : out;
  }

  remove(id: string): void {
    const d = this.docs.get(id);
    if (!d) return;
    for (const t of d.tf.keys()) {
      const n = (this.df.get(t) ?? 1) - 1;
      if (n <= 0) { this.df.delete(t); this.postings.delete(t); } else { this.df.set(t, n); this.postings.get(t)?.delete(id); }
    }
    this.docs.delete(id);
  }

  /** Прибирає пости, опубліковані раніше за iso: новим постам вони вже не споріднені. Повертає кількість. */
  pruneBefore(iso: string): number {
    const cut = Date.parse(iso);
    let n = 0;
    for (const [id, d] of this.docs) if (d.t < cut) { this.remove(id); n++; }
    return n;
  }

  /** Пости зі спільними словами, від найрідкісніших слів до поширеніших, у межах лімітів. */
  private candidates(base: Doc): Set<string> {
    const terms = [...base.tf.keys()].sort((a, b) => (this.df.get(a) ?? 0) - (this.df.get(b) ?? 0));
    const out = new Set<string>();
    for (const t of terms) {
      const ids = this.postings.get(t);
      if (!ids) continue;
      if (ids.size > this.maxTermDf) break; // далі лише ще поширеніші слова
      for (const id of ids) {
        if (id === base.post.id) continue;
        out.add(id);
        if (out.size >= this.maxCandidates) return out;
      }
    }
    return out;
  }

  private idf(t: string): number {
    return Math.log(1 + this.docs.size / (1 + (this.df.get(t) ?? 0)));
  }

  /** Довжина TF-IDF вектора поста; перераховується, коли індекс змінився більш ніж на 5% відтоді. */
  private normOf(d: Doc): number {
    const n = this.docs.size;
    if (d.norm !== undefined && Math.abs(n - d.normAt!) <= d.normAt! * 0.05) return d.norm;
    let s = 0;
    for (const [t, c] of d.tf) { const w = (1 + Math.log(c)) * this.idf(t); s += w * w; }
    d.norm = Math.sqrt(s) || 1;
    d.normAt = n;
    return d.norm;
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
