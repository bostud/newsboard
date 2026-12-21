'use client';
// Граф зв’язків (2D): «Зв’язки допису» — дерево того, як пов’язані дописи в часі, і «Близькість джерел» —
// дерево найближчих пар джерел. Обидва — за обраний період серед обраних джерел.
import { useEffect, useMemo, useRef, useState } from 'react';
import { linkTree, type ProviderAffinity } from '@news/core/tree';
import { api } from '@/lib/api';
import { clientConfig } from '@/lib/config';
import { fmtDateTime, useData } from '@/lib/data';
import { fmtPeriod, newestFirst, PERIOD_HOURS, periodRange, toLocalInput, type Range } from '@/lib/graph';
import { useNow, usePref } from '@/lib/hooks';
import type { Post, PostGraph } from '@/lib/types';
import { PostTree } from './PostTree';
import { ProviderFilter } from './ProviderFilter';
import { ProviderIcon } from './ProviderIcon';
import { ProviderTree } from './ProviderTree';

export type GraphMode = 'post' | 'providers';
const MODES = ['post', 'providers'] as const;
/** Поріг схожості зв’язків дерева допису */
const POST_SCORES = [0.2, 0.3, 0.4, 0.5, 0.6, 0.8] as const;
/** Поріг схожості, від якого пара дописів рахується спільною історією двох джерел */
const PAIR_SCORES = [0.2, 0.3, 0.4, 0.5, 0.6] as const;
const PICK_LIMIT = 80;

export interface GraphState { mode: GraphMode; postId: string | null; providers: string[] }

