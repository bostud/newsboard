// Оригінал і поширення історії поста рахує API (FeedService.origin / spread) — тут лише кеш запитів,
// щоб повторний вибір того самого поста не ходив на сервер.
import { STORY_MIN_SCORE, type OriginTrace } from '@news/core/origin';
import type { PostSpread } from '@news/core/spread';
import { api } from './api';

export type Spread = PostSpread;

const originCache = new Map<string, Promise<OriginTrace>>();

/** Оригінал поста: ланцюжок до найсхожішого ранішого допису тієї самої історії. */
export function findOrigin(postId: string, storyScore = STORY_MIN_SCORE): Promise<OriginTrace> {
  const key = `${postId}|${storyScore}`;
  const hit = originCache.get(key);
  if (hit) return hit;
  const run = api.origin(postId, storyScore);
  originCache.set(key, run);
  run.catch(() => originCache.delete(key));
  return run;
}

/** Дерево поширення навколо поста (сервер тримає короткий кеш, тож періодичне оновлення недороге). */
export const loadSpread = (postId: string, storyScore = STORY_MIN_SCORE): Promise<Spread> => api.spread(postId, storyScore);
