// Читання стрічки (в API): споріднені пости і графи — зі збережених воркером зв’язків,
// нові пости для лайв-стріму — з каналу подій. Індексу в пам’яті API не тримає, тож пам’ять
// і час відповіді не залежать від кількості постів у вікні.
import { classify, DEFAULT_THRESHOLDS, type Post, type PostGraph, type PostLink, type ReactionThresholds, type RelatedPost } from '@news/core';
import type { Repo } from './repo';
import type { PostBus } from './bus';

type Listener = (posts: Post[]) => void;

export interface FeedOptions {
  /** Часове вікно спорідненості, год (лише для /api/meta: зв’язки поза вікном воркер не зберігає) */
  windowHours?: number;
  /** Типовий поріг схожості; нижчий за поріг воркера нічого не додасть */
  minScore?: number;
  /** Скільки споріднених на пост повертати (і брати на кожному кроці обходу графа) */
  limit?: number;
  thresholds?: ReactionThresholds;
  log?: Pick<Console, 'warn'>;
}

interface GraphQuery { providerIds?: string[] | null; sameProvider?: boolean; minScore?: number }

const newestFirst = (a: Post, b: Post) => b.publishedAt.localeCompare(a.publishedAt);

export class FeedService {
  readonly windowHours: number;
  private minScore: number;
  private limit: number;
  private thresholds: ReactionThresholds;
  private listeners = new Set<Listener>();

  constructor(private repo: Repo, bus: PostBus, o: FeedOptions = {}) {
    this.windowHours = o.windowHours ?? 48;
    this.minScore = o.minScore ?? 0.18;
    this.limit = o.limit ?? 30;
    this.thresholds = o.thresholds ?? DEFAULT_THRESHOLDS;
    const log = o.log ?? console;
    bus.subscribe(ids => {
      if (!this.listeners.size) return;
      this.repo.getPosts(ids)
        .then(posts => {
          posts.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
          if (posts.length) for (const l of this.listeners) l(posts);
        })
        .catch(e => log.warn(`[feed] нові пости не прочитано: ${e.message}`));
    });
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** Споріднені пости (типово інших джерел), найсхожіші першими; тип реакції — щодо base. */
  async related(base: Post, { providerIds = null, sameProvider = false, minScore = this.minScore, limit = this.limit }: GraphQuery & { limit?: number } = {}): Promise<RelatedPost[]> {
    const rows = await this.repo.neighbours([base.id], { providerIds, sameProvider, minScore, limit });
    const t0 = Date.parse(base.publishedAt);
    return rows.map(r => ({
      post: r.post, score: r.score,
      delayMinutes: Math.round((Date.parse(r.post.publishedAt) - t0) / 60_000),
      reaction: classify(base, r.post, r.score, this.thresholds),
    }));
  }

  /** Зв’язки між постами набору; source — раніший, тип реакції — пізнішого щодо ранішого. */
  async links(posts: Post[], { sameProvider = false, minScore = this.minScore }: GraphQuery = {}): Promise<PostLink[]> {
    const byId = new Map(posts.map(p => [p.id, p]));
    const rows = await this.repo.linksAmong([...byId.keys()], { sameProvider, minScore });
    return rows.map(l => ({
      source: l.source, target: l.target, score: l.score,
      reaction: classify(byId.get(l.source)!, byId.get(l.target)!, l.score, this.thresholds),
    }));
  }

  /**
   * Граф навколо поста: сам пост, його споріднені, їхні споріднені… до глибини depth, не більше maxNodes
   * постів (на кожному кроці — до limit найсхожіших на пост); між зібраними постами — усі зв’язки.
   * Один запит до сховища на рівень обходу.
   */
  async neighborhood(center: Post, { depth = 2, maxNodes = 150, providerIds = null, sameProvider = false, minScore = this.minScore }: GraphQuery & { depth?: number; maxNodes?: number } = {}): Promise<PostGraph> {
    const seen = new Map([[center.id, center]]);
    let frontier = [center.id];
    for (let level = 0; level < depth && frontier.length && seen.size < maxNodes; level++) {
      const rows = await this.repo.neighbours(frontier, { providerIds, sameProvider, minScore, limit: this.limit });
      const by = new Map<string, Post[]>();
      for (const r of rows) by.set(r.center, [...(by.get(r.center) ?? []), r.post]);
      const next: string[] = [];
      outer: for (const id of frontier) {
        for (const p of by.get(id) ?? []) {
          if (seen.size >= maxNodes) break outer;
          if (!seen.has(p.id)) { seen.set(p.id, p); next.push(p.id); }
        }
      }
      frontier = next;
    }
    const posts = [...seen.values()].sort(newestFirst);
    return { posts, links: await this.links(posts, { sameProvider, minScore }) };
  }
}