export default function GraphView({ providers: pool, initialProviders, feed, postId, onPick, initialMode, onSpread, onState }: {
  /** Джерела, з яких можна обирати (дашборда або всі) */
  providers: string[];
  /** Обрані на початку (типово — усі з pool) */
  initialProviders?: string[];
  /** Стрічка, з якої обирають допис; без неї — завантажується для обраних джерел */
  feed?: Post[];
  postId: string | null;
  onPick: (id: string) => void;
  initialMode?: GraphMode;
  onSpread?: (id: string) => void;
  /** Стан змінився (для адреси сторінки) */
  onState?: (s: GraphState) => void;
}) {
  const [mode, setMode] = usePref<GraphMode>('graph.mode2d', initialMode ?? (postId ? 'post' : 'providers'), MODES);
  const [hours, setHours] = usePref<number>('graph.hours', 6, PERIOD_HOURS);
  const [custom, setCustom] = useState<Range | null>(null);
  const [postMin, setPostMin] = usePref<number>('graph.post.minScore', 0.4, POST_SCORES);
  const [pairMin, setPairMin] = usePref<number>('graph.providers.minScore', 0.3, PAIR_SCORES);
  const [showExtra, setShowExtra] = useState(false);
  const poolKey = pool.join(',');
  const [selected, setSelected] = useState<string[]>(() => (initialProviders?.length ? initialProviders.filter(id => pool.includes(id)) : pool));
  useEffect(() => { setSelected(cur => (cur.length ? cur.filter(id => pool.includes(id)) : pool)); }, [poolKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // явний режим (з адреси) або обраний допис важать більше за збережений вибір; новий допис — завжди режим допису
  useEffect(() => { if (initialMode) setMode(initialMode); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const seenPost = useRef(initialMode ? postId : null);
  useEffect(() => {
    if (postId && postId !== seenPost.current) setMode('post');
    seenPost.current = postId;
  }, [postId]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedKey = selected.join(',');
  useEffect(() => { onState?.({ mode, postId, providers: selected }); }, [mode, postId, selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // «зараз» оновлюється з інтервалом панелі «Як це поширюється»: з ним перезавантажуються дані
  const now = useNow(clientConfig.relatedRefreshMs);
  const { post: postData, error: postError, center } = usePostGraph(mode === 'post' ? postId : null, { hours, custom, min: postMin, providers: selected, now });
  const range = periodRange(hours, custom, mode === 'post' ? center : null, now);
  const affinity = useAffinity(mode === 'providers' && selected.length > 0, selected, range, pairMin);

  const tree = useMemo(() => (postData ? linkTree(postData.posts, postData.links, postData.center, { minScore: postMin }) : null), [postData, postMin]);
  const counts = useMemo<Record<string, number | undefined>>(() => {
    if (mode === 'providers') return affinity.data?.posts ?? {};
    const c: Record<string, number> = {};
    for (const n of tree?.nodes ?? []) c[n.post.providerId] = (c[n.post.providerId] ?? 0) + 1;
    return c;
  }, [mode, affinity.data, tree]);

  const hidden = useMemo(() => new Set(pool.filter(id => !selected.includes(id))), [poolKey, selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: string) => setSelected(cur => (cur.includes(id) ? cur.filter(x => x !== id) : pool.filter(x => x === id || cur.includes(x))));

  const controls = (
    <>
      <div className="toolbar row wrap graph-controls">
        <div className="seg" role="tablist" aria-label="Вигляд графа">
          {([['post', 'Зв’язки допису'], ['providers', 'Близькість джерел']] as const).map(([m, label]) => (
            <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{label}</button>
          ))}
        </div>
        <PeriodPicker hours={hours} setHours={h => { setHours(h); setCustom(null); }} custom={custom} setCustom={setCustom}
          around={mode === 'post' && center !== null} range={range} />
        {mode === 'post'
          ? (
            <label title="Зв’язки зі слабшою схожістю і дописи, пов’язані лише через них, не показуються">Мін. схожість:{' '}
              <select value={postMin} onChange={e => setPostMin(Number(e.target.value))}>
                {POST_SCORES.map(v => <option key={v} value={v}>{Math.round(v * 100)}%</option>)}
              </select>
            </label>
          ) : (
            <label title="Пара дописів двох джерел рахується спільною історією від цієї схожості">Мін. схожість:{' '}
              <select value={pairMin} onChange={e => setPairMin(Number(e.target.value))}>
                {PAIR_SCORES.map(v => <option key={v} value={v}>{Math.round(v * 100)}%</option>)}
              </select>
            </label>
          )}
        <label><input type="checkbox" checked={showExtra} onChange={e => setShowExtra(e.target.checked)} /> усі зв’язки (поза деревом)</label>
      </div>
      <ProviderFilter providers={pool} counts={counts} hidden={hidden} onToggle={toggle} onShowAll={() => setSelected(pool)} />
    </>
  );

  if (mode === 'providers') {
    return (
      <div className="graph2d">
        {controls}
        {selected.length === 0 && <p className="muted">Оберіть хоча б одне джерело.</p>}
        {affinity.error && <p className="err">Не вдалося порахувати близькість джерел.</p>}
        {selected.length > 0 && !affinity.data && !affinity.error && <p className="muted">Рахую близькість джерел…</p>}
        {selected.length > 0 && affinity.data && <ProviderTree affinity={affinity.data} providers={selected} showExtra={showExtra} />}
      </div>
    );
  }

  return (
    <div className="graph2d">
      {controls}
      <div className="spread">
        <PostPicker feed={feed} providers={selected} postId={postId} onPick={onPick} />
        <div className="spread-main">
          {!postId && <p className="muted">Оберіть допис ліворуч (або кнопкою «Граф зв’язків» у стрічці), щоб побачити, як з ним пов’язані інші дописи обраних джерел за період: від найранішого до найпізнішого.</p>}
          {postId && postError && <p className="err">{postError}</p>}
          {postId && !tree && !postError && <p className="muted">Шукаю зв’язки…</p>}
          {postId && tree && postData && (
            <PostTree tree={tree} centerId={postData.center} showExtra={showExtra} onRecenter={onPick} onSpread={onSpread} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Граф навколо допису за період і джерела; center — час допису (мс), щойно він відомий */
function usePostGraph(postId: string | null, { hours, custom, min, providers, now }: { hours: number; custom: Range | null; min: number; providers: string[]; now: number }) {
  const [data, setData] = useState<(PostGraph & { center: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [centerAt, setCenterAt] = useState<{ id: string; t: number } | null>(null);
  const center = postId && centerAt?.id === postId ? centerAt.t : null;

  // час допису потрібен, щоб відрахувати період навколо нього
  useEffect(() => {
    if (!postId || centerAt?.id === postId) return;
    let alive = true;
    setData(null);
    setError(null);
    api.postGraph(postId, { min: 1 })
      .then(d => { const p = d.posts.find(x => x.id === postId); if (alive && p) setCenterAt({ id: postId, t: Date.parse(p.publishedAt) }); })
      .catch(e => alive && setError(String(e.message).startsWith('404') ? 'Допис не знайдено: можливо, він уже старший за вікно зберігання.' : 'Не вдалося завантажити граф.'));
    return () => { alive = false; };
  }, [postId]); // eslint-disable-line react-hooks/exhaustive-deps

  const range = center === null ? null : periodRange(hours, custom, center, now);
  const key = `${postId}|${range?.since}|${range?.until}|${min}|${providers.join(',')}`;
  useEffect(() => {
    if (!postId || !range) return;
    let alive = true;
    api.postGraph(postId, { min, providers, since: new Date(range.since).toISOString(), until: new Date(range.until).toISOString() })
      .then(d => { if (alive) { setData(d); setError(null); } })
      .catch(() => alive && setError('Не вдалося завантажити граф.'));
    return () => { alive = false; };
  }, [key, now]); // eslint-disable-line react-hooks/exhaustive-deps

  return { post: data && data.center === postId ? data : null, error, center };
}

function useAffinity(enabled: boolean, providers: string[], range: Range, min: number) {
  const [data, setData] = useState<ProviderAffinity | null>(null);
  const [error, setError] = useState(false);
  const key = `${providers.join(',')}|${range.since}|${range.until}|${min}`;
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api.providerAffinity(providers, new Date(range.since).toISOString(), new Date(range.until).toISOString(), min)
      .then(d => { if (alive) { setData(d); setError(false); } })
      .catch(() => alive && setError(true));
    return () => { alive = false; };
  }, [enabled, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data: enabled ? data : null, error };
}

function PeriodPicker({ hours, setHours, custom, setCustom, around, range }: {
  hours: number; setHours: (h: number) => void; custom: Range | null; setCustom: (r: Range | null) => void; around: boolean; range: Range;
}) {
  const parse = (v: string) => { const t = Date.parse(v); return Number.isNaN(t) ? null : t; };
  return (
    <div className="row wrap period">
      <div className="seg" role="tablist" aria-label="Період">
        {PERIOD_HOURS.map(h => (
          <button key={h} role="tab" aria-selected={!custom && hours === h} className={!custom && hours === h ? 'on' : ''}
            title={around ? `Дописи за ${fmtPeriod(h, true)} від обраного` : `Дописи за останні ${fmtPeriod(h, false)}`}
            onClick={() => setHours(h)}>{fmtPeriod(h, around)}</button>
        ))}
        <button role="tab" aria-selected={!!custom} className={custom ? 'on' : ''} onClick={() => setCustom(custom ? null : range)}>Свій</button>
      </div>
      {custom ? (
        <span className="row wrap period-custom">
          <label>з <input type="datetime-local" value={toLocalInput(custom.since)}
            onChange={e => { const t = parse(e.target.value); if (t !== null) setCustom({ since: t, until: Math.max(t, custom.until) }); }} /></label>
          <label>по <input type="datetime-local" value={toLocalInput(custom.until)}
            onChange={e => { const t = parse(e.target.value); if (t !== null) setCustom({ since: Math.min(t, custom.since), until: t }); }} /></label>
        </span>
      ) : (
        <span className="muted small">{fmtDateTime(new Date(range.since).toISOString())} — {fmtDateTime(new Date(Math.min(range.until, Date.now())).toISOString())}</span>
      )}
    </div>
  );
}

/** Вибір допису: стрічка дашборда або (поза ним) останні дописи обраних джерел */
function PostPicker({ feed, providers, postId, onPick }: { feed?: Post[]; providers: string[]; postId: string | null; onPick: (id: string) => void }) {
  const { byId } = useData();
  const [q, setQ] = useState('');
  const [loaded, setLoaded] = useState<Post[]>([]);
  const key = providers.join(',');
  useEffect(() => {
    if (feed || !providers.length) return;
    let alive = true;
    api.posts(providers).then(p => alive && setLoaded(p)).catch(() => {});
    return () => { alive = false; };
  }, [feed, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (feed ?? loaded).filter(p => providers.includes(p.providerId) && (!needle || p.title.toLowerCase().includes(needle)))
      .sort(newestFirst).slice(0, PICK_LIMIT);
  }, [feed, loaded, key, q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <aside className="spread-pick" aria-label="Оберіть допис">
      <input type="search" placeholder="Пошук у заголовках…" value={q} onChange={e => setQ(e.target.value)} />
      <ol className="mp-list">
        {list.map(p => (
          <li key={p.id} className={`mp-item ${p.id === postId ? 'on' : ''}`} tabIndex={0}
            onClick={() => onPick(p.id)} onKeyDown={e => e.key === 'Enter' && onPick(p.id)}>
            <div className="post-head small">
              <ProviderIcon provider={byId[p.providerId]} size={16} />
              <span className="src">{byId[p.providerId]?.name ?? p.providerId}</span>
              <time dateTime={p.publishedAt}>{fmtDateTime(p.publishedAt)}</time>
            </div>
            <span className="mp-title">{p.title}</span>
          </li>
        ))}
        {list.length === 0 && <li className="muted small">Нічого не знайдено</li>}
      </ol>
    </aside>
  );
}
