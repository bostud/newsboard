'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { clientConfig } from '@/lib/config';
import { useData } from '@/lib/data';
import { usePref } from '@/lib/hooks';
import { count, fmtPoints } from '@/lib/ratings';
import type { Dashboard, Post } from '@/lib/types';
import { PostCard } from '@/components/PostCard';
import { ProviderIcon } from '@/components/ProviderIcon';
import { RelatedPanel } from '@/components/RelatedPanel';
import { HoursView } from '@/components/HoursView';
import { RecentView } from '@/components/RecentView';
import { StarRating } from '@/components/StarRating';
import { StreamView, type Group } from '@/components/StreamView';

const GraphView = dynamic(() => import('@/components/GraphView'), { ssr: false, loading: () => <p className="muted">Завантаження графа…</p> });
const PersonLinksView = dynamic(() => import('@/components/PersonLinksView'), { ssr: false, loading: () => <p className="muted">Завантаження графа…</p> });
const SpreadView = dynamic(() => import('@/components/SpreadView'), { ssr: false, loading: () => <p className="muted">Завантаження…</p> });

type View = 'stream' | 'columns' | 'map' | 'persons' | 'links' | 'events' | 'topics' | 'graph' | 'spread';

export default function DashboardPage() {
  const { id } = useParams<{ id: string }>();
  const { byId } = useData();
  const [dash, setDash] = useState<Dashboard | null | undefined>(undefined);
  const [posts, setPosts] = useState<Post[]>([]);
  /** Дописи лайв-стріму: id → коли надійшов, мс */
  const [fresh, setFresh] = useState<Map<string, number>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [live, setLive] = useState(false);
  const [view, setView] = useState<View>('stream');
  const [group, setGroup] = useState<Group>('none');
  const [columnsBy, setColumnsBy] = usePref<'hour' | 'none'>('columns.group', 'hour', ['hour', 'none']);
  const [openId, setOpenId] = useState<string | null>(null);
  const close = useCallback(() => setOpenId(null), []);
  /** Допис, поширення якого показано у вкладці «Поширення» */
  const [spreadId, setSpreadId] = useState<string | null>(null);
  const showSpread = useCallback((postId: string) => { setSpreadId(postId); setView('spread'); setOpenId(null); }, []);
  /** Допис, зв’язки якого показано у вкладці «Граф зв’язків» */
  const [graphId, setGraphId] = useState<string | null>(null);
  const showGraph = useCallback((postId: string) => { setGraphId(postId); setView('graph'); setOpenId(null); window.scrollTo({ top: 0 }); }, []);

  /** Персона, від якої побудовано граф у вкладці «Зв’язки персон»; null — усі зв’язки */
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const showPerson = useCallback((p: { id: string; name: string }) => { setPerson(p); setView('links'); window.scrollTo({ top: 0 }); }, []);

  useEffect(() => { api.dashboard(id).then(setDash).catch(() => setDash(null)); }, [id]);

  // публічність і рейтинг змінюються без перезапуску стрічки: перелік провайдерів лишається тим самим
  const refresh = useCallback((d: Dashboard) => setDash(prev => prev && { ...prev, isPublic: d.isPublic, rating: d.rating }), []);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  async function publish(d: Dashboard, isPublic: boolean) {
    setPublishing(true); setPublishError(null);
    try {
      refresh(await api.updateDashboard(d.id, { name: d.name, providers: d.providers, isPublic }));
    } catch (e) {
      setPublishError(`Не вдалося змінити видимість: ${(e as Error).message}`);
    } finally {
      setPublishing(false);
    }
  }

  // Початкова стрічка + лайв-стрім нових постів
  const providers = dash?.providers;
  useEffect(() => {
    if (!providers) return;
    let es: EventSource | null = null;
    api.posts(providers).then(p => { setPosts(p); setLoaded(true); }).catch(() => setLoaded(true));
    es = new EventSource(api.streamUrl(providers));
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false);
    es.addEventListener('post', e => {
      const p: Post = JSON.parse((e as MessageEvent).data);
      setPosts(prev => (prev.some(x => x.id === p.id) ? prev : [p, ...prev]));
      setFresh(prev => new Map(prev).set(p.id, Date.now()));
    });
    return () => es?.close();
  }, [providers]);

  if (dash === undefined) return <p className="muted">Завантаження…</p>;
  if (dash === null) return <p>Дашборд не знайдено. <Link href="/">До порталу</Link></p>;

  return (
    <section className="dash">
      <div className="row between wrap">
        <h1>{dash.name}</h1>
        <div className="row wrap">
          {dash.mine && (
            <button className={`btn ${dash.isPublic ? '' : 'primary'}`} disabled={publishing} onClick={() => publish(dash, !dash.isPublic)}>
              {dash.isPublic ? 'Зробити приватним' : 'Зробити публічним'}
            </button>
          )}
          <Link className="btn" href={`/dashboards/${encodeURIComponent(dash.id)}/edit`}>{dash.mine ? 'Налаштувати' : 'Копіювати собі'}</Link>
        </div>
      </div>
      {publishError && <p className="err" role="alert">{publishError}</p>}
      {dash.rating && dash.isPublic && (
        <div className="row wrap dash-rating">
          <span>Рейтинг: <b>{fmtPoints(dash.rating.points)}</b> <span className="muted small">· {count(dash.rating.votes, 'оцінка', 'оцінки', 'оцінок')} · {count(dash.rating.copies, 'копія', 'копії', 'копій')}</span></span>
          {!dash.mine && <StarRating dashboard={dash} onRated={refresh} />}
        </div>
      )}
      <div className="icons big">
        {dash.providers.map(pid => (
          <span className="prov" key={pid}><ProviderIcon provider={byId[pid]} size={36} /><span className="small">{byId[pid]?.name ?? pid}</span></span>
        ))}
      </div>
      <div className="toolbar row wrap">
        <div className="seg" role="tablist">
          {([['stream', 'Лайв-стрім'], ['columns', 'Порівняння'], ['map', 'Карта'], ['persons', 'Персони (P2P)'], ['links', 'Зв’язки персон'], ['events', 'Події (P2E)'], ['topics', 'Моніторинг (P2T)'], ['graph', 'Граф зв’язків'], ['spread', 'Поширення']] as const).map(([v, label]) => (
            <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{label}</button>
          ))}
        </div>
        {view === 'stream' && (
          <label>Групувати:{' '}
            <select value={group} onChange={e => setGroup(e.target.value as Group)}>
              <option value="none">без групування</option>
              <option value="date">за датою</option>
              <option value="lang">за мовою</option>
              <option value="source">за джерелом</option>
            </select>
          </label>
        )}
        {view === 'columns' && (
          <label>Групувати:{' '}
            <select value={columnsBy} onChange={e => setColumnsBy(e.target.value as 'hour' | 'none')}>
              <option value="hour">за годинами</option>
              <option value="none">без групування</option>
            </select>
          </label>
        )}
        <span className={`live ${live ? 'on' : ''}`}><span className="dot" /> {live ? 'наживо' : 'з’єднання…'}</span>
      </div>

      {!loaded && <p className="muted">Завантаження…</p>}
      {loaded && posts.length === 0 && <p className="muted">Поки немає постів. Перший збір стрічок триває кілька хвилин після запуску сервера.</p>}

      {view === 'stream' && posts.length > 0 && (
        <StreamView dashboardId={dash.id} providers={dash.providers} livePosts={posts} fresh={fresh} group={group} onOpen={setOpenId} onGraph={showGraph} />
      )}

      {view === 'columns' && columnsBy === 'hour' && posts.length > 0 && (
        <HoursView providers={dash.providers} posts={posts} truncated={posts.length >= clientConfig.postsLimit} onOpen={setOpenId} />
      )}
      {view === 'columns' && columnsBy === 'none' && (
        <div className="columns">
          {dash.providers.map(pid => {
            const list = posts.filter(p => p.providerId === pid).slice(0, clientConfig.columnPostsLimit);
            return (
              <div className="col" key={pid}>
                <div className="col-head"><ProviderIcon provider={byId[pid]} size={24} /> {byId[pid]?.name ?? pid}</div>
                {list.length ? list.map(p => <PostCard key={p.id} post={p} compact onOpen={setOpenId} onGraph={showGraph} />) : <p className="muted small">Немає постів</p>}
              </div>
            );
          })}
        </div>
      )}

      {(view === 'map' || view === 'persons' || view === 'events' || view === 'topics') && (
        <RecentView kind={view} dashboardId={dash.id} providers={dash.providers} livePosts={posts} arrivals={fresh} onOpen={setOpenId} onSpread={showSpread} onGraph={showGraph} onPerson={showPerson} />
      )}
      {view === 'links' && <PersonLinksView providers={dash.providers} person={person} onPerson={setPerson} />}
      {view === 'graph' && <GraphView providers={dash.providers} feed={posts} postId={graphId} onPick={setGraphId} onSpread={showSpread} />}
      {view === 'spread' && <SpreadView posts={posts} postId={spreadId} onPick={setSpreadId} onGraph={showGraph} />}
      {openId && <RelatedPanel postId={openId} onClose={close} onSpread={showSpread} onGraph={showGraph} />}
    </section>
  );
}
