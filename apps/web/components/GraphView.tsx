'use client';
// Вигляд дашборда «Граф зв’язків»: 3D-граф джерел або постів, колір — свіжість.
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { newestFirst, postModel, providerModel, type GraphMode } from '@/lib/graph';
import { useNow, usePref } from '@/lib/hooks';
import type { Post, PostGraph } from '@/lib/types';
import { GraphControls, useGraphPrefs } from './GraphControls';
import GraphStage from './GraphStage';

const MODES = ['providers', 'posts'] as const;
const REFETCH_DEBOUNCE_MS = 2000;

/** livePosts — стрічка дашборда (з лайв-стрімом): нові пости одразу з’являються у графі, зв’язки підтягуються слідом. */
export default function GraphView({ providers, livePosts }: { providers: string[]; livePosts: Post[] }) {
  const { byId } = useData();
  const prefs = useGraphPrefs('dashboard');
  const now = useNow(prefs.tick * 1000);
  const [mode, setMode] = usePref<GraphMode>('graph.mode', 'providers', MODES);
  const [hideIsolated, setHideIsolated] = useState(true);
  const [data, setData] = useState<PostGraph | null>(null);
  const [error, setError] = useState(false);

  const providersKey = providers.join(',');
  const newestLive = livePosts[0]?.id;
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api.graph(providers).then(d => { if (alive) { setData(d); setError(false); } }).catch(() => alive && setError(true));
    }, data ? REFETCH_DEBOUNCE_MS : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [providersKey, newestLive]); // eslint-disable-line react-hooks/exhaustive-deps

  const posts = useMemo(() => {
    const m = new Map((data?.posts ?? []).map(p => [p.id, p]));
    for (const p of livePosts) if (!m.has(p.id) && providers.includes(p.providerId)) m.set(p.id, p);
    return [...m.values()].sort(newestFirst);
  }, [data, livePosts, providersKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const model = useMemo(() => {
    const links = data?.links ?? [];
    return mode === 'providers'
      ? providerModel(posts, links, id => byId[id]?.name ?? id)
      : postModel(posts, links, { hideIsolated });
  }, [posts, data, mode, hideIsolated, byId]);

  return (
    <>
      <GraphControls prefs={prefs}>
        <div className="seg" role="tablist" aria-label="Вузли графа">
          {([['providers', 'За джерелами'], ['posts', 'За постами']] as const).map(([m, label]) => (
            <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{label}</button>
          ))}
        </div>
        {mode === 'posts' && (
          <label><input type="checkbox" checked={hideIsolated} onChange={e => setHideIsolated(e.target.checked)} /> лише пости зі зв’язками</label>
        )}
      </GraphControls>
      {error && <p className="err">Не вдалося завантажити граф.</p>}
      {!data && !error && <p className="muted">Будую граф…</p>}
      {data && (
        <GraphStage layout={prefs.layout} model={model} now={now} palette={prefs.palette} rangeMs={prefs.rangeMs} fitKey={`${mode}|${providersKey}|${hideIsolated}`}
          empty={mode === 'posts' && hideIsolated ? 'Поки немає споріднених постів між джерелами цього дашборда.' : 'Поки немає постів.'} />
      )}
      <p className="muted small">
        {mode === 'providers'
          ? 'Вузол — джерело; лінія — скільки їхніх постів споріднені (товща — більше). '
          : 'Вузол — пост; лінія — спорідненість, колір лінії — тип реакції. '}
        Колір вузла — скільки часу минуло від найновішого поста (найяскравіше — щойно, у межах обраного діапазону). Клік по вузлу відкриває колесо постів.
      </p>
    </>
  );
}
