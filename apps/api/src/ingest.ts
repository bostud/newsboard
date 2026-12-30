// Запис стрічки (працює у воркері): зберігає нові пости, рахує їхні зв’язки один раз і повідомляє API.
import { linkPersons, RelatednessIndex, type LinkedPost, type Post, type RelatednessOptions, type ScoredLink } from '@news/core';
import type { Repo } from './repo';
import type { PostBus } from './bus';

type Log = Pick<Console, 'info' | 'warn'>;

export interface IngestOptions {
  retentionHours?: number;
  /** Скільки днів зберігати історію зв’язків персон; 0 — без обмеження */
  personLinksDays?: number;
  related?: RelatednessOptions;
  log?: Log;
}

/** Скільки постів розбирати за один прохід, коли шукаємо персон у вже збережених */
const PERSONS_BATCH = 500;

export class Ingestor {
  readonly index: RelatednessIndex;
  /** Пости, зв’язки яких не вдалося зберегти: повторюємо з наступним надходженням або очищенням */
  private retry = new Set<string>();

  constructor(private repo: Repo, private bus: PostBus, private o: IngestOptions = {}) {
    this.index = new RelatednessIndex(o.related);
  }

  private get log(): Log { return this.o.log ?? console; }
  private ago(hours: number) { return new Date(Date.now() - hours * 3_600_000).toISOString(); }
  private retentionCutoff() { return this.ago(this.o.retentionHours ?? 72); }
  /** null — історія зв’язків персон без обмеження */
  private personsCutoff() { const days = this.o.personLinksDays ?? 14; return days > 0 ? this.ago(days * 24) : null; }
  private windowCutoff() { return this.ago(this.index.windowHours); }

  /**
   * Після старту: пости вікна зберігання — в індекс; тим, для яких зв’язків ще немає
   * (збій або пости до появи зв’язків), — дораховує. Кожна пара рахується один раз:
   * спершу в індекс ідуть опрацьовані пости, потім по одному — неопрацьовані.
   */
  async warmUp(): Promise<{ indexed: number; linked: number }> {
    const cutoff = this.retentionCutoff();
    const [posts, unlinked] = await Promise.all([this.repo.postsSince(cutoff), this.repo.unlinkedSince(cutoff)]);
    for (const p of posts) if (!unlinked.has(p.id)) this.index.add(p);
    const todo = posts.filter(p => unlinked.has(p.id));
    for (let i = 0; i < todo.length; i += 500) {
      const part = todo.slice(i, i + 500);
      await this.repo.saveLinks(part.flatMap(p => this.index.link(p)), part.map(p => p.id));
    }
    // зв’язки шукаються лише в часовому вікні: старіші пости новим уже не споріднені
    this.index.pruneBefore(this.windowCutoff());
    return { indexed: this.index.size, linked: todo.length };
  }

  async ingest(posts: Post[]): Promise<Post[]> {
    const cutoff = this.retentionCutoff();
    const fresh = await this.repo.insertPosts(posts.filter(p => p.publishedAt >= cutoff));
    if (!fresh.length) return fresh;
    // до сповіщення: хто дізнався про допис, одразу бачить і його зв’язки персон
    await this.savePersons(fresh);
    try {
      await this.save(fresh.flatMap(p => this.index.link(p)), fresh.map(p => p.id));
    } finally {
      // стрічка має показати пост, навіть якщо зв’язки збережуться пізніше
      await this.bus.publish(fresh.map(p => p.id)).catch(e => this.log.warn(`[ingest] сповіщення не надіслано: ${e.message}`));
    }
    return fresh;
  }

  async prune() {
    for (const id of await this.repo.deleteOlderThan(this.retentionCutoff())) { this.index.remove(id); this.retry.delete(id); }
    this.index.pruneBefore(this.windowCutoff());
    await this.flushRetry();
    const cutoff = this.personsCutoff();
    if (cutoff) await this.repo.deletePersonLinksBefore(cutoff);
    await this.backfillPersons();
  }

  /** Шукає персон у збережених постах, де цього ще не робили (збій або пости до появи зв’язків персон); повертає, у скількох. */
  async backfillPersons(): Promise<number> {
    const cutoff = this.retentionCutoff();
    let done = 0;
    for (;;) {
      const posts = await this.repo.postsWithoutPersons(cutoff, PERSONS_BATCH);
      if (!posts.length || !await this.savePersons(posts)) return done;
      done += posts.length;
    }
  }

  /** Невдача нічого не позначає, тож ці пости повторить наступний backfillPersons. */
  private async savePersons(posts: Post[]): Promise<boolean> {
    const cutoff = this.personsCutoff();
    try {
      const found = posts.filter(p => !cutoff || p.publishedAt >= cutoff).map(linkPersons).filter((p): p is LinkedPost => p !== null);
      await this.repo.savePersonLinks(found, posts.map(p => p.id));
      return true;
    } catch (e) {
      this.log.warn(`[ingest] зв’язки персон для ${posts.length} постів не збережено, повторю пізніше: ${(e as Error).message}`);
      return false;
    }
  }

  private async save(links: ScoredLink[], ids: string[]) {
    await this.flushRetry();
    try {
      await this.repo.saveLinks(links, ids);
    } catch (e) {
      ids.forEach(id => this.retry.add(id));
      this.log.warn(`[ingest] зв’язки ${ids.length} постів не збережено, повторю пізніше: ${(e as Error).message}`);
    }
  }

  private async flushRetry() {
    if (!this.retry.size) return;
    const ids = [...this.retry].filter(id => this.index.has(id));
    try {
      await this.repo.saveLinks(ids.flatMap(id => this.index.scoreAgainst(id)), ids);
      this.retry.clear();
    } catch { /* лишаються в черзі */ }
  }
}
