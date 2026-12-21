'use client';
// Сцена графа: 3D-граф + «колесо» постів обраного вузла.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useData } from '@/lib/data';
import { caption, fmtAge, fmtDelta, timeColor, type GModel, type GNode, type GraphLayout, type Palette } from '@/lib/graph';
import Graph3D from './Graph3D';
import { PostWheel } from './PostWheel';

export default function GraphStage({ model, now, palette, rangeMs, refTime = null, fitKey, empty, labelPosts = false, layout = 'space' }: {
  model: GModel;
  now: number;
  palette: Palette;
  /** Межа кольорової шкали, мс */
  rangeMs: number;
  /**
   * Час обраного поста (мс). Якщо задано, колір — різниця в часі з ним (найяскравіше — найближчий пост,
   * будь-якого джерела); інакше — скільки минуло від найновішого поста вузла до «зараз».
   */
  refTime?: number | null;
  fitKey: string;
  empty: string;
  /** Підписувати всі вузли-пости (для невеликих графів); вузли-джерела й центральний пост підписані завжди */
  labelPosts?: boolean;
  /** Простір або сфера; інша розкладка — новий екземпляр графа */
  layout?: GraphLayout;
}) {
  const { byId } = useData();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  useEffect(() => setSelectedId(null), [fitKey, layout]);

  const nameOf = useCallback((providerId: string) => byId[providerId]?.name ?? providerId, [byId]);
  const diffOf = useCallback((n: GNode) => (refTime === null ? now - Date.parse(n.latest) : Date.parse(n.latest) - refTime), [now, refTime]);
  const timeText = useCallback((n: GNode) => (refTime === null ? fmtAge(diffOf(n)) : `${fmtDelta(diffOf(n))} від обраного`), [diffOf, refTime]);

  const colorOf = useCallback((n: GNode) => timeColor(diffOf(n), palette, rangeMs), [diffOf, palette, rangeMs]);
  const tipOf = useCallback((n: GNode) => (n.kind === 'providers'
    ? `${n.label}\n${n.posts.length} постів · останній ${timeText(n)}\n${n.posts[0]?.title ?? ''}`
    : `${nameOf(n.providerId)} · ${timeText(n)}\n${n.label}`), [timeText, nameOf]);
  const labelOf = useCallback((n: GNode) => {
    if (n.kind === 'posts' && !n.center && !labelPosts) return null;
    return `${n.center ? '★ ' : ''}${caption(nameOf(n.providerId), n)}`;
  }, [nameOf, labelPosts]);
  const onSelect = useCallback((n: GNode | null) => setSelectedId(n?.id ?? null), []);

  const selected = useMemo(() => model.nodes.find(n => n.id === selectedId) ?? null, [model, selectedId]);
  const degree = useMemo(() => {
    const deg = new Map<string, number>();
    // для джерела — скільки пар споріднених постів з іншими джерелами
    for (const l of model.links) for (const id of [l.source, l.target]) deg.set(id, (deg.get(id) ?? 0) + l.weight);
    return deg;
  }, [model]);

  return (
    <div className="graph-wrap">
      <Graph3D key={layout} layout={layout} model={model} colorOf={colorOf} colorKey={`${now}|${palette}|${rangeMs}|${refTime}`} tipOf={tipOf} labelOf={labelOf}
        selectedId={selectedId} onSelect={onSelect} fitKey={fitKey} />
      {model.nodes.length === 0 && <p className="graph-empty muted">{empty}</p>}
      <div className="graph-stats small">{model.nodes.length} вузлів · {model.links.length} зв’язків</div>
      {selected && (
        <PostWheel key={selected.id} now={now} refTime={refTime}
          title={selected.kind === 'providers'
            ? `${selected.label} · ${degree.get(selected.id) ?? 0} зв’язків`
            : `${nameOf(selected.providerId)}: пов’язані пости`}
          posts={selected.posts} markId={selected.kind === 'posts' ? selected.id : undefined}
          onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
}
