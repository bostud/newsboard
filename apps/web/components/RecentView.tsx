'use client';
// Спільна рамка «Карти», «Персон» (P2P), «Подій» (P2E) і моніторингу (P2T): період, дописи за нього, групи за згадками,
// вузли, що пульсують, і легенда джерел. Перемикання між цими вкладками не завантажує дописи знову.
import dynamic from 'next/dynamic';
import { useMemo, useRef } from 'react';
import { eventMentions } from '@news/core/events';
import { GENERAL_GROUP, groupByMentions, type Mention } from '@news/core/groups';
import { personMentions } from '@news/core/persons';
import { useData } from '@/lib/data';
import { usePref } from '@/lib/hooks';
import { useMonitor } from '@/lib/monitor';
import { useJustArrived, useRecentPosts } from '@/lib/recent';
import type { Post } from '@/lib/types';
import { MentionsGraph } from './MentionsGraph';
import { MonitorView } from './MonitorView';
import { ProvidersLegend } from './ProvidersLegend';

const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <p className="muted">Завантаження карти…</p> });

export type RecentKind = 'map' | 'persons' | 'events' | 'topics';

/** Періоди, год */
const HOURS = [48, 24, 12, 6, 3, 1] as const;
const plural = new Intl.PluralRules('uk');
const HOUR_WORD: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'година', few: 'години' };
const hoursLabel = (h: number) => `${h} ${HOUR_WORD[plural.select(h)] ?? 'годин'}`;

const MENTIONS_TITLE: Record<RecentKind, string> = { map: 'Локації', persons: 'Персони', events: 'Події', topics: 'Теми' };

export function RecentView({ kind, dashboardId, providers, livePosts, arrivals, onOpen, onSpread, onGraph, onPerson }: {
  kind: RecentKind;
  dashboardId: string;
  providers: string[];
  /** Пости, що вже є на сторінці (початкова стрічка + лайв-стрім) */
  livePosts: Post[];
  /** Коли надійшов кожен допис лайв-стріму: id → час, мс */
  arrivals: ReadonlyMap<string, number>;
  onOpen: (id: string) => void;
  onSpread: (postId: string) => void;
  onGraph: (postId: string) => void;
  onPerson: (person: { id: string; name: string }) => void;
}) {
  const { meta } = useData();
  const [hours, setHours] = usePref<number>('recent.hours', 48, HOURS);
  const { posts, loading, failed, truncated } = useRecentPosts(providers, livePosts, hours);
  const arrived = useJustArrived(arrivals);
  const monitor = useMonitor(dashboardId, kind === 'topics', posts);

  // текст допису не змінюється, тож розбираємо кожен лише раз
  const cache = useRef({ persons: new Map<string, Mention[]>(), events: new Map<string, Mention[]>() });
  const mentionsOf = useMemo(() => {
    if (kind === 'topics') return monitor.mentionsOf;
    if (kind === 'map') {
      const names = new Map(meta.places.map(p => [p.id, p.name]));
      return (p: Post): Mention[] => p.locations.filter(id => names.has(id)).map(id => ({ id, name: names.get(id)!, sure: true }));
    }
    const seen = cache.current[kind], find = kind === 'persons' ? personMentions : eventMentions;
    return (p: Post) => {
      let found = seen.get(p.id);
      if (!found) seen.set(p.id, found = find(`${p.title}. ${p.summary}`));
      return found;
    };
  }, [kind, meta.places, monitor.mentionsOf]);

  const groups = useMemo(() => groupByMentions(posts, mentionsOf), [posts, mentionsOf]);
  const nameOf = useMemo(() => new Map(groups.map(g => [g.id, g.name])), [groups]);
  const pulsing = useMemo(
    () => new Set(groups.filter(g => g.id !== GENERAL_GROUP && g.posts.some(p => arrived.has(p.id))).map(g => g.id)),
    [groups, arrived]);

  const legend = (
    <ProvidersLegend providers={providers} posts={posts} period={hoursLabel(hours)} title={MENTIONS_TITLE[kind]}
      mentionsOf={mentionsOf} nameOf={nameOf} />
  );

  return (
    <>
      <div className="row wrap stream-filters">
        <label>Період:{' '}
          <select value={hours} onChange={e => setHours(Number(e.target.value))}>
            {HOURS.map(h => <option key={h} value={h}>{hoursLabel(h)}</option>)}
          </select>
        </label>
        <span className="muted small" aria-live="polite">
          дописів: {posts.length}
          {loading && ' · завантаження…'}
          {truncated && ' · враховано лише найновіші, звузьте період'}
        </span>
        {failed && <span className="err small">Не вдалося завантажити весь період: показано лише вже отримані дописи.</span>}
      </div>
      {kind === 'map'
        ? <MapView posts={posts} pulsing={pulsing} legend={legend} onSpread={onSpread} onGraph={onGraph} />
        : kind === 'topics'
        ? <MonitorView monitor={monitor} posts={posts} period={hoursLabel(hours)} groups={groups} pulsing={pulsing} legend={legend} resetKey={hours} onOpen={onOpen} onGraph={onGraph} />
        : <MentionsGraph key={kind} kind={kind} groups={groups} pulsing={pulsing} legend={legend} resetKey={hours} onOpen={onOpen} onGraph={onGraph} onPerson={kind === 'persons' ? onPerson : undefined} />}
    </>
  );
}
