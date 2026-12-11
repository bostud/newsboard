// Сервіс стрічки: зберігає нові пости, підтримує індекс спорідненості і розсилає події підписникам.
import { RelatednessIndex, type Post, type RelatednessOptions } from '@news/core';
import type { Repo } from './repo';

type Listener = (posts: Post[]) => void;

export class FeedService {
  readonly index: RelatednessIndex;
  private listeners = new Set<Listener>();

  constructor(private repo: Repo, private retentionHours = 72, related: RelatednessOptions = {}) {
    this.index = new RelatednessIndex(related);
  }

  private cutoff() { return new Date(Date.now() - this.retentionHours * 3_600_000).toISOString(); }

  /** Підтягує в індекс пости за вікно зберігання (після перезапуску сервера). */
  async warmUp() {
    for (const p of await this.repo.postsSince(this.cutoff())) this.index.add(p);
  }

  async ingest(posts: Post[]): Promise<Post[]> {
    const cutoff = this.cutoff();
    const fresh = await this.repo.insertPosts(posts.filter(p => p.publishedAt >= cutoff));
    for (const p of fresh) this.index.add(p);
    if (fresh.length) for (const l of this.listeners) l(fresh);
    return fresh;
  }

  async prune() {
    for (const id of await this.repo.deleteOlderThan(this.cutoff())) this.index.remove(id);
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
}
