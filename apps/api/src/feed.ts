// Читання стрічки (в API): споріднені пости і графи — зі збережених воркером зв’язків,
// нові пости для лайв-стріму — з каналу подій. Індексу в пам’яті API не тримає, тож пам’ять
// і час відповіді не залежать від кількості постів у вікні.
import {
  classify, DEFAULT_THRESHOLDS, ORIGINAL_MAX_SCORE, pairCloseness, spreadTree, STORY_MIN_SCORE, traceOrigin,
  type OriginStep, type OriginTrace, type Post, type PostGraph, type PostLink, type PostSpread, type ProviderAffinity,
  type ReactionThresholds, type RelatedPost,
} from '@news/core';
import type { Period, Repo } from './repo';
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
  /** Скільки тримати пораховане поширення поста, мс (розміри для стрічки запитують пачками й часто) */
  spreadCacheMs?: number;
  log?: Pick<Console, 'warn'>;
}

/** Поріг тієї самої історії і межі обходу графа навколо поста */
export interface SpreadQuery { storyScore?: number; depth?: number; maxNodes?: number }

/** Скільки разів продовжувати пошук оригіналу від найранішого знайденого: обхід графа має обмежену глибину */
const ORIGIN_ROUNDS = 3;
/** Скільки поширень рахувати паралельно для розмірів */
const SPREAD_CONCURRENCY = 4;
const SPREAD_CACHE_MAX = 2000;

interface GraphQuery extends Period { providerIds?: string[] | null; sameProvider?: boolean; minScore?: number }

const newestFirst = (a: Post, b: Post) => b.publishedAt.localeCompare(a.publishedAt);

export class FeedService {
  readonly windowHours: number;
  private minScore: number;
  private limit: number;
  private thresholds: ReactionThresholds;
  private listeners = new Set<Listener>();
  private spreadCacheMs: number;
  private spreadCache = new Map<string, { at: number; value: Promise<PostSpread> }>();

