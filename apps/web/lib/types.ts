export type { Dashboard, Post, Provider, RelatedPost, ReactionType } from '@news/core';
export interface ProviderStatusLike { ok: boolean | null; lastRun: string | null; lastError: string | null; ingested: number }
