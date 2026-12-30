export type { LinkedPerson, LinkedPost, PersonCount, PersonGraph, PersonLink, PersonNode, PersonPair, Topic, TopicCount } from '@news/core';
export type { Catcher, CatcherInput, CatcherKind, Dashboard, DashboardRating, Post, PostGraph, PostLink, Provider, ProviderRating, RelatedPost, ReactionType } from '@news/core';
export interface ProviderStatusLike { ok: boolean | null; lastRun: string | null; lastError: string | null; ingested: number; nextRun?: string | null; failures?: number }