  constructor(private repo: Repo, bus: PostBus, o: FeedOptions = {}) {
    this.windowHours = o.windowHours ?? 48;
    this.minScore = o.minScore ?? 0.18;
    this.limit = o.limit ?? 30;
    this.thresholds = o.thresholds ?? DEFAULT_THRESHOLDS;
    this.spreadCacheMs = o.spreadCacheMs ?? 30_000;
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
  async neighborhood(center: Post, { depth = 2, maxNodes = 150, providerIds = null, sameProvider = false, minScore = this.minScore, since = null, until = null }: GraphQuery & { depth?: number; maxNodes?: number } = {}): Promise<PostGraph> {
    const seen = new Map([[center.id, center]]);
    let frontier = [center.id];
    for (let level = 0; level < depth && frontier.length && seen.size < maxNodes; level++) {
      const rows = await this.repo.neighbours(frontier, { providerIds, sameProvider, minScore, limit: this.limit, since, until });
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

  /**
   * Близькість джерел за період: для кожної пари — зведення зв’язків між їхніми дописами (обидва за період)
   * і близькість 0–1 — частка дописів обох джерел, що мають споріднений допис в іншому.
   */
  async providerAffinity({ providerIds, since, until, minScore = this.minScore }: { providerIds: string[] | null; since: string; until: string; minScore?: number }): Promise<ProviderAffinity> {
    const { posts, pairs } = await this.repo.providerAffinity({ providerIds, since, until, minScore });
    const counts = Object.fromEntries((providerIds ?? Object.keys(posts)).map(id => [id, posts[id] ?? 0]));
    return {
      since, until, posts: counts,
      pairs: pairs.map(r => ({ ...r, closeness: pairCloseness(r.aLinked, r.bLinked, posts[r.a] ?? 0, posts[r.b] ?? 0) })),
    };
  }

  /**
   * Оригінал поста: крок за кроком до найсхожішого ранішого допису тієї самої історії (зв’язками від storyScore);
   * пост без жодного зв’язку від ORIGINAL_MAX_SCORE — оригінал без схожих.
   */
  async origin(post: Post, { storyScore = STORY_MIN_SCORE, depth = 2, maxNodes = 150 }: SpreadQuery = {}): Promise<OriginTrace> {
    const opts = { storyScore };
    const around = (p: Post) => this.neighborhood(p, { depth, maxNodes, sameProvider: true, minScore: ORIGINAL_MAX_SCORE });
    const g = await around(post);
    const first = traceOrigin(g.posts, g.links, post.id, opts)!;
    if (first.kind !== 'copy') return first;
    const path: OriginStep[] = [...first.path];
    for (let i = 1; i < ORIGIN_ROUNDS; i++) {
      const from = path[path.length - 1].post;
      const next = await around(from).then(d => traceOrigin(d.posts, d.links, from.id, opts));
      if (next?.kind !== 'copy') break;
      path.push(...next.path);
    }
    return { kind: 'copy', origin: path[path.length - 1].post, path };
  }

  /**
   * Поширення історії поста: від оригіналу (за тим самим порогом) у порядку публікації — графи навколо
   * оригіналу й поста і ланцюжок між ними, щоб пост гарантовано потрапив у дерево.
   */
  async spread(post: Post, q: SpreadQuery = {}): Promise<PostSpread> {
    const { storyScore = STORY_MIN_SCORE, depth = 2, maxNodes = 150 } = q;
    const trace = await this.origin(post, q);
    const root = trace.kind === 'copy' ? trace.origin : post;
    const graphs = await Promise.all([...new Map([[root.id, root], [post.id, post]]).values()]
      .map(p => this.neighborhood(p, { depth, maxNodes, sameProvider: true, minScore: storyScore })));
    const posts = new Map<string, Post>();
    const links = new Map<string, PostLink>();
    const addLink = (l: PostLink) => {
      const key = l.source < l.target ? `${l.source}|${l.target}` : `${l.target}|${l.source}`;
      if ((links.get(key)?.score ?? -1) < l.score) links.set(key, l);
    };
    for (const g of graphs) {
      for (const p of g.posts) posts.set(p.id, p);
      g.links.forEach(addLink);
    }
    if (trace.kind === 'copy') {
      let prev = post.id;
      for (const s of trace.path) {
        posts.set(s.post.id, s.post);
        addLink({ source: s.post.id, target: prev, score: s.score, reaction: 'similar' });
        prev = s.post.id;
      }
    }
    return { rootId: root.id, selectedId: post.id, nodes: spreadTree([...posts.values()], [...links.values()], root.id, { storyScore }) };
  }

  /** spread з коротким кешем: стрічка запитує розміри пачками, а вкладка «Поширення» оновлюється періодично. */
  cachedSpread(post: Post, q: SpreadQuery = {}): Promise<PostSpread> {
    const key = `${post.id}|${q.storyScore ?? STORY_MIN_SCORE}|${q.depth ?? 2}|${q.maxNodes ?? 150}`;
    const now = Date.now();
    const hit = this.spreadCache.get(key);
    if (hit && now - hit.at < this.spreadCacheMs) return hit.value;
    if (this.spreadCache.size >= SPREAD_CACHE_MAX) {
      for (const [k, v] of this.spreadCache) if (now - v.at >= this.spreadCacheMs) this.spreadCache.delete(k);
      if (this.spreadCache.size >= SPREAD_CACHE_MAX) this.spreadCache.clear();
    }
    const value = this.spread(post, q);
    this.spreadCache.set(key, { at: now, value });
    value.catch(() => this.spreadCache.delete(key));
    return value;
  }

  /** Скільки дописів у поширенні кожного поста — від оригіналу до останнього (як у вкладці «Поширення»). */
  async spreadSizes(posts: Post[], q: SpreadQuery = {}): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    let next = 0;
    const worker = async () => {
      while (next < posts.length) {
        const p = posts[next++];
        out[p.id] = (await this.cachedSpread(p, q)).nodes.length;
      }
    };
    await Promise.all(Array.from({ length: Math.min(SPREAD_CONCURRENCY, posts.length) }, worker));
    return out;
  }
}
