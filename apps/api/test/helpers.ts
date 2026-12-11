import { extractLocations, type Post } from '@news/core';
export const iso = (minAgo: number) => new Date(Date.now() - minAgo * 60_000).toISOString();
export const mkPost = (id: string, providerId: string, title: string, minAgo: number, lang = 'uk'): Post => ({
  id, providerId, title, summary: '', url: `https://x/${id}`, publishedAt: iso(minAgo), ingestedAt: iso(0), lang, categories: [],
  locations: extractLocations(title),
});
