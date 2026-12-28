'use client';
// Дописи за останні N годин для «Карти», «Персон» і «Подій» і те, що щойно надійшло (пульсація вузлів).
import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { newestFirst } from './graph';
import { useNow } from './hooks';
import type { Post } from './types';

/** Скільки пульсує вузол після надходження допису, мс */
const PULSE_MS = 60_000;

type Loaded = { key: string; posts: Post[]; truncated: boolean };

/** Дописи періоду (найновіші першими): з API, а нові — з лайв-стріму; вікно ковзає, старіші зникають самі. */
export function useRecentPosts(providers: string[], livePosts: Post[], hours: number) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const ids = providers.join(',');
  const key = `${hours}|${ids}`;
  useEffect(() => {
    let alive = true;
    setFailed(null);
    api.recent(ids.split(','), hours)
      .then(r => alive && setLoaded({ key, ...r }))
      .catch(() => alive && setFailed(key));
    return () => { alive = false; };
  }, [ids, hours, key]);

  const now = useNow(60_000);
  const posts = useMemo(() => {
    const from = now - hours * 3_600_000;
    const all = new Map([...(loaded?.posts ?? []), ...livePosts].map(p => [p.id, p]));
    return [...all.values()].filter(p => Date.parse(p.publishedAt) >= from).sort(newestFirst);
  }, [loaded, livePosts, now, hours]);

  return { posts, loading: loaded?.key !== key && failed !== key, failed: failed === key, truncated: loaded?.key === key && loaded.truncated };
}

/** id дописів, що надійшли лайв-стрімом за останню хвилину. */
export function useJustArrived(arrivals: ReadonlyMap<string, number>): Set<string> {
  const now = useNow(5_000);
  const ids = [...arrivals].filter(([, at]) => now - at < PULSE_MS).map(([id]) => id).join(',');
  // той самий набір — той самий об’єкт: інакше карта перемальовувалась би щотакту
  return useMemo(() => new Set(ids ? ids.split(',') : []), [ids]);
}
