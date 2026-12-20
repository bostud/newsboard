'use client';
// Вкладка «Знайти зв’язки»: граф навколо одного поста. Пост задає хеш адреси: /graph#<id поста>.
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { clientConfig } from '@/lib/config';
import { filterPostGraph, fmtRange, postModel, REACTION_COLORS, SAME_PROVIDER_COLOR } from '@/lib/graph';
import { useNow, usePref } from '@/lib/hooks';
import type { PostGraph, ReactionType } from '@/lib/types';
import { useData } from '@/lib/data';
import { PostCard } from '@/components/PostCard';
import { GraphControls, useGraphPrefs } from '@/components/GraphControls';

const GraphStage = dynamic(() => import('@/components/GraphStage'), { ssr: false, loading: () => <p className="muted">Завантаження графа…</p> });

/** Пороги схожості для графа зв’язків поста: слабші зв’язки (і пости, досяжні лише через них) не показуються */
const MIN_SCORES = [0.2, 0.3, 0.4, 0.5, 0.6, 0.8] as const;

const readHash = () => decodeURIComponent(window.location.hash.replace(/^#/, '')).trim() || null;

export default function PostGraphPage() {
  const { meta } = useData();
  const prefs = useGraphPrefs('post');
  const [minScore, setMinScore] = usePref<number>('graph.post.minScore', 0.4, MIN_SCORES);
  // колір тут залежить від обраного поста, а не від поточного часу; «зараз» потрібне лише для підказок
  const now = useNow(60_000);
  const [postId, setPostId] = useState<string | null | undefined>(undefined);
  const [data, setData] = useState<(PostGraph & { center: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const read = () => setPostId(readHash());
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  // Граф оновлюється з тим самим інтервалом, що й панель «Як це поширюється»: з’являються нові споріднені пости
  useEffect(() => {
    if (!postId) return;
    let alive = true;
    const load = () => api.postGraph(postId, minScore)
      .then(d => { if (alive) { setData(d); setError(null); } })
      .catch(e => alive && setError(String(e.message).startsWith('404') ? 'Пост не знайдено: можливо, він уже старший за вікно зберігання.' : 'Не вдалося завантажити граф.'));
    // інший пост — порожній стан; інший поріг — лишаємо поточний граф до приходу нового
    setData(d => (d && d.center === postId ? d : null));
    load();
    const t = setInterval(load, clientConfig.relatedRefreshMs);
    return () => { alive = false; clearInterval(t); };
  }, [postId, minScore]);

  // Сервер уже відкидає слабкі зв’язки; тут — ще й пости поза обраним діапазоном часу від обраного поста
  // (той самий, що задає шкалу кольору), а також усе, що через це відірвалося від обраного
  const view = useMemo(
    () => (data ? filterPostGraph(data.posts, data.links, data.center, { minScore, maxDiffMs: prefs.rangeMs }) : null),
    [data, minScore, prefs.rangeMs],
  );
  const model = useMemo(() => (data && view ? postModel(view.posts, view.links, { centerId: data.center }) : null), [data, view]);
  const center = data?.posts.find(p => p.id === data.center);

  if (postId === undefined) return null;
  if (postId === null) return <p>Не вказано пост. Відкрийте граф кнопкою «Знайти зв’язки» у вигляді «Граф зв’язків». <Link href="/">До порталу</Link></p>;

  return (
    <section className="dash">
      <div className="row between wrap">
        <h1>Зв’язки поста</h1>
        <Link className="btn" href="/">До порталу</Link>
      </div>
      {error && <p className="err">{error}</p>}
      {!data && !error && <p className="muted">Шукаю зв’язки…</p>}
      {center && <PostCard post={center} />}
      {data && view && model && (
        <>
          <p className="muted small">
            Обраний пост позначено ★, навколо — споріднені пости (інших джерел і того самого) та їхні споріднені.
            Колір вузла — наскільки близько в часі пост до обраного: найяскравіші опубліковані найближче, раніше чи пізніше.
            Частинки на лініях обраного вузла показують напрям: від ранішого поста до пізнішого.
          </p>
          <GraphControls prefs={prefs}>
            <label title="Зв’язки зі слабшою схожістю і пости, пов’язані лише через них, не показуються. Пости, далі в часі від обраного, ніж діапазон шкали, теж приховано">Мін. схожість:{' '}
              <select value={minScore} onChange={e => setMinScore(Number(e.target.value))}>
                {MIN_SCORES.map(v => <option key={v} value={v}>{Math.round(v * 100)}%</option>)}
              </select>
            </label>
          </GraphControls>
          <div className="row wrap small link-legend">
            <span><i style={{ background: SAME_PROVIDER_COLOR }} /> те саме джерело</span>
            {(Object.keys(REACTION_COLORS) as ReactionType[]).map(t => (
              <span key={t}><i style={{ background: REACTION_COLORS[t] }} /> {meta.reactions[t] ?? t}</span>
            ))}
          </div>
          <GraphStage layout={prefs.layout} model={model} now={now} palette={prefs.palette} rangeMs={prefs.rangeMs}
            refTime={center ? Date.parse(center.publishedAt) : null} fitKey={`${data.center}|${minScore}|${prefs.range}`}
            empty="Немає даних для графа." labelPosts />
          <p className="muted small">
            Показано {view.posts.length} з {data.posts.length} постів: схожість від {Math.round(minScore * 100)}%, у межах ±{fmtRange(prefs.range)} від обраного.
            {view.hidden.byTime > 0 && <> Поза діапазоном часу: {view.hidden.byTime}.</>}
            {view.hidden.byScore > 0 && <> Відірвані від обраного після фільтра: {view.hidden.byScore}.</>}
          </p>
          {view.links.length === 0 && <p className="muted">Немає зв’язків зі схожістю від {Math.round(minScore * 100)}% у межах ±{fmtRange(prefs.range)}. Спробуйте нижчий поріг або ширший діапазон.</p>}
        </>
      )}
    </section>
  );
}
