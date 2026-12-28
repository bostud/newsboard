'use client';
// Лайв-стрім дашборда: фільтр джерел, пошук у заголовку або тексті і період «за останні N хв».
// Пости періоду беруться з API (since, q), нові — з лайв-стріму; вікно ковзає, тож старіші пости зникають самі.
// Довші за limits.postsMultiRangeMinutes періоди доступні лише, коли показано одне джерело.
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { fmtDate, LANGS, useData } from '@/lib/data';
import { useNow, usePref } from '@/lib/hooks';
import { textMatcher } from '@/lib/search';
import { fmtRange } from '@/lib/graph';
import type { Post } from '@/lib/types';
import { PostCard } from './PostCard';
import { ProviderFilter, useHiddenProviders } from './ProviderFilter';

export type Group = 'none' | 'date' | 'lang' | 'source';

/** Періоди, хв: до 30 хв — для будь-якої кількості джерел; довші — лише для одного (72 год — увесь час зберігання) */
const RANGES = [1, 5, 15, 30, 60, 360, 1440, 4320] as const;
const newestFirst = (a: Post, b: Post) => b.publishedAt.localeCompare(a.publishedAt);

export function StreamView({ dashboardId, providers, livePosts, fresh, group, onOpen, onGraph }: {
  dashboardId: string;
  providers: string[];
  /** Пости, що вже є на сторінці (початкова стрічка + лайв-стрім) */
  livePosts: Post[];
  fresh: { has(id: string): boolean };
  group: Group;
  onOpen: (id: string) => void;
  onGraph?: (id: string) => void;
}) {
  const { meta, byId } = useData();
  const cap = meta.limits.postsMultiRangeMinutes;
  const filter = useHiddenProviders(dashboardId, providers);
  const visible = useMemo(() => providers.filter(p => !filter.hidden.has(p)), [providers, filter.hidden]);
  const single = visible.length === 1;
  const [range, setRange] = usePref<number>(`dash.${dashboardId}.range`, 30, RANGES);
  // кілька джерел — період не довший за дозволений; вибір одного джерела повертає збережений довший
  const shortMax = Math.max(...RANGES.filter(m => m <= cap));
  const effective = single || range <= cap ? range : shortMax;
  const long = effective > cap;

  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(input.trim()), 300); return () => clearTimeout(t); }, [input]);

  // для короткого періоду беремо всі джерела дашборда (видно кількість у кожному), для довгого — лише обране
  const fetchIds = long ? visible : providers;
  const fetchKey = fetchIds.join(',');
  const [fetched, setFetched] = useState<Post[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  useEffect(() => {
    if (!fetchIds.length) { setFetched([]); setState('ok'); return; }
    let alive = true;
    setState('loading');
    api.posts(fetchIds, { since: new Date(Date.now() - effective * 60_000).toISOString(), q: q || undefined, limit: meta.limits.postsMaxLimit })
      .then(p => { if (alive) { setFetched(p); setState('ok'); } })
      .catch(() => alive && setState('error'));
    return () => { alive = false; };
  }, [fetchKey, effective, q, meta.limits.postsMaxLimit]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = useNow(5_000);
  const inPeriod = useMemo(() => {
    const from = now - effective * 60_000;
    const allowed = new Set(fetchIds);
    const match = textMatcher(q);
    const byId = new Map<string, Post>();
    for (const p of [...fetched, ...livePosts]) {
      if (!byId.has(p.id) && allowed.has(p.providerId) && Date.parse(p.publishedAt) >= from && match(p)) byId.set(p.id, p);
    }
    return [...byId.values()].sort(newestFirst);
  }, [fetched, livePosts, now, effective, q, fetchKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const c: Record<string, number | undefined> = {};
    for (const id of fetchIds) c[id] = 0;
    for (const p of inPeriod) c[p.providerId] = (c[p.providerId] ?? 0) + 1;
    return c;
  }, [inPeriod, fetchKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (filter.hidden.size ? inPeriod.filter(p => !filter.hidden.has(p.providerId)) : inPeriod), [inPeriod, filter.hidden]);

  const groups = useMemo(() => {
    const key = (p: Post) =>
      group === 'date' ? fmtDate(p.publishedAt) : group === 'lang' ? LANGS[p.lang] ?? p.lang : group === 'source' ? byId[p.providerId]?.name ?? p.providerId : '';
    const m = new Map<string, Post[]>();
    for (const p of shown) m.set(key(p), [...(m.get(key(p)) ?? []), p]);
    return [...m];
  }, [shown, group, byId]);

  const period = `за останні ${fmtRange(effective)}`;
  const truncated = fetched.length >= meta.limits.postsMaxLimit;

  return (
    <>
      <ProviderFilter providers={providers} counts={counts} hidden={filter.hidden} onToggle={filter.toggle} onShowAll={filter.showAll} />
      <div className="row wrap stream-filters">
        <input type="search" className="search" value={input} onChange={e => setInput(e.target.value)}
          placeholder="Пошук у заголовку або тексті" aria-label="Пошук у заголовку або тексті" maxLength={200} />
        <label title={single ? '' : `Довші за ${fmtRange(cap)} періоди — лише для одного джерела: залиште в фільтрі одне джерело`}>Період:{' '}
          <select value={effective} onChange={e => setRange(Number(e.target.value))}>
            {RANGES.map(m => (
              <option key={m} value={m} disabled={m > cap && !single}>
                {fmtRange(m)}{m > cap && !single ? ' — лише для одного джерела' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small" aria-live="polite">
        {state === 'loading' && fetched.length === 0 ? 'Завантаження…' : <>
          {shown.length} {plural(shown.length)} {period}{q && <> з «{q}»</>}
          {filter.hidden.size > 0 && <> · приховано джерел: {filter.hidden.size}</>}
          {truncated && <> · показано перші {meta.limits.postsMaxLimit}, звузьте період або пошук</>}
          {!single && range > cap && <> · довший період ({fmtRange(range)}) — лише для одного джерела</>}
        </>}
        {state === 'error' && <span className="err"> Не вдалося оновити стрічку.</span>}
      </p>
      {visible.length === 0 && <p className="muted">Усі джерела приховано. <button className="link" onClick={filter.showAll}>Показати всі</button></p>}
      {visible.length > 0 && state !== 'loading' && shown.length === 0 && (
        <p className="muted">Немає постів {period}{q && <> з «{q}»</>}. {single || effective < shortMax ? 'Спробуйте довший період' : 'Залиште одне джерело, щоб обрати довший період'}{q ? ' або інший запит' : ''}.</p>
      )}
      {groups.map(([k, list]) => (
        <div key={k || 'all'}>
          {k && <h2 className="group">{k} <span className="muted small">{list.length}</span></h2>}
          <div className="feed">{list.map(p => <PostCard key={p.id} post={p} fresh={fresh.has(p.id)} onOpen={onOpen} onGraph={onGraph} />)}</div>
        </div>
      ))}
    </>
  );
}

function plural(n: number) {
  const d = n % 10, h = n % 100;
  return d === 1 && h !== 11 ? 'пост' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'пости' : 'постів';
}
